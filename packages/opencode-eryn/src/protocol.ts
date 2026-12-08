/**
 * The wire protocol between the Eryn machine plugin and Eryn's Machines object.
 *
 * Both sides import this file: the plugin bundles it, and the Worker validates
 * every frame against it at the edge. Frames are JSON text over one WebSocket.
 * Keep it dependency-free: the plugin ships without any runtime packages.
 *
 * Lifecycle: the plugin opens `GET <origin>/machines/connect?user=<userId>&machine=<machineId>`,
 * sends `hello` with its token as the first frame, and receives `welcome` or a
 * close with code 4401. Jobs are delivered at least once; the plugin answers
 * a job id it has already run with the stored result instead of running it again.
 */

export const PROTOCOL_VERSION = 1;

/** Close codes the server uses. The plugin must not reconnect after 4401 or 4403. */
export const CLOSE = {
	/** The token was missing or wrong: pair again. */
	unauthorized: 4401,
	/** The machine was revoked in the console. */
	revoked: 4403,
	/** A newer connection for the same machine and directory replaced this one. */
	replaced: 4409,
	/** No hello within the deadline. */
	timeout: 4408,
} as const;

/** How often the plugin sends `ping`; two missed `pong`s mean the socket is dead. */
export const HEARTBEAT_MS = 25_000;

/** The largest result or progress text a frame carries; longer values are truncated. */
export const MAX_RESULT_BYTES = 256 * 1024;

/** A file or image handed to a prompt. `uri` is a `data:` URI or an https URL. */
export interface PromptFile {
	readonly uri: string;
	readonly name?: string;
	readonly mime?: string;
}

/** Start or continue a session and prompt it. */
export interface RunInput {
	/** Continue this session; omit to create one. */
	readonly sessionID?: string;
	/** Directory to create the session in; defaults to the plugin's own location. */
	readonly directory?: string;
	readonly title?: string;
	readonly text: string;
	readonly files?: readonly PromptFile[];
	readonly agent?: string;
	/** `provider/model`. */
	readonly model?: string;
	/** Wait for the turn to finish and return the final assistant text. Default true. */
	readonly wait?: boolean;
}

export interface RunResult {
	readonly sessionID: string;
	/** The final assistant text, when the job waited for it. */
	readonly text?: string;
	readonly status: "completed" | "started" | "failed";
	readonly error?: string;
}

/** Call any method on the plugin context by dotted path, e.g. `session.messages`. */
export interface ApiInput {
	readonly method: string;
	readonly input?: unknown;
}

/** The operations a job can carry. */
export type JobOp =
	| { readonly op: "run"; readonly input: RunInput }
	| { readonly op: "api"; readonly input: ApiInput }
	| { readonly op: "describe"; readonly input?: undefined };

/** What `describe` returns. */
export interface Description {
	/** Dotted method paths `api` accepts. */
	readonly methods: readonly string[];
	readonly directory?: string;
	readonly sessions?: ReadonlyArray<{ readonly id: string; readonly title?: string; readonly updated?: number }>;
}

/** Facts the plugin reports about itself in `hello`. */
export interface MachineInfo {
	readonly machineId: string;
	readonly name: string;
	readonly hostname: string;
	readonly platform: string;
	readonly opencodeVersion?: string;
	readonly pluginVersion: string;
	/** The directory this OpenCode instance runs in. One machine may run several. */
	readonly directory?: string;
}

// --- Frames ---------------------------------------------------------------------

export type ClientFrame =
	| { readonly type: "hello"; readonly protocol: number; readonly token: string; readonly machine: MachineInfo }
	| { readonly type: "ping" }
	/** The job was received and is starting. */
	| { readonly type: "accepted"; readonly jobId: string }
	| { readonly type: "progress"; readonly jobId: string; readonly text: string }
	| { readonly type: "result"; readonly jobId: string; readonly ok: true; readonly value: unknown }
	| { readonly type: "result"; readonly jobId: string; readonly ok: false; readonly error: string };

export type ServerFrame =
	| { readonly type: "welcome"; readonly machineId: string; readonly name: string }
	| { readonly type: "pong" }
	| ({ readonly type: "job"; readonly jobId: string } & JobOp)
	| { readonly type: "cancel"; readonly jobId: string };

// --- Pairing over HTTP --------------------------------------------------------------

/** `POST /machines/pair` with a one-time code from the console. */
export interface PairRequest {
	readonly code: string;
	readonly machine: Omit<MachineInfo, "machineId"> & { readonly machineId?: string };
}

/** `POST /machines/device` starts a device flow; `POST /machines/device/token` polls it. */
export interface DeviceStart {
	readonly deviceCode: string;
	/** Shown to the person, e.g. `WDJB-MJHT`. */
	readonly userCode: string;
	/** Open this; it carries the user code. */
	readonly verificationUrl: string;
	readonly interval: number;
	readonly expiresIn: number;
}

/** Both pairing routes end in a credential the plugin stores locally. */
export interface Credential {
	readonly userId: string;
	readonly machineId: string;
	readonly token: string;
	readonly name: string;
}

export type DeviceTokenResponse =
	| { readonly status: "pending" }
	| { readonly status: "expired" }
	| { readonly status: "denied" }
	| ({ readonly status: "approved" } & Credential);