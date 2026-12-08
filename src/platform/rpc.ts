/**
 * Calls between the Worker and the Durable Objects: the caller's half.
 *
 * Every object extends `RpcObject` (`./object.ts`) and exposes plain async
 * methods; a caller gets a typed client for it from {@link client}. Each call
 * travels through one entry point, `invoke`, because two things have to ride
 * along that an object cannot learn by itself:
 *
 * - The deploy the caller runs. A deploy does not restart a live object: it
 *   keeps running the code it started with, and even its own version binding
 *   keeps reporting that deploy. The Worker always runs the current code, so
 *   it says which deploy is current and an object that has fallen behind
 *   restarts itself once it is idle.
 * - The public origin. An object never sees the Worker's URL, so it cannot
 *   build a link (a webhook, an OAuth redirect, the MCP endpoint) on its own.
 *
 * Only this deployment's own code holds a stub, so the callers are trusted:
 * arguments are typed, not decoded. Anything from outside is decoded at the
 * edge before it reaches a call.
 */

import { botError } from "../errors.ts";
import type { RpcObject } from "./object.ts";

export interface CallContext {
	readonly deploy: string | undefined;
	readonly origin: string | undefined;
}

/**
 * Marks a refusal on its way across RPC. A thrown error reaches the caller as
 * a plain `Error` with only its message, so the marker is what lets a refusal
 * stay a refusal over any number of hops instead of becoming a failure.
 */
const REFUSAL = "eryn-refusal:";

/** A refusal as it is thrown across RPC. */
export function refusal(message: string, cause: unknown): Error {
	return new Error(REFUSAL + message, { cause });
}

/** The error a caller sees for one thrown across RPC. */
function received(error: unknown): unknown {
	return error instanceof Error && error.message.startsWith(REFUSAL) ? botError(error.message.slice(REFUSAL.length)) : error;
}

/** The methods an object exposes, as its callers see them. */
export type Client<T> = {
	readonly [K in Exclude<keyof T, keyof RpcObject>]: T[K] extends (...args: infer A) => infer R
		? (...args: A) => Promise<Awaited<R>>
		: never;
};

/** A typed client for one object. */
export function client<T extends RpcObject>(
	stub: DurableObjectStub,
	deploy: string | undefined,
	origin?: string,
): Client<T> {
	const call: CallContext = { deploy, origin: origin?.replace(/\/$/, "") };
	// SAFETY: every object extends RpcObject, so `invoke` is the stub's one RPC
	// method; the generated stub type does not know which class it addresses.
	const remote = stub as unknown as Pick<RpcObject, "invoke">;
	const methods = new Proxy(
		{},
		{
			get: (_target, method) =>
				// A client is not a promise: answering `then` would make `await`
				// call the object.
				method === "then" || typeof method !== "string"
					? undefined
					: async (...args: unknown[]) => {
							try {
								return await remote.invoke(call, method, args);
							} catch (error) {
								throw received(error);
							}
						},
		},
	);

	// SAFETY: each property is a function forwarding to the method of that name.
	return methods as Client<T>;
}