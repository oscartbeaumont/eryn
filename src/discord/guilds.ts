/**
 * Which Eryn server each Discord guild belongs to.
 *
 * The gateway socket, the interaction endpoint, and a server connecting a
 * guild all need this, from different places, so it lives in D1 rather than
 * in any one of them.
 */

import { database } from "../db/index.ts";
import { botError } from "../errors.ts";

export interface GuildBinding {
	readonly serverId: string;
	readonly connectionId: string;
}

/** The server and connection a guild routes to, if one bound it. */
export async function guildBinding(env: Env, guildId: string): Promise<GuildBinding | undefined> {
	const row = await (await database(env))
		.prepare("SELECT server_id, connection_id FROM discord_guild WHERE guild_id = ?")
		.bind(guildId)
		.first<{ server_id: string; connection_id: string }>();

	return row ? { serverId: row.server_id, connectionId: row.connection_id } : undefined;
}

/** Route a guild's messages to one Eryn server connection. One guild, one server. */
export async function registerGuild(env: Env, guildId: string, serverId: string, connectionId: string): Promise<void> {
	const row = await (await database(env))
		.prepare(
			`INSERT INTO discord_guild (guild_id, server_id, connection_id) VALUES (?1, ?2, ?3)
			 ON CONFLICT (guild_id) DO UPDATE SET connection_id = ?3 WHERE discord_guild.server_id = ?2
			 RETURNING server_id`,
		)
		.bind(guildId, serverId, connectionId)
		.first();

	if (!row) throw botError("That Discord server is already connected to another Eryn server.");
}

/** Stop routing a guild after its connection is removed. */
export async function unregisterGuild(env: Env, guildId: string, serverId: string): Promise<void> {
	await (await database(env))
		.prepare("DELETE FROM discord_guild WHERE guild_id = ? AND server_id = ?")
		.bind(guildId, serverId)
		.run();
}

/** How many guilds are bound, for the health check. */
export async function guildCount(env: Env): Promise<number> {
	const row = await (await database(env)).prepare("SELECT COUNT(*) AS count FROM discord_guild").first<{ count: number }>();

	return row?.count ?? 0;
}