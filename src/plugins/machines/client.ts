/**
 * The Machines object, as the agent tools use it.
 *
 * The object lives in `src/machines`; these types name only the six RPC methods
 * the tools call and the fields they read. Keeping that narrow contract here
 * means the tool code compiles against one file, and this is the one place that
 * names the Machines peer before `src/platform/clients.ts` declares it.
 */

import type { JobOp } from "../../../packages/opencode-eryn/src/protocol.ts";
import { fromObject } from "../../platform/clients.ts";
import type { Peers } from "../../platform/clients.ts";

/** A job's place in its lifecycle; only the last three are finished. */
export type JobStatus = "queued" | "sent" | "running" | "done" | "failed" | "cancelled";

/**
 * One paired machine as the tools display it.
 *
 * `online` is computed by the object from live sockets rather than stored, so
 * an offline machine can still have queued jobs waiting for it.
 */
export interface MachineView {
	readonly id: string;
	readonly name: string;
	readonly online: boolean;
	/** The last time any socket for the machine authenticated. */
	readonly lastSeenAt?: number;
	/** Directories of the OpenCode instances currently connected. */
	readonly directories?: readonly string[];
	/** Jobs waiting for the machine to reconnect or pick them up. */
	readonly queued?: number;
}

/** The account-level switch that lets a server use a person's machines. */
export interface MachinesSettings {
	readonly allowedServers: readonly string[];
}

/** The conversation a job came from, so the object can report back when it ends. */
export interface JobOrigin {
	readonly serverId: string;
	readonly channel: string;
	readonly sessionID?: string;
}

/** What the tools need to know about a queued or finished job. */
export interface JobView {
	readonly id: string;
	readonly machineId: string;
	readonly op: JobOp["op"];
	readonly status: JobStatus;
	/** The plugin's result payload: a `RunResult`, an `ApiInput` result, or a `Description`. */
	readonly result?: unknown;
	readonly error?: string;
	readonly progress?: string;
}

/** The subset of the Machines object's RPC this plugin calls. */
export interface MachinesApi {
	machines(): Promise<readonly MachineView[]>;
	settings(): Promise<MachinesSettings>;
	enqueue(machineId: string, job: JobOp, origin?: JobOrigin): Promise<JobView>;
	job(jobId: string): Promise<JobView | undefined>;
	waitForJob(jobId: string, timeoutMs: number): Promise<JobView>;
	cancel(jobId: string): Promise<JobView>;
}

/** The peer `fromObject` grows when the Machines object lands. */
type MachinesPeer = { machines(userId: string): MachinesApi };

/** A typed client for a person's Machines object. */
export function machinesClient(env: Env, userId: string): MachinesApi {
	// SAFETY: `fromObject` names every internal object through `Peers`; this is
	// the one place that names the Machines link, so the tools stay typed
	// against {@link MachinesApi} even before `Peers` declares it.
	const peers = fromObject(env) as Peers & Partial<MachinesPeer>;

	if (typeof peers.machines !== "function") {
		throw new Error(
			"Machines are not enabled on this deployment. Ask the operator to bind the MACHINES object.",
		);
	}

	return peers.machines(userId);
}
