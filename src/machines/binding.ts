/**
 * How this module reaches the Machines namespace.
 *
 * The binding and the typed peer live in the shared platform files; this is
 * the thin adapter the machine routes and tools use, so neither has to name the
 * deployment's binding shape.
 */

import { fromObject } from "../platform/clients.ts";
import { client } from "../platform/rpc.ts";
import type { Client } from "../platform/rpc.ts";
import type { Machines } from "./do.ts";

/** The singleton instance that only holds pairing and device codes. */
export const PAIRING_NAME = "~pairing";

/** The stub for one person's machines object. */
export function machinesStub(env: Env, userId: string): DurableObjectStub {
	return env.MACHINES.get(env.MACHINES.idFromName(userId));
}

/** A typed client for one person's machines object. */
export function machinesClient(env: Env, userId: string, origin?: string): Client<Machines> {
	return fromObject(env, origin).machines(userId);
}

/** A typed client for the pairing object. */
export function pairingClient(env: Env, origin?: string): Client<Machines> {
	return client<Machines>(env.MACHINES.get(env.MACHINES.idFromName(PAIRING_NAME)), undefined, origin);
}
