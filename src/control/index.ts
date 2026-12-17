/**
 * The control plane: users, email login codes, browser sessions, linked
 * identities, and the registry of Eryn servers.
 *
 * It is plain functions over D1, called from wherever the request already is:
 * the Worker for a page or a login, a server's object for an invitation or an
 * incoming message. It knows nothing about agents, files, or messaging, so a
 * login never wakes a server's OpenCode host.
 */

import { capture, pseudonym } from "../analytics.ts";
import { codeHash, identityCodeHash, normaliseEmail, numericCode } from "../auth/crypto.ts";
import { mailer } from "../auth/email.ts";
import { log, sessionSecret } from "../config.ts";
import { normaliseIdentity, normaliseNumber, sameNumber } from "../core/identity.ts";
import type { Identity, IdentityKind, ServerRef, User } from "../core/schema.ts";
import { newId } from "../core/ids.ts";
import { database } from "../db/index.ts";
import { BotError, botError, describeError } from "../errors.ts";
import type { Mutable } from "../mutable.ts";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const CODE_TTL_MS = 10 * 60 * 1000;

const MAX_ATTEMPTS = 5;

/** A double submit should not send two emails, but a genuine retry can. */
const CODE_MIN_INTERVAL_MS = 10 * 1000;

/** A few attempts per account per minute, then the window has to roll over. */
const CODE_WINDOW_MS = 60 * 1000;

const CODE_MAX_SENDS = 3;

/** How long a texted identity link code stays usable. */
const IDENTITY_CODE_TTL_MS = 15 * 60 * 1000;

/** Enough for a typo, not enough to guess six digits. */
const IDENTITY_MAX_ATTEMPTS = 5;

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Compare two hex digests without leaking how much of a prefix matched. */
function sameHash(left: string, right: string): boolean {
	let mismatch = left.length ^ right.length;

	for (let index = 0; index < Math.max(left.length, right.length); index++) {
		mismatch |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
	}

	return mismatch === 0;
}

/** A user-facing name, trimmed and bounded. */
function cleanName(value: string): string {
	return value.trim().replaceAll(/\s+/g, " ").slice(0, 80);
}

/** A display label, trimmed and bounded, or nothing when it is blank. */
function cleanLabel(value: string | undefined): string | undefined {
	const trimmed = value?.trim();

	return trimmed ? trimmed.slice(0, 80) : undefined;
}

interface UserRow {
	id: string;
	email: string;
	created_at: number;
	updated_at: number;
}

interface IdentityRow {
	kind: IdentityKind;
	external_id: string;
	user_id: string;
	label: string | null;
	linked_at: number;
}

interface ServerRow {
	id: string;
	name: string;
	owner_id: string;
	created_at: number;
	updated_at: number;
}

interface CodeRow {
	hash: string;
	expires_at: number;
	attempts: number;
}

function toUser(row: UserRow): User {
	return { id: row.id, email: row.email, createdAt: row.created_at, updatedAt: row.updated_at };
}

function toIdentity(row: IdentityRow): Identity {
	const identity: Mutable<Identity> = {
		kind: row.kind,
		externalId: row.external_id,
		userId: row.user_id,
		linkedAt: row.linked_at,
	};

	if (row.label !== null) identity.label = row.label;

	return identity;
}

function toServer(row: ServerRow): ServerRef {
	return { id: row.id, name: row.name, ownerId: row.owner_id, createdAt: row.created_at, updatedAt: row.updated_at };
}

/**
 * Report a refused login attempt without letting the address leave the object.
 *
 * An existing account is the subject; a first-time address is a keyed
 * pseudonym, so attempts against it are not tied to a person.
 */
async function reportLoginFailure(
	env: Env,
	email: string,
	account: User | undefined,
	reason: "invalid_code" | "expired_code" | "too_many_attempts" | "code_reused",
): Promise<void> {
	const identity = account?.id ?? (await pseudonym(env, email));

	if (!identity) return;

	await capture(env, "eryn_login_failed", { reason }, { userId: identity, identified: account !== undefined });
}

/** Runs work after the response, where the caller can; otherwise lets it float. */
export type Background = (work: Promise<unknown>) => void;

/** The control plane, bound to one deployment's database. */
export function control(env: Env, background: Background = (work) => void work.catch(() => undefined)) {
	const db = () => database(env);

	function secret(): string {
		const value = sessionSecret(env);

		if (!value) throw new Error("SESSION_SECRET is not configured");

		return value;
	}

	async function userByEmail(email: string): Promise<User | undefined> {
		const row = await (await db()).prepare("SELECT * FROM user WHERE email = ?").bind(email).first<UserRow>();

		return row ? toUser(row) : undefined;
	}

	/** The user for an email, created when missing. One email, one user, even under a race. */
	async function userFor(email: string): Promise<{ user: User; created: boolean }> {
		const now = Date.now();
		const id = newId("usr");
		const inserted = await (await db())
			.prepare(
				"INSERT INTO user (id, email, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (email) DO NOTHING RETURNING *",
			)
			.bind(id, email, now, now)
			.first<UserRow>();

		if (inserted) return { user: toUser(inserted), created: true };
		const existing = await userByEmail(email);

		if (!existing) throw new Error("A user vanished while being created");

		return { user: existing, created: false };
	}

	async function userForIdentity(kind: IdentityKind, externalId: string): Promise<string | undefined> {
		const normalised = normaliseIdentity(kind, externalId);

		if (normalised === undefined) return undefined;
		const row = await (await db())
			.prepare("SELECT user_id FROM identity WHERE kind = ? AND external_id = ?")
			.bind(kind, normalised)
			.first<{ user_id: string }>();

		return row?.user_id;
	}

	async function user(userId: string): Promise<User | undefined> {
		const row = await (await db()).prepare("SELECT * FROM user WHERE id = ?").bind(userId).first<UserRow>();

		return row ? toUser(row) : undefined;
	}

	async function linkIdentity(userId: string, kind: IdentityKind, externalId: string, label?: string): Promise<Identity> {
		const normalised = normaliseIdentity(kind, externalId);

		if (normalised === undefined) throw botError("That identity cannot be linked.");
		const database = await db();
		const clean = cleanLabel(label);
		const inserted = await database
			.prepare(
				"INSERT INTO identity (kind, external_id, user_id, label, linked_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (kind, external_id) DO NOTHING RETURNING *",
			)
			.bind(kind, normalised, userId, clean ?? null, Date.now())
			.first<IdentityRow>();

		if (inserted) return toIdentity(inserted);

		// Linking the same identity again is a no-op, which is what an OAuth retry
		// or a repeated text should be. One someone else owns is refused, not moved.
		const existing = await database
			.prepare("SELECT * FROM identity WHERE kind = ? AND external_id = ?")
			.bind(kind, normalised)
			.first<IdentityRow>();

		if (!existing) throw botError("That identity could not be linked. Try again.");
		if (existing.user_id !== userId) throw botError("That identity is already linked to another account.");
		if (clean === undefined || clean === existing.label) return toIdentity(existing);

		await database
			.prepare("UPDATE identity SET label = ? WHERE kind = ? AND external_id = ?")
			.bind(clean, kind, normalised)
			.run();

		return toIdentity({ ...existing, label: clean });
	}

	async function listServers(userId: string): Promise<ServerRef[]> {
		const { results } = await (await db())
			.prepare(
				`SELECT * FROM server WHERE owner_id = ?1
				 UNION
				 SELECT server.* FROM server JOIN server_member ON server_member.server_id = server.id WHERE server_member.user_id = ?1
				 ORDER BY created_at`,
			)
			.bind(userId)
			.all<ServerRow>();

		return results.map(toServer);
	}

	return {
		/** Send a login code, refusing to spam an address. */
		requestCode: guard(
			"requestCode",
			async (address: string, origin?: string): Promise<{ sent: boolean; cooldown?: boolean; error?: string }> => {
				const email = normaliseEmail(address);

				if (!EMAIL_PATTERN.test(email)) throw botError("Enter a valid email address.");
				const code = numericCode();
				const hash = await codeHash(email, code, secret());
				const now = Date.now();
				// One statement both applies the rate window and stores the code,
				// so two requests at once cannot both send. A send needs the last
				// one to be old enough and the minute's budget to be left.
				const stored = await (await db())
					.prepare(
						`INSERT INTO login_code
							(email, hash, expires_at, attempts, created_at, window_started_at, send_count)
						 VALUES (?1, ?2, ?3, 0, ?4, ?4, 1)
						 ON CONFLICT (email) DO UPDATE SET
							hash = ?2,
							expires_at = ?3,
							attempts = 0,
							created_at = ?4,
							window_started_at = CASE
								WHEN login_code.window_started_at <= ?5 THEN ?4
								ELSE login_code.window_started_at
							END,
							send_count = CASE
								WHEN login_code.window_started_at <= ?5 THEN 1
								ELSE login_code.send_count + 1
							END
						 WHERE login_code.created_at <= ?6
							AND (login_code.window_started_at <= ?5 OR login_code.send_count < ?7)
						 RETURNING email`,
					)
					.bind(
						email,
						hash,
						now + CODE_TTL_MS,
						now,
						now - CODE_WINDOW_MS,
						now - CODE_MIN_INTERVAL_MS,
						CODE_MAX_SENDS,
					)
					.first();

				// A recent code is already in the person's inbox. Treat a second
				// submit as success rather than an error over a form they just sent,
				// so a double click or a page refresh lands on the code page.
				if (!stored) return { sent: false, cooldown: true };

				const account = await userByEmail(email);
				const sent = await mailer(env, origin).send({ to: email, code });

				// A code nobody received must not block the retry for a minute.
				if (!sent.sent) {
					await (await db())
						.prepare("DELETE FROM login_code WHERE email = ? AND hash = ?")
						.bind(email, hash)
						.run();
				}

				// A first-time address has no user id yet, so the request is
				// attributed to a keyed pseudonym rather than the address itself.
				background(
					(async () => {
						const identity = account?.id ?? (await pseudonym(env, email));

						if (identity) {
							await capture(
								env,
								"eryn_login_started",
								{ delivered: sent.sent, existing_user: account !== undefined },
								{ userId: identity, identified: account !== undefined },
							);
						}
					})(),
				);

				return sent.error === undefined ? { sent: sent.sent } : { sent: sent.sent, error: sent.error };
			},
		),

		/** Exchange a code for a session, creating the user on first login. */
		verifyCode: guard("verifyCode", async (address: string, code: string, userAgent?: string): Promise<{ session: string; user: User }> => {
			const email = normaliseEmail(address);
			const database = await db();
			const account = await userByEmail(email);
			const now = Date.now();
			// Every guess counts, right or wrong, and the count is taken before the
			// comparison so parallel guesses cannot share one attempt.
			const pending = await database
				.prepare(
					"UPDATE login_code SET attempts = attempts + 1 WHERE email = ? AND attempts < ? AND expires_at >= ? RETURNING hash, expires_at, attempts",
				)
				.bind(email, MAX_ATTEMPTS, now)
				.first<CodeRow>();

			if (!pending) {
				const row = await database
					.prepare("DELETE FROM login_code WHERE email = ? RETURNING hash, expires_at, attempts")
					.bind(email)
					.first<CodeRow>();

				if (row && row.expires_at >= now) {
					background(reportLoginFailure(env, email, account, "too_many_attempts"));
					throw botError("Too many attempts. Ask for a new code.");
				}

				background(reportLoginFailure(env, email, account, "expired_code"));
				throw botError("That code has expired. Ask for a new one.");
			}

			const hash = await codeHash(email, code.trim(), secret());

			if (!sameHash(hash, pending.hash)) {
				background(reportLoginFailure(env, email, account, "invalid_code"));
				throw botError("That code is not right.");
			}

			// Single use: only the request that deletes the code gets a session.
			const consumed = await database
				.prepare("DELETE FROM login_code WHERE email = ? AND hash = ? RETURNING email")
				.bind(email, pending.hash)
				.first();

			if (!consumed) {
				background(reportLoginFailure(env, email, account, "code_reused"));
				throw botError("That code has expired. Ask for a new one.");
			}

			const { user, created } = await userFor(email);
			const session = newId("ses");

			await database
				.prepare("INSERT INTO auth_session (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)")
				.bind(session, user.id, now, now + SESSION_TTL_MS, userAgent ?? null)
				.run();

			background(capture(env, "eryn_login_completed", { method: "email", new_user: created }, { userId: user.id }));

			return { session, user };
		}),

		/** Resolve a browser session to the user it belongs to. */
		session: guard("session", async (id: string): Promise<User | undefined> => {
			const row = await (await db())
				.prepare(
					"SELECT user.* FROM auth_session JOIN user ON user.id = auth_session.user_id WHERE auth_session.id = ? AND auth_session.expires_at >= ?",
				)
				.bind(id, Date.now())
				.first<UserRow>();

			return row ? toUser(row) : undefined;
		}),

		logout: guard("logout", async (id: string): Promise<void> => {
			await (await db()).prepare("DELETE FROM auth_session WHERE id = ?").bind(id).run();
		}),

		/** A user by id. */
		user: guard("user", user),

		/** The user for an email, created (never logged in yet) when missing. Used for invitations. */
		ensureUser: guard("ensureUser", async (address: string): Promise<User> => {
			const email = normaliseEmail(address);

			if (!EMAIL_PATTERN.test(email)) throw botError("Enter a valid email address.");

			return (await userFor(email)).user;
		}),

		/** Every identity linked to a user, as the account page lists them. */
		identities: guard("identities", async (userId: string): Promise<Identity[]> => {
			const { results } = await (await db())
				.prepare("SELECT * FROM identity WHERE user_id = ? ORDER BY linked_at")
				.bind(userId)
				.all<IdentityRow>();

			return results.map(toIdentity);
		}),

		/** Link a proven identity. One identity belongs to one person. */
		linkIdentity: guard("linkIdentity", linkIdentity),

		/** Remove one of a user's identities. */
		unlinkIdentity: guard("unlinkIdentity", async (userId: string, kind: IdentityKind, externalId: string): Promise<void> => {
			const normalised = normaliseIdentity(kind, externalId);

			if (normalised === undefined) return;
			const database = await db();
			const removed = await database
				.prepare("DELETE FROM identity WHERE kind = ? AND external_id = ? AND user_id = ? RETURNING kind")
				.bind(kind, normalised, userId)
				.first();

			if (removed) return;
			const owner = await userForIdentity(kind, normalised);

			if (owner !== undefined) throw botError("That identity is not linked to your account.");
		}),

		/** The user a messaging identity speaks for, if anyone linked it. */
		userForIdentity: guard("userForIdentity", userForIdentity),

		/**
		 * Start proving an iMessage number.
		 *
		 * The code is shown in the console and texted back from the number. Only
		 * its hash is stored, so neither storage nor a log line can be replayed.
		 */
		startImessageLink: guard("startImessageLink", async (userId: string, number: string): Promise<{ code: string; expiresAt: number }> => {
			const normalised = normaliseNumber(number);

			if (normalised === undefined) throw botError("Enter a valid phone number.");
			if (!(await user(userId))) throw botError("Sign in again to link a number.");
			const owner = await userForIdentity("imessage", normalised);

			if (owner === userId) throw botError("That number is already linked to your account.");
			if (owner !== undefined) throw botError("That number is already linked to another account.");

			const now = Date.now();
			const code = numericCode();
			const expiresAt = now + IDENTITY_CODE_TTL_MS;

			await (await db())
				.prepare(
					`INSERT INTO identity_link (number, user_id, hash, expires_at, attempts, created_at) VALUES (?1, ?2, ?3, ?4, 0, ?5)
					 ON CONFLICT (number) DO UPDATE SET user_id = ?2, hash = ?3, expires_at = ?4, attempts = 0, created_at = ?5`,
				)
				.bind(normalised, userId, await identityCodeHash(normalised, code, secret()), expiresAt, now)
				.run();

			return { code, expiresAt };
		}),

		/** Called when "link <code>" arrives from a number, and consumes the pending code. */
		confirmImessageLink: guard("confirmImessageLink", async (number: string, code: string): Promise<{ linked: boolean; userId?: string }> => {
			const normalised = normaliseNumber(number);

			if (normalised === undefined) return { linked: false };
			const database = await db();
			const now = Date.now();
			// Someone may type a number without its country code while SendBlue
			// reports the full one, so fall back to comparing the digits present.
			const { results } = await database
				.prepare("SELECT number FROM identity_link WHERE expires_at >= ? AND attempts < ?")
				.bind(now, IDENTITY_MAX_ATTEMPTS)
				.all<{ number: string }>();
			const match = results.find((row) => row.number === normalised) ?? results.find((row) => sameNumber(row.number, normalised));

			if (!match) return { linked: false };
			const pending = await database
				.prepare(
					"UPDATE identity_link SET attempts = attempts + 1 WHERE number = ? AND attempts < ? AND expires_at >= ? RETURNING user_id, hash",
				)
				.bind(match.number, IDENTITY_MAX_ATTEMPTS, now)
				.first<{ user_id: string; hash: string }>();

			if (!pending) return { linked: false };
			const hash = await identityCodeHash(match.number, code.trim(), secret());

			if (!sameHash(hash, pending.hash)) return { linked: false };
			const consumed = await database
				.prepare("DELETE FROM identity_link WHERE number = ? AND hash = ? RETURNING number")
				.bind(match.number, pending.hash)
				.first();

			if (!consumed) return { linked: false };

			try {
				await linkIdentity(pending.user_id, "imessage", match.number);
			} catch (error) {
				// Another account may have linked the number while the code was
				// pending. A message arriving with a stale code is not an error.
				if (error instanceof BotError) return { linked: false };

				throw error;
			}

			return { linked: true, userId: pending.user_id };
		}),

		/** Record that a user belongs to a server, so the console lists it for them. */
		addMembership: guard("addMembership", async (userId: string, serverId: string): Promise<void> => {
			await (await db())
				.prepare("INSERT OR IGNORE INTO server_member (user_id, server_id) VALUES (?, ?)")
				.bind(userId, serverId)
				.run();
		}),

		/** Remove a user's membership of a server. */
		removeMembership: guard("removeMembership", async (userId: string, serverId: string): Promise<void> => {
			await (await db())
				.prepare("DELETE FROM server_member WHERE user_id = ? AND server_id = ?")
				.bind(userId, serverId)
				.run();
		}),

		/** Create a server owned by a user. */
		createServer: guard("createServer", async (userId: string, name: string): Promise<ServerRef> => {
			const now = Date.now();
			const server: ServerRef = {
				id: newId("srv"),
				name: cleanName(name) || "My agent",
				ownerId: userId,
				createdAt: now,
				updatedAt: now,
			};

			await (await db())
				.prepare("INSERT INTO server (id, name, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
				.bind(server.id, server.name, server.ownerId, server.createdAt, server.updatedAt)
				.run();

			return server;
		}),

		/** Delete a server and every registry row that points at it. Only its owner may. */
		deleteServer: guard("deleteServer", async (userId: string, serverId: string): Promise<void> => {
			const db = await database(env);
			const removed = await db
				.prepare("DELETE FROM server WHERE id = ? AND owner_id = ? RETURNING id")
				.bind(serverId, userId)
				.first<{ id: string }>();

			if (!removed) throw botError("Only the owner can delete this server.");

			await db.batch([
				db.prepare("DELETE FROM server_member WHERE server_id = ?").bind(serverId),
				db.prepare("DELETE FROM discord_guild WHERE server_id = ?").bind(serverId),
			]);
		}),

		/** Every server the user owns or is a member of. */
		listServers: guard("listServers", listServers),

		/** A server's registry entry, whether or not the caller belongs to it. */
		server: guard("server", async (serverId: string): Promise<ServerRef | undefined> => {
			const row = await (await db()).prepare("SELECT * FROM server WHERE id = ?").bind(serverId).first<ServerRow>();

			return row ? toServer(row) : undefined;
		}),
	};
}

export type ControlPlane = ReturnType<typeof control>;

/**
 * A refusal reaches the person who asked; anything else is a bug, and its
 * message stays in the log rather than on a web page.
 */
function guard<A extends readonly unknown[], R>(name: string, method: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
	return async (...args: A): Promise<R> => {
		try {
			return await method(...args);
		} catch (error) {
			if (error instanceof BotError) throw error;
			log("control", name + " failed: " + describeError(error));

			throw new Error("Eryn could not complete that. Try again shortly.", { cause: error });
		}
	};
}
