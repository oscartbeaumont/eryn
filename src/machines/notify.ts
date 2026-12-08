/**
 * Telling an Eryn server that a machine finished a job it started.
 *
 * The Server's machineJobFinished method belongs to another workstream and may
 * not exist yet. Keeping the one cast here means the rest of the Machines
 * object compiles against a missing method, and a deployment without it logs
 * one line instead of failing the job.
 */

import { log } from "../config.ts";
import { describeError } from "../errors.ts";
import { fromObject } from "../platform/clients.ts";
import type { JobView } from "./schema.ts";

/** What the Server needs to tell a conversation that its machine job finished. */
export interface MachineJobFinished {
	readonly serverId: string;
	readonly channel: string;
	readonly sessionID?: string;
	readonly job: JobView;
	readonly machineName: string;
}

/**
 * The exact argument of the Server method. It is mutable so the optional
 * session id can be left out rather than sent as an explicit undefined.
 */
interface ServerJobNotice {
	channel: string;
	sessionID?: string;
	job: JobView;
	machineName: string;
}

/** The Server method this workstream depends on. */
interface ServerWithMachineJobs {
	machineJobFinished(input: ServerJobNotice): Promise<void>;
}

/**
 * Report a finished job to the server that enqueued it.
 *
 * Always resolves: a machine finishing its work is more important than the
 * message back, so a stale or missing Server method is logged and dropped.
 */
export async function notifyMachineJobFinished(env: Env, notice: MachineJobFinished): Promise<void> {
	try {
		const peer: unknown = fromObject(env).server(notice.serverId);
		const server = peer as ServerWithMachineJobs;
		const input: ServerJobNotice = {
			channel: notice.channel,
			job: notice.job,
			machineName: notice.machineName,
		};

		if (notice.sessionID !== undefined) input.sessionID = notice.sessionID;
		await server.machineJobFinished(input);
	} catch (error) {
		log(
			"machines",
			"could not report job " + notice.job.id + " to server " + notice.serverId + ": " + describeError(error),
		);
	}
}