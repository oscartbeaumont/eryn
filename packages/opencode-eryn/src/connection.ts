import { Backoff } from "./backoff.ts";
import { HeartbeatMonitor } from "./heartbeat.ts";
import type { JobExecutor, JobFrame } from "./execute.ts";
import type { JobOutcomeInput } from "./jobs.ts";
import { limitOutcome, resultFrame } from "./jobs.ts";
import type { ResultCache } from "./jobs.ts";
import { errorMessage } from "./log.ts";
import type { Logger } from "./log.ts";
import { truncateText } from "./methods.ts";
import { connectUrl } from "./origin.ts";
import { CLOSE, HEARTBEAT_MS, MAX_RESULT_BYTES, PROTOCOL_VERSION } from "./protocol.ts";
import type { ClientFrame, Credential, MachineInfo, ServerFrame } from "./protocol.ts";

/**
 * The exact ping text. The Machines object answers it with a hibernation
 * auto-response, which matches the whole string, so this must not change.
 */
export const PING_FRAME = '{"type":"ping"}';

const OPEN = 1;
const CONNECT_TIMEOUT_MS = 30_000;
const UPTIME_RESET_MS = 60_000;
const REPLACED_RETRY_MS = 60_000;

/** The slice of WebSocket the plugin uses; narrow so tests can fake it. */
export interface SocketLike {
	readonly readyState?: number;
	onopen: ((event: unknown) => void) | null;
	onmessage: ((event: { readonly data: unknown }) => void) | null;
	onclose: ((event: { readonly code: number; readonly reason: string }) => void) | null;
	onerror: ((event: unknown) => void) | null;
	send(data: string): void;
	close(code?: number, reason?: string): void;
}

export type SocketFactory = (url: string) => SocketLike;

/** Opens a real WebSocket, translated to the narrow shape the plugin uses. */
export const defaultSocketFactory: SocketFactory = (url) => new BrowserSocket(url);

/** A real WebSocket behind the plugin's narrow socket contract. */
class BrowserSocket implements SocketLike {
	onopen: ((event: unknown) => void) | null = null;
	onmessage: ((event: { readonly data: unknown }) => void) | null = null;
	onclose: ((event: { readonly code: number; readonly reason: string }) => void) | null = null;
	onerror: ((event: unknown) => void) | null = null;

	private readonly socket: WebSocket;

	constructor(url: string) {
		this.socket = new WebSocket(url);
		this.socket.onopen = (event) => this.onopen?.(event);
		this.socket.onmessage = (event) => this.onmessage?.({ data: event.data });
		this.socket.onclose = (event) => this.onclose?.({ code: event.code, reason: event.reason });
		this.socket.onerror = (event) => this.onerror?.(event);
	}

	get readyState(): number {
		return this.socket.readyState;
	}

	send(data: string): void {
		this.socket.send(data);
	}

	close(code?: number, reason?: string): void {
		this.socket.close(code, reason);
	}
}

/** An opaque timer handle, handed back to the matching clear call. */
export type TimerHandle = ReturnType<typeof setTimeout>;

/** Timers are injected so the connection can be driven by a fake clock in tests. */
export interface Timers {
	setTimeout(callback: () => void, delayMs: number): TimerHandle;
	clearTimeout(handle: TimerHandle): void;
	setInterval(callback: () => void, delayMs: number): TimerHandle;
	clearInterval(handle: TimerHandle): void;
}

export const systemTimers: Timers = {
	setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
	clearTimeout: (handle) => clearTimeout(handle),
	setInterval: (callback, delayMs) => setInterval(callback, delayMs),
	clearInterval: (handle) => clearInterval(handle),
};

/** Everything the connection needs, with the outside world injected. */
export interface MachineClientOptions {
	readonly origin: string;
	readonly credential: Credential;
	readonly info: MachineInfo;
	readonly execute: JobExecutor;
	readonly results: ResultCache;
	readonly logger: Logger;
	/** Called when the server says the credential is no longer good. */
	readonly onCredentialRejected?: (code: number) => void | Promise<void>;
	readonly socket?: SocketFactory;
	readonly timers?: Timers;
	readonly now?: () => number;
	readonly random?: () => number;
	readonly heartbeatMs?: number;
	readonly backoffBaseMs?: number;
	readonly backoffCapMs?: number;
	readonly uptimeResetMs?: number;
}

/**
 * One machine's connection to Eryn: hello, heartbeat, job dispatch, dedupe and
 * reconnection. Nothing here throws into the host; every failure is logged and
 * retried, except a rejected credential, which needs the person to pair again.
 */
export class MachineClient {
	/** Resolves the first time Eryn welcomes this connection. */
	readonly firstWelcome: Promise<void>;

	private readonly origin: string;
	private readonly credential: Credential;
	private readonly info: MachineInfo;
	private readonly execute: JobExecutor;
	private readonly results: ResultCache;
	private readonly logger: Logger;
	private readonly onCredentialRejected: ((code: number) => void | Promise<void>) | undefined;
	private readonly factory: SocketFactory;
	private readonly timers: Timers;
	private readonly now: () => number;
	private readonly heartbeatMs: number;
	private readonly uptimeResetMs: number;
	private readonly backoff: Backoff;
	private readonly running = new Map<string, AbortController>();

	private socket: SocketLike | undefined;
	private heartbeat: HeartbeatMonitor | undefined;
	private heartbeatTimer: TimerHandle | undefined;
	private connectTimer: TimerHandle | undefined;
	private reconnectTimer: TimerHandle | undefined;
	private resetTimer: TimerHandle | undefined;
	private stopped = false;
	private welcomeResolve: (() => void) | undefined = undefined;

	constructor(options: MachineClientOptions) {
		this.origin = options.origin;
		this.credential = options.credential;
		this.info = options.info;
		this.execute = options.execute;
		this.results = options.results;
		this.logger = options.logger;
		this.onCredentialRejected = options.onCredentialRejected;
		this.factory = options.socket ?? defaultSocketFactory;
		this.timers = options.timers ?? systemTimers;
		this.now = options.now ?? Date.now;
		this.heartbeatMs = options.heartbeatMs ?? HEARTBEAT_MS;
		this.uptimeResetMs = options.uptimeResetMs ?? UPTIME_RESET_MS;
		this.backoff = new Backoff({ baseMs: options.backoffBaseMs, capMs: options.backoffCapMs, random: options.random });
		this.firstWelcome = new Promise((resolve) => {
			this.welcomeResolve = resolve;
		});
	}

	start(): void {
		if (this.stopped) return;
		this.connect();
	}

	/** Stops reconnecting, closes the socket and cancels in-flight jobs. */
	stop(): void {
		if (this.stopped) return;
		this.stopped = true;
		this.clearTimers();
		const socket = this.socket;
		this.socket = undefined;
		if (socket !== undefined) {
			try {
				socket.close(1000, "stopping");
			} catch {
				// Already closed, which is what we wanted.
			}
		}
		for (const controller of this.running.values()) controller.abort();
		this.running.clear();
	}

	private connect(): void {
		if (this.stopped) return;
		const url = connectUrl(this.origin, this.credential.userId, this.credential.machineId);
		this.logger.info("connecting to " + this.origin);
		let socket: SocketLike;
		try {
			socket = this.factory(url);
		} catch (error) {
			this.logger.error("could not open the socket: " + errorMessage(error));
			this.scheduleReconnect();
			return;
		}
		this.socket = socket;
		this.heartbeat = new HeartbeatMonitor(this.heartbeatMs, this.now);
		socket.onopen = () => {
			if (socket !== this.socket) return;
			this.logger.info("connected; saying hello");
			this.send({
				type: "hello",
				protocol: PROTOCOL_VERSION,
				token: this.credential.token,
				machine: this.info,
			});
			this.startHeartbeat(socket);
		};
		socket.onmessage = (event) => this.receive(socket, event.data);
		socket.onclose = (event) => this.handleClose(socket, event.code, event.reason);
		socket.onerror = () => this.logger.debug("the socket reported an error");
		this.connectTimer = this.timers.setTimeout(() => {
			if (socket !== this.socket || socket.readyState === OPEN) return;
			this.logger.warn("the connection attempt timed out");
			this.discard(socket);
			this.scheduleReconnect();
		}, CONNECT_TIMEOUT_MS);
	}

	private receive(socket: SocketLike, data: unknown): void {
		if (socket !== this.socket || typeof data !== "string") return;
		let frame: ServerFrame;
		try {
			frame = JSON.parse(data) as ServerFrame;
		} catch {
			this.logger.warn("ignoring a frame that is not JSON");
			return;
		}
		switch (frame.type) {
			case "welcome":
				this.welcome(frame.machineId, frame.name);
				return;
			case "pong":
				this.heartbeat?.pong();
				return;
			case "job":
				this.dispatch(frame);
				return;
			case "cancel":
				this.cancel(frame.jobId);
				return;
			default:
				this.logger.debug("ignoring an unknown frame");
		}
	}

	private welcome(machineId: string, name: string): void {
		this.logger.info('welcome: "' + name + '" (' + machineId + ")");
		this.welcomeResolve?.();
		this.welcomeResolve = undefined;
		this.clearResetTimer();
		this.resetTimer = this.timers.setTimeout(() => {
			if (this.stopped || this.socket === undefined) return;
			this.backoff.reset();
			this.logger.debug("the connection is stable; backoff reset");
		}, this.uptimeResetMs);
	}

	private startHeartbeat(socket: SocketLike): void {
		this.stopHeartbeat();
		this.heartbeatTimer = this.timers.setInterval(() => {
			if (socket !== this.socket) return;
			if (this.heartbeat?.check() === "dead") {
				this.logger.warn("the server stopped answering heartbeats; reconnecting");
				this.closeQuietly(socket, 4000, "heartbeat timeout");
				return;
			}
			this.sendRaw(PING_FRAME);
		}, this.heartbeatMs);
	}

	private dispatch(job: JobFrame): void {
		if (this.running.has(job.jobId)) return;
		const stored = this.results.get(job.jobId);
		if (stored !== undefined) {
			this.logger.info("job " + job.jobId + " was already run; sending its stored result");
			this.send(resultFrame(job.jobId, stored));
			return;
		}
		const controller = new AbortController();
		this.running.set(job.jobId, controller);
		this.send({ type: "accepted", jobId: job.jobId });
		this.logger.info("running job " + job.jobId + " (" + job.op + ")");
		void this.runJob(job, controller);
	}

	private async runJob(job: JobFrame, controller: AbortController): Promise<void> {
		let outcome: JobOutcomeInput;
		try {
			outcome = await this.execute(job, controller.signal, (text) => {
				this.send({ type: "progress", jobId: job.jobId, text: truncateText(text, MAX_RESULT_BYTES) });
			});
		} catch (error) {
			outcome = { ok: false, error: controller.signal.aborted ? "cancelled" : errorMessage(error) };
		} finally {
			this.running.delete(job.jobId);
		}
		const stored = limitOutcome(outcome);
		try {
			await this.results.put(job.jobId, stored);
		} catch (error) {
			this.logger.warn("could not remember the result of job " + job.jobId + ": " + errorMessage(error));
		}
		this.send(resultFrame(job.jobId, stored));
		this.logger.info("finished job " + job.jobId + (stored.ok ? "" : " with an error"));
	}

	private cancel(jobId: string): void {
		const controller = this.running.get(jobId);
		if (controller === undefined) return;
		this.logger.info("cancelling job " + jobId);
		controller.abort();
	}

	private send(frame: ClientFrame): void {
		this.sendRaw(JSON.stringify(frame));
	}

	private sendRaw(text: string): void {
		const socket = this.socket;
		if (socket === undefined) return;
		if (socket.readyState !== undefined && socket.readyState !== OPEN) return;
		try {
			socket.send(text);
		} catch (error) {
			this.logger.warn("could not send a frame: " + errorMessage(error));
		}
	}

	private handleClose(socket: SocketLike, code: number, reason: string): void {
		if (socket !== this.socket) return;
		this.socket = undefined;
		this.clearTimers();
		if (this.stopped) return;
		if (code === CLOSE.unauthorized || code === CLOSE.revoked) {
			this.stopped = true;
			this.logger.error(
				code === CLOSE.unauthorized
					? "Eryn rejected this machine's credential; pair again to reconnect"
					: "this machine was revoked in Eryn; pair again to reconnect",
			);
			void Promise.resolve(this.onCredentialRejected?.(code)).catch((error: unknown) => {
				this.logger.warn("could not forget the rejected credential: " + errorMessage(error));
			});
			return;
		}
		const detail = reason.length === 0 ? "" : ": " + reason;
		this.logger.warn("the connection closed (code " + code + detail + ")");
		// Another OpenCode instance owns this directory now. Retrying slowly keeps
		// this one available if that instance goes away, without fighting it.
		this.scheduleReconnect(code === CLOSE.replaced ? REPLACED_RETRY_MS : undefined);
	}

	private scheduleReconnect(delay?: number): void {
		if (this.stopped || this.reconnectTimer !== undefined) return;
		const wait = delay ?? this.backoff.next();
		this.logger.info("reconnecting in " + Math.round(wait / 100) / 10 + "s");
		this.reconnectTimer = this.timers.setTimeout(() => {
			this.reconnectTimer = undefined;
			this.connect();
		}, wait);
	}

	private discard(socket: SocketLike): void {
		if (socket !== this.socket) return;
		this.socket = undefined;
		socket.onopen = null;
		socket.onmessage = null;
		socket.onclose = null;
		socket.onerror = null;
		this.closeQuietly(socket, 1000, "abandoned");
	}

	private closeQuietly(socket: SocketLike, code: number, reason: string): void {
		try {
			socket.close(code, reason);
		} catch {
			// Already closing or closed.
		}
	}

	private stopHeartbeat(): void {
		if (this.heartbeatTimer !== undefined) {
			this.timers.clearInterval(this.heartbeatTimer);
			this.heartbeatTimer = undefined;
		}
	}

	private clearResetTimer(): void {
		if (this.resetTimer !== undefined) {
			this.timers.clearTimeout(this.resetTimer);
			this.resetTimer = undefined;
		}
	}

	private clearTimers(): void {
		this.stopHeartbeat();
		this.clearResetTimer();
		if (this.connectTimer !== undefined) {
			this.timers.clearTimeout(this.connectTimer);
			this.connectTimer = undefined;
		}
		if (this.reconnectTimer !== undefined) {
			this.timers.clearTimeout(this.reconnectTimer);
			this.reconnectTimer = undefined;
		}
	}
}
