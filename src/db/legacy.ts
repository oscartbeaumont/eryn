/**
 * The one-off move from the singleton Durable Objects into D1.
 *
 * Users, sessions, servers, memberships, linked identities, and Discord guild
 * bindings are copied once, in one transaction, before anything reads the
 * database. Login codes, pending links, and pairing codes are not: they expire
 * within the hour, and asking again is cheap.
 *
 * A live object keeps running the code it started with until it restarts into
 * a newer deploy, and the old code has no export method. So the import first
 * makes a call the old code knows, which tells the object a newer deploy
 * exists, and then retries the export until the restarted object answers it.
 *
 * Remove this file, and the `Control` export, once every deployment has run it.
 */

import { log } from "../config.ts";
import type { AuthSession, Identity, ServerRef, User } from "../core/schema.ts";
import { describeError } from "../errors.ts";
import { client } from "../platform/rpc.ts";
import type { Control } from "../control/legacy.ts";
import type { Gateway } from "../gateway/do.ts";

export interface LegacyControl {
	readonly users: readonly User[];
	readonly sessions: readonly AuthSession[];
	readonly servers: readonly ServerRef[];
	readonly members: readonly (readonly [userId: string, serverId: string])[];
	readonly identities: readonly Identity[];
}

export interface LegacyGuild {
	readonly guildId: string;
	readonly serverId: string;
	readonly connectionId: string;
}

const ATTEMPTS = 40;

const RETRY_MS = 1_000;

export async function importLegacy(env: Env, db: D1Database): Promise<void> {
	const done = await db.prepare("SELECT value FROM meta WHERE key = 'legacy'").first();

	if (done) return;

	const deploy = env.CF_VERSION?.id;
	const control = client<Control>(env.CONTROL.get(env.CONTROL.idFromName("control")), deploy);
	const gateway = client<Gateway>(env.GATEWAY.get(env.GATEWAY.idFromName("gateway")), deploy);
	// The nudges are calls the old code knows: each tells its object to restart
	// into this deploy.
	const [legacy, guilds] = await Promise.all([
		retry("control", () => control.exportRecords(), async () => {
			await control.user("");
		}),
		retry("gateway", () => gateway.exportGuilds(), async () => {
			await gateway.wake();
		}),
	]);
	const now = Date.now();
	const statements = [
		...legacy.users.map((user) =>
			db
				.prepare("INSERT OR IGNORE INTO user (id, email, created_at, updated_at) VALUES (?, ?, ?, ?)")
				.bind(user.id, user.email, user.createdAt, user.updatedAt),
		),
		...legacy.sessions
			.filter((session) => session.expiresAt > now)
			.map((session) =>
				db
					.prepare(
						"INSERT OR IGNORE INTO auth_session (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)",
					)
					.bind(session.id, session.userId, session.createdAt, session.expiresAt, session.userAgent ?? null),
			),
		...legacy.servers.map((server) =>
			db
				.prepare("INSERT OR IGNORE INTO server (id, name, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
				.bind(server.id, server.name, server.ownerId, server.createdAt, server.updatedAt),
		),
		...legacy.members.map(([userId, serverId]) =>
			db.prepare("INSERT OR IGNORE INTO server_member (user_id, server_id) VALUES (?, ?)").bind(userId, serverId),
		),
		...legacy.identities.map((identity) =>
			db
				.prepare(
					"INSERT OR IGNORE INTO identity (kind, external_id, user_id, label, linked_at) VALUES (?, ?, ?, ?, ?)",
				)
				.bind(identity.kind, identity.externalId, identity.userId, identity.label ?? null, identity.linkedAt),
		),
		...guilds.map((guild) =>
			db
				.prepare("INSERT OR IGNORE INTO discord_guild (guild_id, server_id, connection_id) VALUES (?, ?, ?)")
				.bind(guild.guildId, guild.serverId, guild.connectionId),
		),
		db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('legacy', ?)").bind(String(now)),
	];

	await db.batch(statements);
	log(
		"db",
		`imported ${legacy.users.length} users, ${legacy.servers.length} servers, ${legacy.identities.length} identities, ${guilds.length} guilds`,
	);
}

async function retry<T>(name: string, run: () => Promise<T>, nudge: () => Promise<void>): Promise<T> {
	await nudge().catch(() => undefined);

	for (let attempt = 1; ; attempt++) {
		try {
			return await run();
		} catch (error) {
			if (attempt >= ATTEMPTS) throw new Error(`Could not export ${name}: ${describeError(error)}`, { cause: error });
			await new Promise<void>((resolve) => {
				setTimeout(resolve, RETRY_MS);
			});
		}
	}
}