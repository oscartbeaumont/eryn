import { HEARTBEAT_MS } from "./protocol.ts";

/** What the connection should do on a heartbeat tick. */
export type HeartbeatCheck = "ping" | "dead";

/**
 * Tracks when the server last answered. Two intervals without a pong means the
 * socket is dead even if the operating system has not noticed the cable is gone;
 * the caller then closes it and reconnects. The clock is injected for tests.
 */
export class HeartbeatMonitor {
	private lastPongAt: number;
	private readonly intervalMs: number;
	private readonly now: () => number;

	constructor(intervalMs: number = HEARTBEAT_MS, now: () => number = Date.now) {
		this.intervalMs = intervalMs;
		this.now = now;
		this.lastPongAt = now();
	}

	/** The server answered: the connection is alive again. */
	pong(): void {
		this.lastPongAt = this.now();
	}

	/** Called once per interval; "dead" once two pongs have gone unanswered. */
	check(): HeartbeatCheck {
		return this.now() - this.lastPongAt >= this.intervalMs * 2 ? "dead" : "ping";
	}

	/** Milliseconds since the last pong, for logging. */
	elapsed(): number {
		return this.now() - this.lastPongAt;
	}
}
