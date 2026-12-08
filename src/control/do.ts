/**
 * The control plane.
 *
 * One object owns identity: users, email login codes, browser sessions, and the
 * registry of Eryn servers. It deliberately knows nothing about agents, files,
 * or messaging, so a login does not wake a server's OpenCode host.
 */

import { capture, pseudonym } from "../analytics.ts";
import { codeHash, emailKey, identityCodeHash, normaliseEmail, numericCode } from "../auth/crypto.ts";
import { mailer } from "../auth/email.ts";
import { KEYS, sessionSecret } from "../config.ts";
import { normaliseIdentity, normaliseNumber, sameNumber } from "../core/identity.ts";
import { IdentityLinkSchema } from "../core/identity.ts";
import type { IdentityLink } from "../core/identity.ts";
import {
	AuthSessionSchema,
	IdentitySchema,
	LoginCodeSchema,
	ServerRefSchema,
	UserSchema,
} from "../core/schema.ts";
import type { Identity, IdentityKind, ServerRef, User } from "../core/schema.ts";
import { newId } from "../core/ids.ts";
import { recordStore } from "../core/store.ts";
import type { RecordStore } from "../core/store.ts";
import { BotError, botError } from "../errors.ts";
import { RpcObject } from "../platform/object.ts";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const CODE_TTL_MS = 10 * 60 * 1000;

const MAX_ATTEMPTS = 5;

const CODE_COOLDOWN_MS = 60 * 1000;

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

export class Control extends RpcObject {
	private readonly store: RecordStore;

	constructor(state: DurableObjectState, env: Env) {
		super(state, env);
		this.store = recordStore(state.storage, env.ENCRYPTION_KEY);
	}

	private secret(): string {
		const value = sessionSecret(this.env);

		if (!value) throw new Error("SESSION_SECRET is not configured");
		return value;
	}

	/** Mint a browser session for a user who has just proved who they are. */
	private async issueSession(user: User, userAgent?: string): Promise<string> {
		const now = Date.now();
		const session = {
			id: newId("ses"),
			userId: user.id,
			createdAt: now,
			expiresAt: now + SESSION_TTL_MS,
			userAgent,
		};

		await this.store.putPlain(KEYS.authSession + session.id, AuthSessionSchema, session);

		return session.id;
	}

	/** Send a login code, refusing to spam an address. */
	async requestCode(address: string): Promise<{ sent: boolean; error?: string }> {
		const email = normaliseEmail(address);

		if (!EMAIL_PATTERN.test(email)) throw botError("Enter a valid email address.");

		const emailHash = await emailKey(email);
		const key = KEYS.loginCode + emailHash;
		const previous = await this.store.plain(key, LoginCodeSchema);

		if (previous && Date.now() - previous.createdAt < CODE_COOLDOWN_MS) {
			throw botError("A code was just sent. Wait a minute before asking for another.");
		}

		const code = numericCode();
		const hash = await codeHash(email, code, this.secret());
		const now = Date.now();

		await this.store.putPlain(key, LoginCodeSchema, {
			email,
			hash,
			expiresAt: now + CODE_TTL_MS,
			attempts: 0,
			createdAt: now,
		});

		const account = await this.store.plain(KEYS.user + emailHash, UserSchema);
		const sent = await mailer(this.env).send({ to: email, code });
		// A first-time address has no user id yet, so the request is attributed to
		// a keyed pseudonym rather than the address itself.
		const identity = account?.id ?? (await pseudonym(this.env, email));

		if (identity) {
			this.ctx.waitUntil(
				capture(
					this.env,
					"login_code_requested",
					{ delivered: sent.sent, existing_user: account !== undefined },
					{ userId: identity },
				),
			);
		}

		return sent.error === undefined ? { sent: sent.sent } : { sent: sent.sent, error: sent.error };
	}

	/** Exchange a code for a session, creating the user on first login. */
	async verifyCode(address: string, code: string, userAgent?: string): Promise<{ session: string; user: User }> {
		const email = normaliseEmail(address);
		const key = KEYS.loginCode + (await emailKey(email));
		const pending = await this.store.plain(key, LoginCodeSchema);

		if (!pending || pending.expiresAt < Date.now()) {
			await this.store.remove(key);

			throw botError("That code has expired. Ask for a new one.");
		}

		if (pending.attempts >= MAX_ATTEMPTS) {
			await this.store.remove(key);

			throw botError("Too many attempts. Ask for a new code.");
		}

		const hash = await codeHash(email, code.trim(), this.secret());

		// Constant-time: a length-aware comparison against the stored HMAC.
		if (!sameHash(hash, pending.hash)) {
			await this.store.putPlain(key, LoginCodeSchema, { ...pending, attempts: pending.attempts + 1 });

			throw botError("That code is not right.");
		}

		await this.store.remove(key);

		const now = Date.now();
		const userKey = KEYS.user + (await emailKey(email));
		const existing = await this.store.plain(userKey, UserSchema);
		const user = existing ?? { id: newId("usr"), email, createdAt: now, updatedAt: now };

		if (!existing) {
			await this.store.putPlain(userKey, UserSchema, user);
			await this.store.putPlain(KEYS.userId + user.id, UserSchema, user);
		}

		const session = await this.issueSession(user, userAgent);

		this.ctx.waitUntil(
			capture(
				this.env,
				"login_completed",
				{ method: "email", new_user: existing === undefined },
				{ userId: user.id },
			),
		);

		return { session, user };
	}

	/** Resolve a browser session to the user it belongs to. */
	async session(id: string): Promise<User | undefined> {
		const session = await this.store.plain(KEYS.authSession + id, AuthSessionSchema);

		if (!session || session.expiresAt < Date.now()) {
			if (session) await this.store.remove(KEYS.authSession + id);

			return undefined;
		}

		return await this.store.plain(KEYS.userId + session.userId, UserSchema);
	}

	async logout(id: string): Promise<void> {
		await this.store.remove(KEYS.authSession + id);
	}

	/** A user by id, without waking anything else. */
	async user(userId: string): Promise<User | undefined> {
		return await this.store.plain(KEYS.userId + userId, UserSchema);
	}

	/** The user for an email, created (never logged in yet) when missing. Used for invitations. */
	async ensureUser(address: string): Promise<User> {
		const email = normaliseEmail(address);

		if (!EMAIL_PATTERN.test(email)) throw botError("Enter a valid email address.");
		const key = KEYS.user + (await emailKey(email));
		const existing = await this.store.plain(key, UserSchema);

		if (existing) return existing;
		const now = Date.now();
		const user = { id: newId("usr"), email, createdAt: now, updatedAt: now };

		await this.store.putPlain(key, UserSchema, user);
		await this.store.putPlain(KEYS.userId + user.id, UserSchema, user);

		return user;
	}

	/** Every identity linked to a user, as the account page lists them. */
	async identities(userId: string): Promise<Identity[]> {
		const prefix = KEYS.userIdentity + userId + ":";
		const index = await this.ctx.storage.list<boolean>({ prefix });
		const identities = await Promise.all(
			[...index.keys()].map((key) => this.store.plain(KEYS.identity + key.slice(prefix.length), IdentitySchema)),
		);

		return identities.filter((identity) => identity !== undefined);
	}

	/**
	 * Link a proven identity.
	 *
	 * One identity belongs to one person, so an identity another user owns is
	 * refused rather than moved. Linking the same one again is a no-op, which is
	 * what an OAuth retry or a repeated text should be.
	 */
	async linkIdentity(userId: string, kind: IdentityKind, externalId: string, label?: string): Promise<Identity> {
		const normalised = normaliseIdentity(kind, externalId);

		if (normalised === undefined) throw botError("That identity cannot be linked.");
		const key = KEYS.identity + kind + ":" + normalised;
		const existing = await this.store.plain(key, IdentitySchema);

		if (existing) {
			if (existing.userId !== userId) throw botError("That identity is already linked to another account.");

			const nextLabel = cleanLabel(label);

			if (nextLabel === undefined || nextLabel === existing.label) return existing;
			const updated = { ...existing, label: nextLabel };

			await this.store.putPlain(key, IdentitySchema, updated);

			return updated;
		}

		const identity: Identity = {
			kind,
			externalId: normalised,
			userId,
			label: cleanLabel(label),
			linkedAt: Date.now(),
		};

		await this.store.putPlain(key, IdentitySchema, identity);
		await this.ctx.storage.put(KEYS.userIdentity + userId + ":" + kind + ":" + normalised, true);

		return identity;
	}

	/** Remove one of a user's identities. */
	async unlinkIdentity(userId: string, kind: IdentityKind, externalId: string): Promise<void> {
		const normalised = normaliseIdentity(kind, externalId);

		if (normalised === undefined) return;
		const key = KEYS.identity + kind + ":" + normalised;
		const existing = await this.store.plain(key, IdentitySchema);

		if (!existing) return;
		if (existing.userId !== userId) throw botError("That identity is not linked to your account.");

		await this.store.remove(key);
		await this.store.remove(KEYS.userIdentity + userId + ":" + kind + ":" + normalised);
	}

	/** The user a messaging identity speaks for, if anyone linked it. */
	async userForIdentity(kind: IdentityKind, externalId: string): Promise<string | undefined> {
		const normalised = normaliseIdentity(kind, externalId);

		if (normalised === undefined) return undefined;
		const identity = await this.store.plain(KEYS.identity + kind + ":" + normalised, IdentitySchema);

		return identity?.userId;
	}

	/**
	 * Start proving an iMessage number.
	 *
	 * The code is shown in the console and texted back from the number. Only its
	 * hash is stored, so neither storage nor a log line can be replayed as proof.
	 */
	async startImessageLink(userId: string, number: string): Promise<{ code: string; expiresAt: number }> {
		const normalised = normaliseNumber(number);

		if (normalised === undefined) throw botError("Enter a valid phone number.");
		const user = await this.user(userId);

		if (!user) throw botError("Sign in again to link a number.");
		const owner = await this.userForIdentity("imessage", normalised);

		if (owner === userId) throw botError("That number is already linked to your account.");
		if (owner !== undefined) throw botError("That number is already linked to another account.");

		const now = Date.now();
		const code = numericCode();
		const expiresAt = now + IDENTITY_CODE_TTL_MS;

		await this.store.putPlain(KEYS.identityPending + normalised, IdentityLinkSchema, {
			number: normalised,
			userId,
			hash: await identityCodeHash(normalised, code, this.secret()),
			expiresAt,
			attempts: 0,
			createdAt: now,
		});

		return { code, expiresAt };
	}

	/** Called when "link <code>" arrives from a number, and consumes the pending code. */
	async confirmImessageLink(number: string, code: string): Promise<{ linked: boolean; userId?: string }> {
		const normalised = normaliseNumber(number);

		if (normalised === undefined) return { linked: false };
		const pending = await this.pendingLink(normalised);

		if (!pending) return { linked: false };
		if (pending.link.expiresAt < Date.now() || pending.link.attempts >= IDENTITY_MAX_ATTEMPTS) {
			await this.store.remove(pending.key);

			return { linked: false };
		}

		const hash = await identityCodeHash(pending.link.number, code.trim(), this.secret());

		if (!sameHash(hash, pending.link.hash)) {
			const attempts = pending.link.attempts + 1;

			if (attempts >= IDENTITY_MAX_ATTEMPTS) await this.store.remove(pending.key);
			else await this.store.putPlain(pending.key, IdentityLinkSchema, { ...pending.link, attempts });

			return { linked: false };
		}

		await this.store.remove(pending.key);
		// Another account may have linked the number while the code was pending.
		const owner = await this.userForIdentity("imessage", pending.link.number);

		if (owner !== undefined && owner !== pending.link.userId) return { linked: false };

		try {
			await this.linkIdentity(pending.link.userId, "imessage", pending.link.number);
		} catch (error) {
			// The number may have been linked elsewhere between the check above and
			// this write. A message arriving with a stale code is not an error.
			if (error instanceof BotError) return { linked: false };

			throw error;
		}

		return { linked: true, userId: pending.link.userId };
	}

	/** The pending link for a number, matching the subscriber part when it is formatted differently. */
	private async pendingLink(number: string): Promise<{ key: string; link: IdentityLink } | undefined> {
		const key = KEYS.identityPending + number;
		const exact = await this.store.plain(key, IdentityLinkSchema);

		if (exact) return { key, link: exact };
		// Someone may type a number without its country code while SendBlue reports
		// the full one, so fall back to comparing the digits that are present.
		const candidates = await this.store.listPlain(KEYS.identityPending, IdentityLinkSchema);
		const match = candidates.find((link) => sameNumber(link.number, number));

		return match ? { key: KEYS.identityPending + match.number, link: match } : undefined;
	}

	/** Record that a user belongs to a server, so the console lists it for them. */
	async addMembership(userId: string, serverId: string): Promise<void> {
		await this.ctx.storage.put(KEYS.memberIndex + userId + ":" + serverId, true);
	}

	/** Remove a user's membership of a server. */
	async removeMembership(userId: string, serverId: string): Promise<void> {
		await this.store.remove(KEYS.memberIndex + userId + ":" + serverId);
	}

	/** Create a server and add it to the owner's list. */
	async createServer(userId: string, name: string): Promise<ServerRef> {
		const now = Date.now();
		const server = {
			id: newId("srv"),
			name: cleanName(name) || "My agent",
			ownerId: userId,
			createdAt: now,
			updatedAt: now,
		};

		await this.store.putPlain(KEYS.serverRef + server.id, ServerRefSchema, server);
		await this.ctx.storage.put(KEYS.ownerIndex + userId + ":" + server.id, true);

		return server;
	}

	/** Every server the user owns or is a member of, deduplicated. */
	async listServers(userId: string): Promise<ServerRef[]> {
		const ownerPrefix = KEYS.ownerIndex + userId + ":";
		const memberPrefix = KEYS.memberIndex + userId + ":";
		const [owned, member] = await Promise.all([
			this.ctx.storage.list<boolean>({ prefix: ownerPrefix }),
			this.ctx.storage.list<boolean>({ prefix: memberPrefix }),
		]);
		const ids = new Set<string>();

		for (const key of owned.keys()) ids.add(key.slice(ownerPrefix.length));
		for (const key of member.keys()) ids.add(key.slice(memberPrefix.length));

		const servers = await Promise.all(
			[...ids].map((id) => this.store.plain(KEYS.serverRef + id, ServerRefSchema)),
		);

		return servers.filter((server) => server !== undefined);
	}

	/** A server's registry entry, whether or not the caller belongs to it. */
	async server(serverId: string): Promise<ServerRef | undefined> {
		return await this.store.plain(KEYS.serverRef + serverId, ServerRefSchema);
	}
}
