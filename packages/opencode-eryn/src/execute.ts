import type { Plugin } from "@opencode/plugin";
import { describeMachine } from "./describe.ts";
import type { JobOutcomeInput } from "./jobs.ts";
import type { Logger } from "./log.ts";
import { jsonSafe, resolveMethod } from "./methods.ts";
import type { JsonValue } from "./object.ts";
import type { ApiInput, ServerFrame } from "./protocol.ts";
import { runMachineJob } from "./run.ts";

/** A job frame as delivered by the Machines object. */
export type JobFrame = Extract<ServerFrame, { readonly type: "job" }>;

/** Runs one job and reports what happened, before it is framed and stored. */
export type JobExecutor = (job: JobFrame, signal: AbortSignal, progress: (text: string) => void) => Promise<JobOutcomeInput>;

/** Wires the protocol's three operations to the plugin context. */
export function createExecutor(context: Plugin.Context, logger: Logger): JobExecutor {
	return async (job, signal, progress) => {
		switch (job.op) {
			case "describe":
				return { ok: true, value: await describeMachine(context, logger) };
			case "api":
				return { ok: true, value: await callApi(context, job.input) };
			case "run":
				return { ok: true, value: await runMachineJob(context, job.input, { signal, progress }) };
			default:
				return { ok: false, error: "unknown job operation" };
		}
	};
}

/**
 * The generic escape hatch: call any allowlisted context method with the given
 * input and return a JSON-safe copy. Everything that is not a listed method is
 * refused, and the refusal names describe so the caller can recover.
 */
export async function callApi(context: Plugin.Context, input: ApiInput): Promise<JsonValue | undefined> {
	const method = resolveMethod(context, input.method);
	if (method === undefined) {
		throw new Error('method "' + input.method + '" is not available; call describe to list the methods');
	}
	const value = await method.call(input.input);
	return jsonSafe(value);
}
