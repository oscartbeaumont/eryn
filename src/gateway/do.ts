/**
 * The object that used to hold the Discord gateway.
 *
 * The gateway now lives in the Worker's cron (see `./relay.ts`), because a
 * Durable Object holding an outbound WebSocket is billed for every second of
 * the month. What is left: the guild bindings this object held before D1, for
 * the one-off import, and a `wake` that an older deploy's instance answers by
 * restarting into this code, which closes its socket for good.
 */

import { KEYS } from "../config.ts";
import type { LegacyGuild } from "../db/legacy.ts";
import { RpcObject } from "../platform/object.ts";

export class Gateway extends RpcObject {
	override async alarm(): Promise<void> {
		if (this.restartPending) return await super.alarm();

		// The old keep-alive alarm; nothing needs this object awake any more.
		await this.ctx.storage.deleteAlarm();
	}

	/**
	 * Does nothing. A call from a newer deploy is what restarts an old instance,
	 * which closes the socket it held. The D1 import calls this while the
	 * database is still being prepared, so it must not read D1.
	 */
	async wake(): Promise<void> {}

	/** The guild bindings this object used to hold, for the one-off import into D1. */
	async exportGuilds(): Promise<LegacyGuild[]> {
		const [servers, connections] = await Promise.all([
			this.ctx.storage.list<string>({ prefix: KEYS.guildIndex }),
			this.ctx.storage.list<string>({ prefix: KEYS.guildConnection }),
		]);

		return [...servers].flatMap(([key, serverId]) => {
			const guildId = key.slice(KEYS.guildIndex.length);
			const connectionId = connections.get(KEYS.guildConnection + guildId);

			return connectionId ? [{ guildId, serverId, connectionId }] : [];
		});
	}
}
