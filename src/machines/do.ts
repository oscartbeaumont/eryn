/**
 * One person's machines, and the pairing object every person shares.
 *
 * A machine plugin opens one WebSocket and sends a JSON frame for every event.
 * The socket uses the Hibernation API, so an idle machine costs no duration:
 * state that must survive eviction (the machine, its directory, when it
 * connected) lives in the socket's serialized attachment. Jobs are stored
 * before they are sent and only removed once finished, so a machine that was
 * offline, or a deploy that evicted this object, finds its work again on the
 * next hello.
 *
 * One instance is named after a console user. The instance named "~pairing"
 * holds only pairing codes and device-flow state; it forwards the actual grant
 * to the person's instance so a used code cannot mint anything by itself.
 */

import { Option, Schema } from "effect";

import {
	CLOSE,
	MAX_RESULT_BYTES,
	PROTOCOL_VERSION,
} from "../../packages/opencode-eryn/src/protocol.ts";
import type {
	ClientFrame,
	Credential,
	DeviceStart,
	DeviceTokenResponse,
	JobOp,
	ServerFrame,
} from "../../packages/opencode-eryn/src/protocol.ts";
import { configuredOrigin, log } from "../config.ts";
import { newId } from "../core/ids.ts";
import { recordStore } from "../core/store.ts";
import type { RecordStore } from "../core/store.ts";
import { randomToken, sameSecret } from "../crypto.ts";
import { describeError, botError } from "../errors.ts";
import { RpcObject } from "../platform/object.ts";
import { machinesClient, pairingClient, PAIRING_NAME } from "./binding.ts";
import { deleteKeys, putText, readText, removeText } from "./blob.ts";
import { isFinished, nextStatus, orderSockets, parseCode, pairingCode, sha256Hex } from "./codes.ts";
import type { SocketInfo } from "./codes.ts";
import { notifyMachineJobFinished } from "./notify.ts";
import {
	ClientFrameSchema,
	DeviceRecordSchema,
	SocketStateSchema,
	JobOpSchema,
	MachineRecordSchema,
	PairingCodeSchema,
	SettingsSchema,
	StoredJobSchema,
} from "./schema.ts";
import type {
	DeviceRecord,
	JobOrigin,
	JobView,
	MachineInfoInput,
	MachineRecord,
	MachineView,
	Settings,
	SocketState,
	StoredJob,
} from "./schema.ts";

/** The exact ping the runtime answers without waking this object. */
const PING_FRAME = '{"type":"ping"}';

const PONG_FRAME = '{"type":"pong"}';

const PAIRING_TTL_MS = 60 * 60 * 1000;

const DEVICE_TTL_MS = 10 * 60 * 1000;

const DEVICE_INTERVAL_SECONDS = 5;

/** How long a socket may stay connected before its hello. */
const HELLO_DEADLINE_MS = 10_000;

/** Finished jobs kept per person; queued work is never dropped by this. */
const MAX_FINISHED_JOBS = 200;

const MACHINE = "machine:";

const JOB = "job:";

const JOB_INPUT = "jobin:";

const JOB_PROGRESS = "jobprogress:";

const JOB_RESULT = "jobout:";

const SETTINGS = "machines:settings";

const PAIR = "pair:";

const DEVICE = "device:";

const USER_CODE = "device-code:";

interface LiveSocket extends SocketInfo {
	ws: WebSocket;
	machineId: string;
	authenticated: boolean;
}

interface Waiter {
	resolve(view: JobView): void;
	reject(error: Error): void;
	timer?: ReturnType<typeof setTimeout>;
}

function machineKey(id: string): string {
	return MACHINE + id;
}

function jobKey(id: string): string {
	return JOB + id;
}

function inputPrefix(id: string): string {
	return JOB_INPUT + id;
}

function progressPrefix(id: string): string {
	return JOB_PROGRESS + id;
}

function resultPrefix(id: string): string {
	return JOB_RESULT + id;
}

/** Keep a reported string inside a storage-safe length. */
function clip(value: string, max: number): string {
	return value.length > max ? value.slice(0, max) : value;
}

/**
 * A spreadable object that appears only when the value does.
 *
 * Storage records omit optional fields rather than storing an explicit
 * undefined, so this keeps a plain object literal readable while doing that.
 */
function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
	if (value === undefined) return {};

	return { [key]: value } as Partial<Record<K, V>>;
}

/** The attachment on a socket, or undefined when it is not one we wrote. */
function socketState(ws: WebSocket): SocketState | undefined {
	return Option.getOrUndefined(Schema.decodeUnknownOption(SocketStateSchema)(ws.deserializeAttachment()));
}

/** The stored input decoded back into the operation it was written from. */
function decodeJobOp(op: JobOp["op"], input: unknown): JobOp | undefined {
	if (op === "describe") return { op: "describe" };

	return Option.getOrUndefined(Schema.decodeUnknownOption(JobOpSchema)({ op, input }));
}

function jobFrame(jobId: string, op: JobOp): ServerFrame {
	switch (op.op) {
		case "run":
			return { type: "job", jobId, op: "run", input: op.input };
		case "api":
			return { type: "job", jobId, op: "api", input: op.input };
		case "describe":
			return { type: "job", jobId, op: "describe" };
	}
}

export class Machines extends RpcObject {
	/** The console user this instance belongs to; "~pairing" is the singleton. */
	private readonly userId: string;
	private readonly pairing: boolean;
	private readonly store: RecordStore;
	/** In-memory waiters for waitForJob; a timeout falls back to storage. */
	private readonly waiters = new Map<string, Set<Waiter>>();
	/** Jobs being settled, so a duplicate result cannot report twice. */
	private readonly finishing = new Set<string>();

	constructor(state: DurableObjectState, env: Env) {
		super(state, env);
		this.userId = state.id.name ?? "";
		this.pairing = this.userId === PAIRING_NAME;
		// Only hashes and hashed lookups are stored, so no sealed store is needed.
		this.store = recordStore(state.storage, undefined);
		// Exact-string matching, so the runtime can answer our JSON ping while the
		// object is asleep. The plugin must send exactly this frame.
		this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_FRAME, PONG_FRAME));
	}

	// --- WebSocket entry point ------------------------------------------------

	/** Accept one machine's socket. The Worker forwards /machines/connect here. */
	async fetch(request: Request): Promise<Response> {
		if (this.pairing) return new Response("Not found", { status: 404 });
		const url = new URL(request.url);

		if (url.pathname !== "/machines/connect") return new Response("Not found", { status: 404 });
		if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });

		if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
			return new Response("Expected a WebSocket", { status: 426 });
		}

		const user = url.searchParams.get("user") ?? "";
		const machineId = url.searchParams.get("machine") ?? "";

		if (user !== this.userId || !machineId) return new Response("Unauthorized", { status: 401 });

		this.pruneSockets();
		const pair = new WebSocketPair();
		const client = pair[0];
		const server = pair[1];

		this.ctx.acceptWebSocket(server, [machineId]);
		const attachment: SocketState = { machineId, connectedAt: Date.now(), authenticated: false };

		server.serializeAttachment(attachment);

		return new Response(null, { status: 101, webSocket: client });
	}

	async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
		if (typeof message !== "string") return;

		let parsed: unknown;

		try {
			parsed = JSON.parse(message);
		} catch {
			return;
		}

		const frame = Option.getOrUndefined(Schema.decodeUnknownOption(ClientFrameSchema)(parsed));

		// A frame that does not match the protocol is dropped, not answered: a
		// machine that cannot speak it will fail its own heartbeat.
		if (!frame) return;

		if (frame.type === "hello") {
			await this.hello(ws, frame);

			return;
		}

		const state = socketState(ws);

		if (!state?.authenticated) {
			this.close(ws, CLOSE.unauthorized, "not authenticated");

			return;
		}

		if (frame.type === "ping") {
			this.send(ws, { type: "pong" });

			return;
		}

		const record = await this.storedJob(frame.jobId);

		// A frame for a job this machine does not own is ignored, so one machine
		// cannot complete another's work.
		if (!record || record.machineId !== state.machineId) return;

		switch (frame.type) {
			case "accepted": {
				await this.touchMachine(state.machineId);
				const status = nextStatus(record.status, { kind: "accepted" });

				if (status && status !== record.status) await this.save({ ...record, status, updatedAt: Date.now() });

				return;
			}
			case "progress": {
				await this.recordProgress(record, frame.text);

				return;
			}
			case "result": {
				await this.touchMachine(state.machineId);

				if (frame.ok) await this.handleResult(record, true, frame.value);
				else await this.handleResult(record, false, undefined, frame.error);

				return;
			}
		}
	}

	async webSocketClose(ws: WebSocket, _code: number, _reason: string, _wasClean: boolean): Promise<void> {
		const state = socketState(ws);

		if (!state?.authenticated) return;
		const record = await this.storedMachine(state.machineId);

		if (!record) return;
		await this.saveMachine({ ...record, lastSeenAt: Date.now() });
	}

	async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
		log("machines", "socket error: " + describeError(error));
		this.close(ws, 1011, "socket error");
	}

	private async hello(ws: WebSocket, frame: Extract<ClientFrame, { type: "hello" }>): Promise<void> {
		const state = socketState(ws);

		if (!state || state.authenticated) return;
		const machineId = state.machineId;

		if (frame.protocol !== PROTOCOL_VERSION || frame.machine.machineId !== machineId) {
			log("machines", "rejected a hello for protocol " + frame.protocol);
			this.close(ws, CLOSE.unauthorized, "protocol mismatch");

			return;
		}

		const record = await this.storedMachine(machineId);

		if (!record) {
			this.close(ws, CLOSE.unauthorized, "unknown machine");

			return;
		}

		if (record.revokedAt !== undefined) {
			this.close(ws, CLOSE.revoked, "revoked");

			return;
		}

		if (!sameSecret(record.tokenHash, await sha256Hex(frame.token))) {
			this.close(ws, CLOSE.unauthorized, "bad token");

			return;
		}

		const now = Date.now();
		const opencodeVersion = frame.machine.opencodeVersion?.trim() || record.opencodeVersion;
		const updated: MachineRecord = {
			...record,
			name: clip(frame.machine.name.trim() || record.name, 80),
			hostname: clip(frame.machine.hostname.trim() || record.hostname, 200),
			platform: clip(frame.machine.platform.trim() || record.platform, 80),
			pluginVersion: clip(frame.machine.pluginVersion.trim() || record.pluginVersion, 40),
			...optional("opencodeVersion", opencodeVersion === undefined ? undefined : clip(opencodeVersion, 40)),
			lastSeenAt: now,
		};

		await this.saveMachine(updated);
		ws.serializeAttachment({
			machineId,
			connectedAt: now,
			authenticated: true,
			...optional("directory", frame.machine.directory),
		});

		if (!this.send(ws, { type: "welcome", machineId, name: updated.name })) {
			this.close(ws, 1011, "could not welcome");

			return;
		}

		// The machine may have been offline while people asked it for things.
		await this.deliverQueued(machineId);
	}

	private sockets(): LiveSocket[] {
		const found: LiveSocket[] = [];

		for (const ws of this.ctx.getWebSockets()) {
			const state = socketState(ws);

			if (!state) continue;
			const socket: LiveSocket = {
				ws,
				machineId: state.machineId,
				connectedAt: state.connectedAt,
				authenticated: state.authenticated,
			};

			if (state.directory !== undefined) socket.directory = state.directory;
			found.push(socket);
		}

		return found;
	}

	/** Close sockets that never sent a hello, so an idle one cannot linger. */
	private pruneSockets(): void {
		const deadline = Date.now() - HELLO_DEADLINE_MS;

		for (const socket of this.sockets()) {
			if (socket.authenticated || socket.connectedAt > deadline) continue;
			this.close(socket.ws, CLOSE.timeout, "no hello");
		}
	}

	private send(ws: WebSocket, frame: ServerFrame): boolean {
		if (ws.readyState !== 1) return false;

		try {
			ws.send(JSON.stringify(frame));

			return true;
		} catch {
			return false;
		}
	}

	private close(ws: WebSocket, code: number, reason: string): void {
		try {
			ws.close(code, reason);
		} catch {
			// An already-closed socket is the state we wanted.
		}
	}

	// --- Pairing --------------------------------------------------------------

	/**
	 * Mint a one-time code for the signed-in person. Called by the console on
	 * their own instance; the code itself lives in the shared pairing object.
	 */
	async createPairingCode(userId: string): Promise<{ code: string; expiresAt: number }> {
		this.assertUser();

		if (userId.trim() !== this.userId) throw botError("Pairing codes are created for the signed-in person only.");
		const pairing = pairingClient(this.env, this.origin);

		if (!pairing) throw botError("Machines are not configured on this deployment.");
		const expiresAt = Date.now() + PAIRING_TTL_MS;

		for (let attempt = 0; attempt < 5; attempt++) {
			const code = pairingCode();

			if (await pairing.registerPairing(code, this.userId, expiresAt)) return { code, expiresAt };
		}

		throw botError("Could not allocate a pairing code. Try again.");
	}

	/** Store a pairing code in the shared object. Called by the person's instance. */
	async registerPairing(code: string, userId: string, expiresAt: number): Promise<boolean> {
		this.assertPairing();
		const normalized = parseCode(code);

		if (!normalized || !userId.trim() || expiresAt <= Date.now()) return false;
		await this.sweepPairing();
		const key = PAIR + normalized;
		const existing = await this.store.plain(key, PairingCodeSchema);

		if (existing && existing.expiresAt > Date.now()) return false;
		await this.store.putPlain(key, PairingCodeSchema, {
			code: normalized,
			userId,
			createdAt: Date.now(),
			expiresAt,
		});

		return true;
	}

	/** Redeem a pairing code for a credential. Runs on the shared object. */
	async pair(code: string, machine: MachineInfoInput): Promise<Credential> {
		this.assertPairing();
		const normalized = parseCode(code);

		if (!normalized) throw botError("That pairing code is not valid.");
		const key = PAIR + normalized;
		const record = await this.store.plain(key, PairingCodeSchema);

		if (!record || record.expiresAt <= Date.now()) {
			await this.store.remove(key);
			throw botError("That pairing code has expired. Create a new one in the console.");
		}

		// Single use, burned before minting: a replayed code must not create a
		// second credential even if the forward below fails.
		await this.store.remove(key);
		const user = machinesClient(this.env, record.userId, this.origin);

		if (!user) throw botError("Machines are not configured on this deployment.");

		return await user.mintMachine(machine);
	}

	/**
	 * Create or refresh a machine and return its one credential.
	 *
	 * Re-pairing rotates the token, so an old credential stops working. A revoked
	 * machine is granted again here because a fresh pairing code or device
	 * approval is the owner deliberately letting it back in.
	 */
	async mintMachine(machine: MachineInfoInput): Promise<Credential> {
		this.assertUser();
		const now = Date.now();
		const requested = machine.machineId?.trim() ?? "";
		const id = /^[A-Za-z0-9_-]{1,128}$/.test(requested) ? requested : newId("mch");
		const existing = await this.storedMachine(id);
		const token = randomToken(32);
		const record: MachineRecord = {
			id,
			name: clip(machine.name.trim() || machine.hostname.trim() || "Machine", 80),
			hostname: clip(machine.hostname.trim(), 200),
			platform: clip(machine.platform.trim(), 80),
			...optional(
				"opencodeVersion",
				machine.opencodeVersion?.trim() ? clip(machine.opencodeVersion.trim(), 40) : undefined,
			),
			pluginVersion: clip(machine.pluginVersion.trim(), 40),
			tokenHash: await sha256Hex(token),
			createdAt: existing?.createdAt ?? now,
			lastSeenAt: existing?.lastSeenAt ?? now,
		};

		await this.saveMachine(record);

		return { userId: this.userId, machineId: id, token, name: record.name };
	}

	/** Start a device flow. The person opens the URL and approves the code. */
	async deviceStart(machine: MachineInfoInput): Promise<DeviceStart> {
		this.assertPairing();
		const origin = (await this.knownOrigin()) ?? configuredOrigin(this.env) ?? "";

		if (!origin) {
			throw botError("This deployment does not know its public address, so it cannot show a device link.");
		}

		await this.sweepDevices();
		const now = Date.now();
		const expiresAt = now + DEVICE_TTL_MS;

		for (let attempt = 0; attempt < 5; attempt++) {
			const userCode = pairingCode();

			if (await this.deviceForCode(userCode)) continue;
			const deviceCode = randomToken(32);
			const record: DeviceRecord = {
				deviceCode,
				userCode,
				machine,
				status: "pending",
				createdAt: now,
				expiresAt,
			};

			await this.store.putPlain(DEVICE + deviceCode, DeviceRecordSchema, record);
			await this.store.putPlain(USER_CODE + userCode, Schema.String, deviceCode);

			return {
				deviceCode,
				userCode,
				verificationUrl:
					origin + "/console/account/machines?code=" + encodeURIComponent(userCode),
				interval: DEVICE_INTERVAL_SECONDS,
				expiresIn: Math.round(DEVICE_TTL_MS / 1000),
			};
		}

		throw botError("Could not allocate a device code. Try again.");
	}

	/** Poll a device flow. The credential is returned exactly once. */
	async deviceToken(deviceCode: string): Promise<DeviceTokenResponse> {
		this.assertPairing();
		const record = await this.store.plain(DEVICE + deviceCode.trim(), DeviceRecordSchema);

		if (!record) return { status: "expired" };

		if (record.expiresAt <= Date.now()) {
			await this.forgetDevice(record);

			return { status: "expired" };
		}

		if (record.status === "pending") return { status: "pending" };

		if (record.status === "denied") {
			await this.forgetDevice(record);

			return { status: "denied" };
		}

		if (!record.userId) return { status: "expired" };
		const user = machinesClient(this.env, record.userId, this.origin);

		if (!user) throw botError("Machines are not configured on this deployment.");
		const credential = await user.mintMachine(record.machine);

		await this.forgetDevice(record);

		return { status: "approved", ...credential };
	}

	/** Approve a device code from the console, binding it to that person. */
	async deviceApprove(userCode: string, userId: string): Promise<void> {
		this.assertPairing();
		const record = await this.deviceForCode(userCode);

		if (!record) throw botError("That device code is not valid or has expired.");

		if (record.status === "approved") {
			if (record.userId === userId) return;
			throw botError("Another account already approved that code.");
		}

		if (record.status === "denied") throw botError("That device code was denied. Start again on the machine.");
		const approver = userId.trim();

		if (!approver) throw botError("Sign in before approving a machine.");
		await this.store.putPlain(DEVICE + record.deviceCode, DeviceRecordSchema, {
			...record,
			status: "approved",
			userId: approver,
		});
	}

	/** Refuse a device code. The plugin stops polling with `denied`. */
	async deviceDeny(userCode: string): Promise<void> {
		this.assertPairing();
		const record = await this.deviceForCode(userCode);

		if (!record) throw botError("That device code is not valid or has expired.");
		await this.store.putPlain(DEVICE + record.deviceCode, DeviceRecordSchema, {
			deviceCode: record.deviceCode,
			userCode: record.userCode,
			machine: record.machine,
			status: "denied",
			createdAt: record.createdAt,
			expiresAt: record.expiresAt,
		});
	}

	private async deviceForCode(userCode: string): Promise<DeviceRecord | undefined> {
		const normalized = parseCode(userCode);

		if (!normalized) return undefined;
		const deviceCode = await this.store.plain(USER_CODE + normalized, Schema.String);

		if (!deviceCode) return undefined;
		const record = await this.store.plain(DEVICE + deviceCode, DeviceRecordSchema);

		if (!record) {
			await this.store.remove(USER_CODE + normalized);

			return undefined;
		}

		if (record.expiresAt <= Date.now()) {
			await this.forgetDevice(record);

			return undefined;
		}

		return record;
	}

	private async forgetDevice(record: DeviceRecord): Promise<void> {
		await deleteKeys(this.ctx.storage, [DEVICE + record.deviceCode, USER_CODE + record.userCode]);
	}

	/** Expired codes are never useful; drop them whenever a new one is made. */
	private async sweepPairing(): Promise<void> {
		const now = Date.now();
		const expired = (await this.store.listPlain(PAIR, PairingCodeSchema)).filter(
			(record) => record.expiresAt <= now,
		);

		await deleteKeys(
			this.ctx.storage,
			expired.map((record) => PAIR + record.code),
		);
	}

	/** A device flow that was never polled would otherwise live forever. */
	private async sweepDevices(): Promise<void> {
		const now = Date.now();
		const swept = (await this.ctx.storage.get<number>("devices:swept")) ?? 0;

		// Device start is unauthenticated, so a full scan on every call would be
		// quadratic under a spammer. Once per TTL is enough to bound the rubbish.
		if (now - swept < DEVICE_TTL_MS) return;
		await this.ctx.storage.put("devices:swept", now);
		const records = await this.store.listPlain(DEVICE, DeviceRecordSchema);
		const expired = records.filter((record) => record.expiresAt <= now);

		for (const record of expired) await this.forgetDevice(record);
	}

	// --- Machines -------------------------------------------------------------

	/** Every paired machine, oldest first, with online state and live directories. */
	async machines(): Promise<MachineView[]> {
		this.assertUser();
		this.pruneSockets();
		const records = (await this.store.listPlain(MACHINE, MachineRecordSchema)).sort(
			(left, right) => left.createdAt - right.createdAt,
		);
		const jobs = await this.store.listPlain(JOB, StoredJobSchema);
		const sockets = this.sockets();

		return records.map((record) => this.machineView(record, sockets, jobs));
	}

	async rename(machineId: string, name: string): Promise<MachineView> {
		this.assertUser();
		const record = await this.storedMachine(machineId);

		if (!record) throw botError("That machine does not exist.");
		const trimmed = name.trim().slice(0, 80);

		if (!trimmed) throw botError("Give the machine a name.");
		const updated = { ...record, name: trimmed };

		await this.saveMachine(updated);
		const jobs = await this.store.listPlain(JOB, StoredJobSchema);

		return this.machineView(updated, this.sockets(), jobs);
	}

	/** Revoke a machine: cut its sockets, stop its queued work, keep the record. */
	async revoke(machineId: string): Promise<void> {
		this.assertUser();
		const record = await this.storedMachine(machineId);

		if (!record) throw botError("That machine does not exist.");
		const now = Date.now();

		await this.saveMachine({ ...record, revokedAt: now, lastSeenAt: now });

		for (const job of await this.jobsFor(machineId)) {
			if (!isFinished(job.status)) await this.cancelJob(job);
		}

		for (const socket of this.sockets()) {
			if (socket.machineId === machineId) this.close(socket.ws, CLOSE.revoked, "revoked");
		}
	}

	async settings(): Promise<Settings> {
		this.assertUser();

		return (await this.store.plain(SETTINGS, SettingsSchema)) ?? { allowedServers: [] };
	}

	async setSettings(settings: Settings): Promise<Settings> {
		this.assertUser();
		const servers = Array.from(
			new Set(
				settings.allowedServers
					.map((server) => server.trim())
					.filter((server) => server !== "")
					.slice(0, 200),
			),
		);
		const next: Settings = { allowedServers: servers };

		await this.store.putPlain(SETTINGS, SettingsSchema, next);

		return next;
	}

	private machineView(
		record: MachineRecord,
		sockets: readonly LiveSocket[],
		jobs: readonly StoredJob[],
	): MachineView {
		const live = sockets.filter((socket) => socket.authenticated && socket.machineId === record.id);
		const directories = Array.from(
			new Set(live.flatMap((socket) => (socket.directory ? [socket.directory] : []))),
		);
		const queued = jobs.filter(
			(job) => job.machineId === record.id && (job.status === "queued" || job.status === "sent"),
		).length;

		return {
			id: record.id,
			name: record.name,
			hostname: record.hostname,
			platform: record.platform,
			...optional("opencodeVersion", record.opencodeVersion),
			pluginVersion: record.pluginVersion,
			createdAt: record.createdAt,
			lastSeenAt: record.lastSeenAt,
			...optional("revokedAt", record.revokedAt),
			online: live.length > 0,
			directories,
			queued,
		};
	}

	// --- Jobs -----------------------------------------------------------------

	/** Queue a job and send it now when the machine is connected. */
	async enqueue(machineId: string, op: JobOp, origin?: JobOrigin): Promise<JobView> {
		this.assertUser();
		const machine = await this.storedMachine(machineId);

		if (!machine) throw botError("That machine is not connected to this account.");

		if (machine.revokedAt !== undefined) {
			throw botError("That machine was revoked in the console. Pair it again first.");
		}
		const clean = Option.getOrUndefined(Schema.decodeOption(JobOpSchema)(op));

		if (!clean) throw botError("That job is not valid.");
		const id = newId("job");
		const now = Date.now();
		const text = clean.op === "describe" ? "" : (JSON.stringify(clean.input) ?? "");
		const inputParts = text ? await putText(this.ctx.storage, inputPrefix(id), text) : 0;
		const record: StoredJob = {
			id,
			machineId,
			op: clean.op,
			status: "queued",
			...optional("directory", clean.op === "run" ? clean.input.directory : undefined),
			inputParts,
			...optional(
				"origin",
				origin === undefined
					? undefined
					: {
							serverId: origin.serverId,
							channel: origin.channel,
							...optional("sessionID", origin.sessionID),
						},
			),
			createdAt: now,
			updatedAt: now,
		};

		await this.save(record);
		await this.deliver(record);

		const stored = await this.storedJob(id);

		return await this.view(stored ?? record, false);
	}

	async job(jobId: string): Promise<JobView | undefined> {
		this.assertUser();
		const record = await this.storedJob(jobId);

		return record ? await this.view(record, true) : undefined;
	}

	/** Every job, newest first, optionally for one machine. Lists omit progress text. */
	async jobs(machineId?: string): Promise<JobView[]> {
		this.assertUser();
		const records = (await this.store.listPlain(JOB, StoredJobSchema))
			.filter((record) => machineId === undefined || record.machineId === machineId)
			.sort((left, right) => right.createdAt - left.createdAt);

		return await Promise.all(records.map((record) => this.view(record, false)));
	}

	/**
	 * Wait for a job to finish, or return its stored state at the deadline.
	 *
	 * Waiters are in memory: a hibernating object loses them, but the stored job
	 * is still correct, so the caller sees the state instead of an error.
	 */
	async waitForJob(jobId: string, timeoutMs: number): Promise<JobView> {
		this.assertUser();
		const record = await this.storedJob(jobId);

		if (!record) throw botError("That job does not exist.");

		if (isFinished(record.status)) return await this.view(record, true);
		const timeout = Math.max(1_000, Math.min(timeoutMs, 10 * 60_000));

		return await new Promise<JobView>((resolve, reject) => {
			const waiters = this.waiters.get(jobId) ?? new Set<Waiter>();

			this.waiters.set(jobId, waiters);
			const waiter: Waiter = {
				resolve: (view) => {
					clearTimeout(waiter.timer);
					waiters.delete(waiter);
					resolve(view);
				},
				reject: (error) => {
					clearTimeout(waiter.timer);
					waiters.delete(waiter);
					reject(error);
				},
			};

			waiter.timer = setTimeout(() => {
				void this.expireWaiter(jobId, waiter).catch(() => waiter.reject(botError("That job could not be read.")));
			}, timeout);
			waiters.add(waiter);
		});
	}

	async cancel(jobId: string): Promise<JobView> {
		this.assertUser();
		const record = await this.storedJob(jobId);

		if (!record) throw botError("That job does not exist.");

		if (isFinished(record.status)) return await this.view(record, true);

		return await this.cancelJob(record);
	}

	/**
	 * The deadline passed: answer with the job as it is stored.
	 *
	 * A turn on a slow machine is not a failure. The caller asked for a job
	 * status, so it gets one, still running, instead of an error it would have to
	 * guess about.
	 */
	private async expireWaiter(jobId: string, waiter: Waiter): Promise<void> {
		const record = await this.storedJob(jobId).catch(() => undefined);

		if (!record) {
			waiter.reject(botError("That job no longer exists."));

			return;
		}

		waiter.resolve(await this.view(record, true));
	}

	private async recordProgress(record: StoredJob, text: string): Promise<void> {
		if (isFinished(record.status)) return;
		await removeText(this.ctx.storage, progressPrefix(record.id), record.progressParts ?? 0);
		const parts = await putText(this.ctx.storage, progressPrefix(record.id), clip(text, MAX_RESULT_BYTES));

		await this.save({ ...record, progressParts: parts, updatedAt: Date.now() });
	}

	private async handleResult(
		record: StoredJob,
		ok: boolean,
		value: unknown,
		error?: string,
	): Promise<void> {
		if (isFinished(record.status)) return;
		const status = nextStatus(record.status, { kind: "result", ok });

		if (status !== "failed") {
			let text: string | undefined;

			try {
				text = JSON.stringify(value);
			} catch {
				text = undefined;
			}

			if (text !== undefined && text.length > MAX_RESULT_BYTES * 2) {
				await this.settle(record, "failed", { error: "The result was too large to store." });

				return;
			}

			if (text === undefined) {
				await this.settle(record, "done", {});

				return;
			}

			const parts = await putText(this.ctx.storage, resultPrefix(record.id), text);

			await this.settle(record, "done", { resultParts: parts });

			return;
		}

		await this.settle(record, "failed", { error: clip(error ?? "The machine reported a failure.", 4_000) });
	}

	/** Store a finished state, free its input, wake waiters, and report it home. */
	private async settle(
		record: StoredJob,
		status: "done" | "failed" | "cancelled",
		patch: { readonly resultParts?: number; readonly error?: string },
	): Promise<JobView> {
		const latest = await this.storedJob(record.id);

		if (latest && isFinished(latest.status)) return await this.view(latest, true);

		if (this.finishing.has(record.id)) {
			const current = await this.storedJob(record.id);

			return await this.view(current ?? record, true);
		}

		this.finishing.add(record.id);

		try {
			return await this.finish(latest ?? record, status, patch);
		} finally {
			this.finishing.delete(record.id);
		}
	}

	private async finish(
		record: StoredJob,
		status: "done" | "failed" | "cancelled",
		patch: { readonly resultParts?: number; readonly error?: string },
	): Promise<JobView> {
		const next: StoredJob = {
			...record,
			status,
			inputParts: 0,
			updatedAt: Date.now(),
			...optional("resultParts", patch.resultParts),
			...optional("error", patch.error),
		};

		await removeText(this.ctx.storage, inputPrefix(record.id), record.inputParts);
		await this.save(next);
		const view = await this.view(next, true);
		const waiters = this.waiters.get(next.id);

		if (waiters) {
			this.waiters.delete(next.id);
			for (const waiter of waiters) waiter.resolve(view);
		}

		if (next.origin && status !== "cancelled") {
			this.ctx.waitUntil(this.report(next).catch(() => undefined));
		}

		await this.trim();

		return view;
	}

	private async cancelJob(record: StoredJob): Promise<JobView> {
		for (const socket of this.sockets()) {
			if (socket.machineId === record.machineId) this.send(socket.ws, { type: "cancel", jobId: record.id });
		}

		return await this.settle(record, "cancelled", {});
	}

	/** Send one job to a live socket, if there is one that can take it. */
	private async deliver(record: StoredJob): Promise<void> {
		if (record.status !== "queued" && record.status !== "sent") return;
		const sockets = this.sockets().filter(
			(socket) => socket.authenticated && socket.machineId === record.machineId,
		);

		if (sockets.length === 0) return;

		const op = await this.storedOp(record);

		if (!op) {
			await this.settle(record, "failed", { error: "The stored job could not be read." });

			return;
		}

		let current = record;

		if (current.status === "queued") {
			current = { ...current, status: "sent", updatedAt: Date.now() };
			await this.save(current);
		}

		for (const socket of orderSockets(sockets, current.directory)) {
			if (this.send(socket.ws, jobFrame(current.id, op))) return;
		}
	}

	private async storedOp(record: StoredJob): Promise<JobOp | undefined> {
		if (record.op === "describe") return { op: "describe" };
		const text = await readText(this.ctx.storage, inputPrefix(record.id), record.inputParts);

		if (text === undefined) return undefined;

		let input: unknown;

		try {
			input = JSON.parse(text);
		} catch {
			return undefined;
		}

		return decodeJobOp(record.op, input);
	}

	private async deliverQueued(machineId: string): Promise<void> {
		const records = (await this.store.listPlain(JOB, StoredJobSchema))
			.filter(
				(record) =>
					record.machineId === machineId && (record.status === "queued" || record.status === "sent"),
			)
			.sort((left, right) => left.createdAt - right.createdAt);

		for (const record of records) await this.deliver(record);
	}

	private async report(record: StoredJob): Promise<void> {
		const origin = record.origin;

		if (!origin) return;
		const machine = await this.storedMachine(record.machineId);
		const view = await this.view(record, true);

		await notifyMachineJobFinished(this.env, {
			serverId: origin.serverId,
			channel: origin.channel,
			...optional("sessionID", origin.sessionID),
			job: view,
			machineName: machine?.name ?? record.machineId,
		});
	}

	/** Drop the oldest finished jobs once there are more than the cap. */
	private async trim(): Promise<void> {
		const records = await this.store.listPlain(JOB, StoredJobSchema);
		const finished = records
			.filter((record) => isFinished(record.status))
			.sort((left, right) => left.updatedAt - right.updatedAt);
		const excess = finished.length - MAX_FINISHED_JOBS;

		if (excess <= 0) return;

		for (const record of finished.slice(0, excess)) await this.removeJob(record);
	}

	private async removeJob(record: StoredJob): Promise<void> {
		await deleteKeys(this.ctx.storage, [jobKey(record.id)]);
		await removeText(this.ctx.storage, inputPrefix(record.id), record.inputParts);
		await removeText(this.ctx.storage, progressPrefix(record.id), record.progressParts ?? 0);
		await removeText(this.ctx.storage, resultPrefix(record.id), record.resultParts ?? 0);
	}

	private async view(record: StoredJob, withProgress: boolean): Promise<JobView> {
		let result: unknown;
		const text =
			record.resultParts === undefined
				? undefined
				: await readText(this.ctx.storage, resultPrefix(record.id), record.resultParts);

		if (text !== undefined) {
			try {
				result = JSON.parse(text);
			} catch {
				result = undefined;
			}
		}

		const progress =
			withProgress && record.progressParts !== undefined
				? await readText(this.ctx.storage, progressPrefix(record.id), record.progressParts)
				: undefined;

		return {
			id: record.id,
			machineId: record.machineId,
			op: record.op,
			status: record.status,
			createdAt: record.createdAt,
			updatedAt: record.updatedAt,
			...optional("result", result),
			...optional("error", record.error),
			...optional("progress", progress),
			...optional("origin", record.origin),
		};
	}

	// --- Storage helpers ------------------------------------------------------

	private async storedMachine(machineId: string): Promise<MachineRecord | undefined> {
		return await this.store.plain(machineKey(machineId), MachineRecordSchema);
	}

	private async storedJob(jobId: string): Promise<StoredJob | undefined> {
		return await this.store.plain(jobKey(jobId), StoredJobSchema);
	}

	private async saveMachine(record: MachineRecord): Promise<void> {
		await this.store.putPlain(machineKey(record.id), MachineRecordSchema, record);
	}

	/** A machine is alive while it reports, not only when it opens a socket. */
	private async touchMachine(machineId: string): Promise<void> {
		const record = await this.storedMachine(machineId);

		if (record) await this.saveMachine({ ...record, lastSeenAt: Date.now() });
	}

	private async save(record: StoredJob): Promise<void> {
		await this.store.putPlain(jobKey(record.id), StoredJobSchema, record);
	}

	private async jobsFor(machineId: string): Promise<StoredJob[]> {
		return (await this.store.listPlain(JOB, StoredJobSchema)).filter(
			(record) => record.machineId === machineId,
		);
	}

	private assertUser(): void {
		if (this.pairing) throw botError("That is only available on a person's machines.");
	}

	private assertPairing(): void {
		if (!this.pairing) throw botError("Pairing happens in the shared pairing object.");
	}
}