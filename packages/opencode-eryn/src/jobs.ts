import { readJsonFile, writeJsonFile } from "./json-file.ts";
import { errorMessage } from "./log.ts";
import type { Logger } from "./log.ts";
import { jsonSafe, truncateText } from "./methods.ts";
import { isRecord } from "./object.ts";
import { MAX_RESULT_BYTES } from "./protocol.ts";
import type { ClientFrame } from "./protocol.ts";

/** What a job produced, kept so a redelivered job never runs twice. */
export interface JobOutcome {
	readonly ok: boolean;
	readonly value?: unknown;
	readonly error?: string;
	readonly at: number;
}

/** What an executor reports before the client stores and frames it. */
export interface JobOutcomeInput {
	readonly ok: boolean;
	readonly value?: unknown;
	readonly error?: string;
}

/**
 * Fits an outcome inside the protocol's frame limit. The property keep what
 * matters most: a partial preview and an honest note that it was cut.
 */
export function limitOutcome(input: JobOutcomeInput, maxBytes: number = MAX_RESULT_BYTES): JobOutcome {
	const at = Date.now();
	if (!input.ok) return { ok: false, error: truncateText(input.error ?? "the job failed", maxBytes), at };
	return { ok: true, value: jsonSafe(input.value, Math.max(1024, maxBytes - 1024)), at };
}

/** The frame that carries a stored outcome back to Eryn. */
export function resultFrame(jobId: string, outcome: JobOutcome): ClientFrame {
	return outcome.ok
		? { type: "result", jobId, ok: true, value: outcome.value }
		: { type: "result", jobId, ok: false, error: outcome.error ?? "the job failed" };
}

/**
 * A bounded, persisted map of job id to outcome. Delivery is at least once, so
 * this is the dedupe: a job seen before answers with its old result instead of
 * prompting the agent again. Oldest entries fall off first.
 */
export class ResultCache {
	private readonly outcomes = new Map<string, JobOutcome>();
	private readonly path: string;
	private readonly limit: number;
	private readonly logger: Logger | undefined;
	private queue: Promise<void> = Promise.resolve();

	constructor(path: string, limit = 500, logger?: Logger) {
		this.path = path;
		this.limit = Math.max(1, limit);
		this.logger = logger;
	}

	async load(): Promise<void> {
		const stored = await readJsonFile(this.path);
		if (!isRecord(stored)) return;
		for (const [jobId, value] of Object.entries(stored)) {
			const outcome = parseOutcome(value);
			if (outcome === undefined) continue;
			this.outcomes.delete(jobId);
			this.outcomes.set(jobId, outcome);
		}
		this.trim();
	}

	get(jobId: string): JobOutcome | undefined {
		return this.outcomes.get(jobId);
	}

	/** Stores an outcome and writes the whole map; writes are serialised. */
	async put(jobId: string, outcome: JobOutcome): Promise<void> {
		this.outcomes.delete(jobId);
		this.outcomes.set(jobId, outcome);
		this.trim();
		const snapshot = Object.fromEntries(this.outcomes);
		this.queue = this.queue.then(() => writeJsonFile(this.path, snapshot)).catch((error: unknown) => {
			this.logger?.warn("could not save job results: " + errorMessage(error));
		});
		await this.queue;
	}

	size(): number {
		return this.outcomes.size;
	}

	private trim(): void {
		while (this.outcomes.size > this.limit) {
			const oldest = this.outcomes.keys().next();
			if (oldest.done === true) return;
			this.outcomes.delete(oldest.value);
		}
	}
}

/** The writable fields of a stored outcome, assembled before it is frozen as a JobOutcome. */
interface StoredOutcome {
	ok: boolean;
	at: number;
	value?: unknown;
	error?: string;
}

function parseOutcome(value: unknown): JobOutcome | undefined {
	if (!isRecord(value)) return undefined;
	if (typeof value.ok !== "boolean" || typeof value.at !== "number") return undefined;
	const outcome: StoredOutcome = { ok: value.ok, at: value.at };
	if ("value" in value) outcome.value = value.value;
	if (typeof value.error === "string") outcome.error = value.error;
	return outcome;
}
