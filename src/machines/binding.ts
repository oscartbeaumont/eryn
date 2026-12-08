/**
 * How this module reaches the Machines namespace.
 *
 * The binding and the typed peer are added to the shared platform files by the
 * engineer who owns them. Until then the namespace is looked up structurally so
 * only this file knows the shape the deployment must bind: MACHINES, one
 * Durable Object class named Machines.
 */

import { client } from "../platform/rpc.ts";
import type { Client } from "../platform/rpc.ts";
import type { Machines } from "./do.ts";

/** The singleton instance that only holds pairing and device codes. */
export const PAIRING_NAME = "~pairing";

/** The part of the deployment environment this feature needs. */
interface MachinesEnv {
	readonly MACHINES: DurableObjectNamespace<Machines>;
}

/**
 * The Machines namespace, or undefined when the deployment did not bind it.
 *
 * A deployment that never opted in should still serve every other route, so a
 * missing binding is a clear 503 at the edge rather than a crash on import.
 */
export function machinesNamespace(env: Env): DurableObjectNamespace<Machines> | undefined {
	return (env as Env & Partial<MachinesEnv>).MACHINES;
}

/** The stub for one person's machines object. */
export function machinesStub(env: Env, userId: string): DurableObjectStub | undefined {
	const namespace = machinesNamespace(env);

	return namespace?.get(namespace.idFromName(userId));
}

/** A typed client for one person's machines object. */
export function machinesClient(env: Env, userId: string, origin?: string): Client<Machines> | undefined {
	const stub = machinesStub(env, userId);

	return stub ? client<Machines>(stub, undefined, origin) : undefined;
}

/** A typed client for the pairing object. */
export function pairingClient(env: Env, origin?: string): Client<Machines> | undefined {
	const namespace = machinesNamespace(env);

	if (!namespace) return undefined;

	return client<Machines>(namespace.get(namespace.idFromName(PAIRING_NAME)), undefined, origin);
}