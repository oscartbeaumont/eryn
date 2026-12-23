/**
 * Asking someone in a conversation to connect a personal MCP account.
 *
 * A personal tool call with no credential does not fail straight away. Eryn
 * asks the speaker where they are, privately where the surface allows it, and
 * holds the call open. When the sign-in lands, the call goes ahead with the new
 * credential and the turn carries on as if nothing happened. Only the waiting
 * lives here; how the person is asked belongs to the server, which knows the
 * surface.
 */

import { log } from "../config.ts";
import { describeError } from "../errors.ts";
import type { McpLink } from "../core/schema.ts";
import type { ConnectionOutcome, ConnectionRequest, TurnPrincipal } from "../mcp/host-fetch.ts";

const DEFAULT_TIMEOUT_MS = 10 * 60_000;

export interface ConnectBrokerOptions {
	/**
	 * Ask the speaker to connect. Returns false when they cannot be asked, for
	 * example a turn a trigger started.
	 */
	readonly prompt: (principal: TurnPrincipal, link: McpLink) => Promise<boolean>;
	readonly timeoutMs?: number;
}

interface Wait {
	readonly sessionID: string;
	readonly linkId: string;
	readonly subjects: ReadonlySet<string>;
	readonly outcome: Promise<ConnectionOutcome>;
	readonly settle: (outcome: ConnectionOutcome) => void;
}

export class ConnectBroker {
	/** One wait per session and link, so parallel calls share one prompt. */
	private readonly waits = new Map<string, Wait>();

	private readonly options: ConnectBrokerOptions;

	constructor(options: ConnectBrokerOptions) {
		this.options = options;
	}

	/** Ask the speaker to connect and wait until they have, or give up. */
	async request(request: ConnectionRequest): Promise<ConnectionOutcome> {
		if (request.signal?.aborted) return "cancelled";

		const key = request.sessionID + "\u0000" + request.link.id;
		const existing = this.waits.get(key);

		if (existing) return await withSignal(existing.outcome, request.signal);

		const { promise: outcome, resolve: settle } = Promise.withResolvers<ConnectionOutcome>();
		const timer = setTimeout(() => wait.settle("timeout"), this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
		const wait: Wait = {
			sessionID: request.sessionID,
			linkId: request.link.id,
			subjects: new Set(request.subjects),
			outcome,
			settle: (result) => {
				clearTimeout(timer);
				if (this.waits.get(key) === wait) this.waits.delete(key);
				settle(result);
			},
		};

		// Register before prompting: someone who is already signed in to the
		// provider can finish before the prompt call even returns.
		this.waits.set(key, wait);

		const asked = await this.options.prompt(request.principal, request.link).catch((error: unknown) => {
			log("connect", "could not ask for a connection: " + describeError(error));

			return false;
		});

		if (!asked) wait.settle("unavailable");

		return await withSignal(outcome, request.signal);
	}

	/** A credential was stored for one subject: release every call waiting for it. */
	connected(linkId: string, subject: string): void {
		for (const wait of this.waits.values()) {
			if (wait.linkId === linkId && wait.subjects.has(subject)) wait.settle("connected");
		}
	}

	/** Whether any call is waiting for this link, for tests and diagnostics. */
	waiting(linkId: string): boolean {
		return [...this.waits.values()].some((wait) => wait.linkId === linkId);
	}

	/** How many calls are waiting for a speaker to connect an account. */
	get size(): number {
		return this.waits.size;
	}

	/** Stop waiting for a session that is going away. */
	cancelSession(sessionID: string): void {
		for (const wait of this.waits.values()) {
			if (wait.sessionID === sessionID) wait.settle("cancelled");
		}
	}

	/** Stop every wait, for a host that is being replaced. */
	close(): void {
		for (const wait of this.waits.values()) wait.settle("cancelled");
	}
}

/** A wait that also ends when the caller's turn is stopped. */
async function withSignal(outcome: Promise<ConnectionOutcome>, signal: AbortSignal | undefined): Promise<ConnectionOutcome> {
	if (!signal) return await outcome;
	if (signal.aborted) return "cancelled";

	const { promise: aborted, resolve } = Promise.withResolvers<ConnectionOutcome>();
	const stop = (): void => resolve("cancelled");

	signal.addEventListener("abort", stop, { once: true });

	try {
		return await Promise.race([outcome, aborted]);
	} finally {
		signal.removeEventListener("abort", stop);
	}
}