/**
 * The control plane.
 *
 * One object owns identity: users, email login codes, browser sessions, and the
 * registry of Eryn servers. It deliberately knows nothing about agents, files,
 * or messaging, so a login does not wake a server's OpenCode host.
 */

import { capture, pseudonym } from "../analytics.ts";
import {
	consoleLoginAttempt,
	fetchConsoleIdentity,
	pollConsoleDeviceToken,
	registerConsoleClient,
	requestConsoleDeviceCode,
	revokeConsoleToken,
} from "../auth/console.ts";
import { codeHash, emailKey, loginCode, normaliseEmail } from "../auth/crypto.ts";
import { mailer } from "../auth/email.ts";
import { KEYS, sessionSecret } from "../config.ts";
import {
	AuthSessionSchema,
	ConsoleClientSchema,
	ConsoleLoginSchema,
	LoginCodeSchema,
	ServerRefSchema,
	UserSchema,
} from "../core/schema.ts";
import type { ConsoleClient, ServerRef, User } from "../core/schema.ts";
import { newId } from "../core/ids.ts";
import { recordStore } from "../core/store.ts";
import type { RecordStore } from "../core/store.ts";
import { botError } from "../errors.ts";
import { RpcObject } from "../platform/object.ts";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const CODE_TTL_MS = 10 * 60 * 1000;

const MAX_ATTEMPTS = 5;

const CODE_COOLDOWN_MS = 60 * 1000;

/** How long a Console sign-in may sit unfinished. */
const CONSOLE_LOGIN_TTL_MS = 10 * 60 * 1000;

interface StartedConsoleLogin {
	readonly attempt: string;
	readonly userCode: string;
	readonly verificationUrl: string;
	readonly expiresAt: number;
	readonly interval: number;
}

/** What one poll of a started Console login found. */
type ConsoleLoginPoll =
	| {
			readonly status: "pending";
			readonly userCode: string;
			readonly verificationUrl: string;
			readonly expiresAt: number;
			readonly interval: number;
	  }
	| { readonly status: "complete"; readonly session: string; readonly user: User }
	| { readonly status: "failed"; readonly message: string };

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

	/** The public Console client for this deployment, registered on first use. */
	private async consoleClient(): Promise<ConsoleClient> {
		const existing = await this.store.plain(KEYS.consoleClient, ConsoleClientSchema);

		if (existing) return existing;
		const client = { clientId: await registerConsoleClient(), createdAt: Date.now() };

		await this.store.putPlain(KEYS.consoleClient, ConsoleClientSchema, client);

		return client;
	}

	/** Send a login code, refusing to spam an address. */
	async requestCode(address: string): Promise<{ sent: boolean; error?: string }> {
		const email = normaliseEmail(address);

		if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw botError("Enter a valid email address.");

		const emailHash = await emailKey(email);
		const key = KEYS.loginCode + emailHash;
		const previous = await this.store.plain(key, LoginCodeSchema);

		if (previous && Date.now() - previous.createdAt < CODE_COOLDOWN_MS) {
			throw botError("A code was just sent. Wait a minute before asking for another.");
		}

		const code = loginCode();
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

	/** Start a Console device login: request a code for the person to approve. */
	async startConsoleLogin(origin: string): Promise<StartedConsoleLogin> {
		const client = await this.consoleClient();
		const device = await requestConsoleDeviceCode(client.clientId);
		const attempt = consoleLoginAttempt();
		const now = Date.now();
		const expiresAt = Math.min(device.expiresAt, now + CONSOLE_LOGIN_TTL_MS);

		await this.store.putPlain(KEYS.consoleLogin + attempt, ConsoleLoginSchema, {
			deviceCode: device.deviceCode,
			userCode: device.userCode,
			verificationUrl: device.verificationUrl,
			interval: device.interval,
			origin,
			createdAt: now,
			expiresAt,
		});

		return {
			attempt,
			userCode: device.userCode,
			verificationUrl: device.verificationUrl,
			expiresAt,
			interval: device.interval,
		};
	}

	/** Poll a started Console login once, and finish it when it is approved. */
	async pollConsoleLogin(attempt: string, origin: string, userAgent?: string): Promise<ConsoleLoginPoll> {
		const key = KEYS.consoleLogin + attempt;
		const pending = await this.store.plain(key, ConsoleLoginSchema);

		if (!pending || pending.expiresAt < Date.now() || pending.origin !== origin) {
			if (pending) await this.store.remove(key);

			return { status: "failed", message: "That sign-in has expired. Start again." };
		}

		const client = await this.store.plain(KEYS.consoleClient, ConsoleClientSchema);

		if (!client) return { status: "failed", message: "OpenCode Console sign-in is not configured." };
		const result = await pollConsoleDeviceToken(client.clientId, pending.deviceCode);

		if (result.status === "pending") {
			return {
				status: "pending",
				userCode: pending.userCode,
				verificationUrl: pending.verificationUrl,
				expiresAt: pending.expiresAt,
				interval: pending.interval,
			};
		}

		if (result.status === "failed") {
			await this.store.remove(key);

			return result;
		}

		await this.store.remove(key);

		try {
			const identity = await fetchConsoleIdentity(result.accessToken);
			const email = normaliseEmail(identity.email);

			if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
				return { status: "failed", message: "OpenCode Console did not return an email address." };
			}

			const now = Date.now();
			const userKey = KEYS.consoleUser + identity.id;
			const existing = await this.store.plain(userKey, UserSchema);
			const user: User = existing
				? { ...existing, email, updatedAt: now, consoleId: identity.id }
				: { id: newId("usr"), email, consoleId: identity.id, createdAt: now, updatedAt: now };

			await this.store.putPlain(userKey, UserSchema, user);
			if (!existing) await this.store.putPlain(KEYS.userId + user.id, UserSchema, user);

			const session = await this.issueSession(user, userAgent);

			this.ctx.waitUntil(
				capture(
					this.env,
					"login_completed",
					{ method: "console", new_user: existing === undefined },
					{ userId: user.id },
				),
			);

			return { status: "complete", session, user };
		} finally {
			// The grant can act as the user, so it is not kept once the identity is known.
			await revokeConsoleToken(client.clientId, result.accessToken);
			if (result.refreshToken) await revokeConsoleToken(client.clientId, result.refreshToken, "refresh_token");
		}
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

	async listServers(userId: string): Promise<ServerRef[]> {
		const prefix = KEYS.ownerIndex + userId + ":";
		const index = await this.ctx.storage.list<boolean>({ prefix });
		const servers = await Promise.all(
			[...index.keys()].map((key) => this.store.plain(KEYS.serverRef + key.slice(prefix.length), ServerRefSchema)),
		);

		return servers.filter((server) => server !== undefined);
	}
}
