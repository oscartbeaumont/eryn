/**
 * The deployment's D1 database: identity, the server registry, and the small
 * lookup tables that every request may need but no single object owns.
 *
 * These used to live in singleton Durable Objects. A singleton sits in one
 * place, serves one call at a time, and restarts on every deploy, so every
 * signed-in page, every incoming message, and every login queued behind it.
 * D1 is read from wherever the request is and needs no restart dance.
 *
 * The schema is applied from code, once per isolate, so a fork, a fresh
 * deployment, and local development all get it without a separate step.
 */

import { log } from "../config.ts";
import { importLegacy } from "./legacy.ts";

/** Bump with a new entry in {@link MIGRATIONS}; never edit an applied one. */
const MIGRATIONS: readonly (readonly string[])[] = [
	[
		`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
		`CREATE TABLE IF NOT EXISTS user (
			id TEXT PRIMARY KEY,
			email TEXT NOT NULL UNIQUE,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS auth_session (
			id TEXT PRIMARY KEY,
			user_id TEXT NOT NULL,
			created_at INTEGER NOT NULL,
			expires_at INTEGER NOT NULL,
			user_agent TEXT
		)`,
		`CREATE INDEX IF NOT EXISTS auth_session_expires ON auth_session (expires_at)`,
		`CREATE TABLE IF NOT EXISTS login_code (
			email TEXT PRIMARY KEY,
			hash TEXT NOT NULL,
			expires_at INTEGER NOT NULL,
			attempts INTEGER NOT NULL,
			created_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS identity (
			kind TEXT NOT NULL,
			external_id TEXT NOT NULL,
			user_id TEXT NOT NULL,
			label TEXT,
			linked_at INTEGER NOT NULL,
			PRIMARY KEY (kind, external_id)
		)`,
		`CREATE INDEX IF NOT EXISTS identity_user ON identity (user_id)`,
		`CREATE TABLE IF NOT EXISTS identity_link (
			number TEXT PRIMARY KEY,
			user_id TEXT NOT NULL,
			hash TEXT NOT NULL,
			expires_at INTEGER NOT NULL,
			attempts INTEGER NOT NULL,
			created_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS server (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			owner_id TEXT NOT NULL,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS server_owner ON server (owner_id)`,
		`CREATE TABLE IF NOT EXISTS server_member (
			user_id TEXT NOT NULL,
			server_id TEXT NOT NULL,
			PRIMARY KEY (user_id, server_id)
		)`,
		`CREATE TABLE IF NOT EXISTS discord_guild (
			guild_id TEXT PRIMARY KEY,
			server_id TEXT NOT NULL,
			connection_id TEXT NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS machine_pairing (
			code TEXT PRIMARY KEY,
			user_id TEXT NOT NULL,
			created_at INTEGER NOT NULL,
			expires_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS machine_device (
			device_code TEXT PRIMARY KEY,
			user_code TEXT NOT NULL UNIQUE,
			machine TEXT NOT NULL,
			status TEXT NOT NULL,
			user_id TEXT,
			created_at INTEGER NOT NULL,
			expires_at INTEGER NOT NULL
		)`,
	],
	[
		// A login code request now has a short minimum interval and a small
		// per-account minute budget instead of one send per minute.
		`ALTER TABLE login_code ADD COLUMN window_started_at INTEGER NOT NULL DEFAULT 0`,
		`ALTER TABLE login_code ADD COLUMN send_count INTEGER NOT NULL DEFAULT 0`,
	],
	[
		// Linking starts in chat now: the person asks from Discord or iMessage and
		// confirms in the browser, instead of typing a number and texting a code.
		`DROP TABLE IF EXISTS identity_link`,
		`CREATE TABLE IF NOT EXISTS identity_claim (
			hash TEXT PRIMARY KEY,
			kind TEXT NOT NULL,
			external_id TEXT NOT NULL,
			label TEXT,
			expires_at INTEGER NOT NULL,
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS identity_claim_identity ON identity_claim (kind, external_id)`,
	],
	[
		// Machines were removed: nothing pairs a computer any more.
		`DROP TABLE IF EXISTS machine_pairing`,
		`DROP TABLE IF EXISTS machine_device`,
	],
];

let ready: Promise<D1Database> | undefined;

/** The database, with the schema applied and the old objects' data imported. */
export async function database(env: Env): Promise<D1Database> {
	ready ??= prepare(env).catch((error: unknown) => {
		// A failed start is retried by the next caller, not cached forever.
		ready = undefined;

		throw error;
	});

	return await ready;
}

async function prepare(env: Env): Promise<D1Database> {
	const db = env.DB;
	const applied = await schemaVersion(db);

	for (let version = applied; version < MIGRATIONS.length; version++) {
		const statements = MIGRATIONS[version] ?? [];

		await db.batch([
			...statements.map((sql) => db.prepare(sql)),
			db
				.prepare("INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
				.bind(String(version + 1)),
		]);
		log("db", "applied schema " + (version + 1));
	}

	await importLegacy(env, db);

	return db;
}

async function schemaVersion(db: D1Database): Promise<number> {
	try {
		const row = await db.prepare("SELECT value FROM meta WHERE key = 'schema'").first<{ value: string }>();

		return row ? Number(row.value) : 0;
	} catch {
		// No meta table yet: a fresh database.
		return 0;
	}
}

/** Delete rows nothing can use any more. The Worker's cron calls this. */
export async function sweep(env: Env): Promise<void> {
	const db = await database(env);
	const now = Date.now();

	await db.batch([
		db.prepare("DELETE FROM auth_session WHERE expires_at < ?").bind(now),
		db.prepare("DELETE FROM login_code WHERE expires_at < ?").bind(now),
		db.prepare("DELETE FROM identity_claim WHERE expires_at < ?").bind(now),
	]);
}