/**
 * The callee's half of the RPC between the Worker and the Durable Objects.
 * See `./rpc.ts` for why every call arrives at one entry point.
 */

import { DurableObject } from "cloudflare:workers";

import { log } from "../config.ts";
import { BotError, describeError } from "../errors.ts";
import { refusal } from "./rpc.ts";
import type { CallContext } from "./rpc.ts";

const DEPLOY_KEY = "rpc:deploy";

const ORIGIN_KEY = "rpc:origin";

/** How soon after a newer deploy calls in the object restarts. */
const RESTART_DELAY_MS = 1_000;

export abstract class RpcObject extends DurableObject<Env> {
	/** The public origin the Worker last served this object from. */
	protected origin: string | undefined;

	/** A newer deploy has called in; the alarm restarts into it. */
	protected restartPending = false;

	/** Calls still running. A restart aborts them, so it waits for none. */
	private calls = 0;

	/** The one RPC entry point. Every client call arrives here. */
	async invoke(call: CallContext, method: string, args: readonly unknown[]): Promise<unknown> {
		const target: unknown = method in RpcObject.prototype ? undefined : Reflect.get(this, method);

		if (typeof target !== "function") throw new Error("Unknown method: " + method);
		this.calls += 1;

		try {
			await this.enter(call);

			return await this.around(async (): Promise<unknown> => await Reflect.apply(target, this, args));
		} catch (error) {
			// A refusal is for the person who asked; anything else is a bug, and
			// its message stays in this object's log rather than a web page.
			if (error instanceof BotError) throw refusal(error.message, error);
			log(this.constructor.name.toLowerCase(), method + " failed: " + describeError(error));

			throw new Error("Eryn could not complete that. Try again shortly.", { cause: error });
		} finally {
			this.calls -= 1;
		}
	}

	/** Wraps every call. An object that must know when it is idle overrides this. */
	protected async around<T>(run: () => Promise<T>): Promise<T> {
		return await run();
	}

	/** Restart into a newer deploy once no call is running. An object with other work in flight overrides this to wait for it too. */
	async alarm(): Promise<void> {
		if (!this.restartPending) return;

		// Aborting fails every call in flight, such as a login whose email is
		// still sending, so wait until the object is quiet.
		if (this.calls > 0) return await this.ctx.storage.setAlarm(Date.now() + RESTART_DELAY_MS);

		// The retried alarm runs in the new instance, which re-arms its own schedule.
		this.ctx.abort("deploy changed", { retryAlarm: true });
	}

	/** The public origin, after a restart has cleared it from memory. */
	protected async knownOrigin(): Promise<string | undefined> {
		this.origin ??= await this.ctx.storage.get<string>(ORIGIN_KEY);

		return this.origin;
	}

	private async enter(call: CallContext): Promise<void> {
		if (call.origin && call.origin !== this.origin) {
			this.origin = call.origin;
			await this.ctx.storage.put(ORIGIN_KEY, call.origin);
		}

		if (!call.deploy || this.restartPending) return;
		const seen = await this.ctx.storage.get<string>(DEPLOY_KEY);

		if (seen === call.deploy) return;
		await this.ctx.storage.put(DEPLOY_KEY, call.deploy);

		// A first call has nothing to compare with; only a change restarts.
		if (seen === undefined) return;
		this.restartPending = true;
		await this.ctx.storage.setAlarm(Date.now() + RESTART_DELAY_MS);
	}
}
