/**
 * What is left of the old control-plane object.
 *
 * Identity and the server registry now live in D1 (`./index.ts`). This class
 * stays only so `../db/legacy.ts` can read the records it held. Replace it with
 * a deleted-class tombstone once every deployment has imported.
 */

import { KEYS } from "../config.ts";
import { AuthSessionSchema, IdentitySchema, ServerRefSchema, UserSchema } from "../core/schema.ts";
import { recordStore } from "../core/store.ts";
import type { RecordStore } from "../core/store.ts";
import type { LegacyControl } from "../db/legacy.ts";
import { RpcObject } from "../platform/object.ts";

export class Control extends RpcObject {
	private readonly store: RecordStore;

	constructor(state: DurableObjectState, env: Env) {
		super(state, env);
		this.store = recordStore(state.storage, env.ENCRYPTION_KEY);
	}

	/**
	 * A method the pre-D1 class also had. The import calls it first so that an
	 * object still running the old code learns a newer deploy exists.
	 */
	async user(_id: string): Promise<undefined> {
		return undefined;
	}

	/** Every record worth keeping, for the one-off import into D1. */
	async exportRecords(): Promise<LegacyControl> {
		const [users, sessions, servers, identities, members] = await Promise.all([
			this.store.listPlain(KEYS.userId, UserSchema),
			this.store.listPlain(KEYS.authSession, AuthSessionSchema),
			this.store.listPlain(KEYS.serverRef, ServerRefSchema),
			this.store.listPlain(KEYS.identity, IdentitySchema),
			this.ctx.storage.list({ prefix: KEYS.memberIndex }),
		]);

		return {
			users,
			sessions,
			servers,
			identities,
			// `<userId>:<serverId>`; neither id contains a colon.
			members: [...members.keys()].flatMap((key) => {
				const [userId, serverId] = key.slice(KEYS.memberIndex.length).split(":");

				return userId && serverId ? [[userId, serverId] as const] : [];
			}),
		};
	}
}