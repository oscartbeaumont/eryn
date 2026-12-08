/**
 * The records and edge inputs the Machines object stores and accepts.
 *
 * Every record is decoded when it comes back out of Durable Object storage, so
 * a value written by an older build (or a half-written chunk) never becomes a
 * live object. The wire frames are decoded too: a machine plugin is outside
 * this deployment, and storage must never hold a value it did not validate.
 */

import { Schema } from "effect";

import type {
	ApiInput,
	ClientFrame,
	JobOp,
	MachineInfo,
	PairRequest,
	RunInput,
} from "../../packages/opencode-eryn/src/protocol.ts";

// --- Machines -----------------------------------------------------------------

/** One machine a person has paired, as stored. Only the token's hash is kept. */
export const MachineRecordSchema = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	hostname: Schema.String,
	platform: Schema.String,
	opencodeVersion: Schema.optional(Schema.String),
	pluginVersion: Schema.String,
	/** Hex SHA-256 of the bearer token; the token itself is shown once. */
	tokenHash: Schema.String,
	createdAt: Schema.Finite,
	lastSeenAt: Schema.Finite,
	revokedAt: Schema.optional(Schema.Finite),
});

export type MachineRecord = typeof MachineRecordSchema.Type;

/** What a machine reports about itself when it pairs, minus the id it may not have yet. */
export const MachineInfoInputSchema = Schema.Struct({
	machineId: Schema.optional(Schema.String),
	name: Schema.String,
	hostname: Schema.String,
	platform: Schema.String,
	opencodeVersion: Schema.optional(Schema.String),
	pluginVersion: Schema.String,
	directory: Schema.optional(Schema.String),
});

export type MachineInfoInput = typeof MachineInfoInputSchema.Type;

/** The full hello payload, with the id the console minted. */
export const MachineInfoSchema: Schema.Codec<MachineInfo> = Schema.Struct({
	machineId: Schema.String,
	name: Schema.String,
	hostname: Schema.String,
	platform: Schema.String,
	opencodeVersion: Schema.optional(Schema.String),
	pluginVersion: Schema.String,
	directory: Schema.optional(Schema.String),
});

/** A machine as the console and the agent tools see it: online is computed. */
export interface MachineView {
	readonly id: string;
	readonly name: string;
	readonly hostname: string;
	readonly platform: string;
	readonly opencodeVersion?: string;
	readonly pluginVersion: string;
	readonly createdAt: number;
	readonly lastSeenAt: number;
	readonly revokedAt?: number;
	readonly online: boolean;
	/** The directories of the live OpenCode instances on this machine. */
	readonly directories: readonly string[];
	/** Jobs waiting for this machine to reconnect or pick them up. */
	readonly queued: number;
}

/** Which Eryn servers may use this person's machines at all. */
export const SettingsSchema = Schema.Struct({
	allowedServers: Schema.Array(Schema.String),
});

export type Settings = typeof SettingsSchema.Type;

/** What one accepted socket remembers; the Hibernation API keeps this across eviction. */
export const SocketStateSchema = Schema.Struct({
	machineId: Schema.String,
	directory: Schema.optional(Schema.String),
	connectedAt: Schema.Finite,
	authenticated: Schema.Boolean,
});

export type SocketState = typeof SocketStateSchema.Type;

// --- Jobs -----------------------------------------------------------------------

export const JobStatusSchema = Schema.Literals(["queued", "sent", "running", "done", "failed", "cancelled"]);

export type JobStatus = typeof JobStatusSchema.Type;

export const JobOriginSchema = Schema.Struct({
	serverId: Schema.String,
	channel: Schema.String,
	sessionID: Schema.optional(Schema.String),
});

export type JobOrigin = typeof JobOriginSchema.Type;

const PromptFileSchema = Schema.Struct({
	uri: Schema.String,
	name: Schema.optional(Schema.String),
	mime: Schema.optional(Schema.String),
});

const RunInputSchema: Schema.Codec<RunInput> = Schema.Struct({
	sessionID: Schema.optional(Schema.String),
	directory: Schema.optional(Schema.String),
	title: Schema.optional(Schema.String),
	text: Schema.String,
	files: Schema.optional(Schema.Array(PromptFileSchema)),
	agent: Schema.optional(Schema.String),
	model: Schema.optional(Schema.String),
	wait: Schema.optional(Schema.Boolean),
});

const ApiInputSchema: Schema.Codec<ApiInput> = Schema.Struct({
	method: Schema.String,
	input: Schema.optional(Schema.Unknown),
});

/** The requested operation, decoded at enqueue and again before delivery. */
export const JobOpSchema: Schema.Codec<JobOp> = Schema.Union([
	Schema.Struct({ op: Schema.Literal("run"), input: RunInputSchema }),
	Schema.Struct({ op: Schema.Literal("api"), input: ApiInputSchema }),
	Schema.Struct({ op: Schema.Literal("describe") }),
]);

/**
 * A job as stored. The input, result, and progress travel as chunked text so a
 * prompt carrying images is not rejected by the 128 KiB value limit; the record
 * only says how many chunks there are.
 */
export const StoredJobSchema = Schema.Struct({
	id: Schema.String,
	machineId: Schema.String,
	op: Schema.Literals(["run", "api", "describe"]),
	status: JobStatusSchema,
	/** The directory a run targets, kept here so delivery can pick a socket. */
	directory: Schema.optional(Schema.String),
	inputParts: Schema.Finite,
	progressParts: Schema.optional(Schema.Finite),
	resultParts: Schema.optional(Schema.Finite),
	error: Schema.optional(Schema.String),
	origin: Schema.optional(JobOriginSchema),
	createdAt: Schema.Finite,
	updatedAt: Schema.Finite,
});

export type StoredJob = typeof StoredJobSchema.Type;

/** A job as callers see it. The input stays on the server: it may be megabytes. */
export interface JobView {
	readonly id: string;
	readonly machineId: string;
	readonly op: JobOp["op"];
	readonly status: JobStatus;
	readonly result?: unknown;
	readonly error?: string;
	readonly progress?: string;
	readonly createdAt: number;
	readonly updatedAt: number;
	readonly origin?: JobOrigin;
}

// --- Pairing --------------------------------------------------------------------

export const PairingCodeSchema = Schema.Struct({
	code: Schema.String,
	userId: Schema.String,
	createdAt: Schema.Finite,
	expiresAt: Schema.Finite,
});

export type PairingCode = typeof PairingCodeSchema.Type;

export const DeviceRecordSchema = Schema.Struct({
	deviceCode: Schema.String,
	userCode: Schema.String,
	machine: MachineInfoInputSchema,
	status: Schema.Literals(["pending", "approved", "denied"]),
	/** The console user who approved it, once they have. */
	userId: Schema.optional(Schema.String),
	createdAt: Schema.Finite,
	expiresAt: Schema.Finite,
});

export type DeviceRecord = typeof DeviceRecordSchema.Type;

// --- Edge input -------------------------------------------------------------------

export const PairRequestSchema: Schema.Codec<PairRequest> = Schema.Struct({
	code: Schema.String,
	machine: MachineInfoInputSchema,
});

export const DeviceStartRequestSchema = Schema.Struct({
	machine: MachineInfoInputSchema,
});

export type DeviceStartRequest = typeof DeviceStartRequestSchema.Type;

export const DeviceTokenRequestSchema = Schema.Struct({
	deviceCode: Schema.String,
});

export type DeviceTokenRequest = typeof DeviceTokenRequestSchema.Type;

// --- Frames -----------------------------------------------------------------------

const ResultFrameSchema = Schema.Union([
	Schema.Struct({
		type: Schema.Literal("result"),
		jobId: Schema.String,
		ok: Schema.Literal(true),
		value: Schema.Unknown,
	}),
	Schema.Struct({
		type: Schema.Literal("result"),
		jobId: Schema.String,
		ok: Schema.Literal(false),
		error: Schema.String,
	}),
]);

/** Every frame a machine may send, decoded before anything touches storage. */
export const ClientFrameSchema: Schema.Codec<ClientFrame> = Schema.Union([
	Schema.Struct({
		type: Schema.Literal("hello"),
		protocol: Schema.Finite,
		token: Schema.String,
		machine: MachineInfoSchema,
	}),
	Schema.Struct({ type: Schema.Literal("ping") }),
	Schema.Struct({ type: Schema.Literal("accepted"), jobId: Schema.String }),
	Schema.Struct({ type: Schema.Literal("progress"), jobId: Schema.String, text: Schema.String }),
	ResultFrameSchema,
]);