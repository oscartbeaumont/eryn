import type { Plugin } from "@opencode/plugin";
import { describeError } from "./log.ts";
import { isRecord } from "./object.ts";
import { truncateText } from "./methods.ts";
import { progressReporter } from "./progress.ts";
import { MAX_RESULT_BYTES } from "./protocol.ts";
import type { RunInput, RunResult } from "./protocol.ts";
import { sleep as defaultSleep } from "./sleep.ts";

type Context = Plugin.Context;
type Messages = Awaited<ReturnType<Context["session"]["context"]>>;
type Message = Messages[number];

/** The defaults the Machines object relies on when a job does not override them. */
const POLL_MS = 2_000;
const TURN_TIMEOUT_MS = 30 * 60_000;
const PROGRESS_MS = 10_000;

/** Where one run gets its clock and its cancellation from. */
export interface RunDeps {
	readonly signal?: AbortSignal;
	readonly progress?: (text: string) => void;
	readonly now?: () => number;
	readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/**
 * Creates or continues a session and prompts it. With wait, it returns only
 * once the turn is over, so the console gets the agent's actual answer instead
 * of an acknowledgement. Cancelling the signal interrupts the session.
 */
export async function runMachineJob(context: Context, input: RunInput, deps: RunDeps = {}): Promise<RunResult> {
	deps.signal?.throwIfAborted();
	const now = deps.now ?? Date.now;
	const directory = input.directory ?? context.location.directory;
	const model = parseModel(input.model);
	let sessionID = input.sessionID;

	if (sessionID === undefined) {
		const session = await context.session.create({
			title: input.title,
			location: { directory },
			agent: input.agent,
			model,
		});
		sessionID = session.id;
	} else {
		if (input.agent !== undefined) await context.session.switchAgent({ sessionID, agent: input.agent });
		if (model !== undefined) await context.session.switchModel({ sessionID, model });
	}

	const before = await countAssistants(context, sessionID);
	deps.signal?.throwIfAborted();
	const onAbort = () => {
		void context.session.interrupt({ sessionID }).catch(() => undefined);
	};
	deps.signal?.addEventListener("abort", onAbort, { once: true });
	try {
		await context.session.prompt({
			sessionID,
			text: input.text,
			files: input.files?.map((file) => ({ uri: file.uri, name: file.name })),
		});
		if (input.wait === false) return { sessionID, status: "started" };

		const report = progressReporter(deps.progress, PROGRESS_MS, now);
		report("waiting for the agent", true);
		await waitForTurn(context, sessionID, before, deps, report, now);

		const messages = await context.session.context({ sessionID });
		const assistant = lastAssistant(messages);
		if (assistant?.error !== undefined) {
			return { sessionID, status: "failed", error: describeError(assistant.error) };
		}
		const text = assistant?.text === undefined ? undefined : truncateText(assistant.text, MAX_RESULT_BYTES);
		return { sessionID, status: "completed", text };
	} finally {
		deps.signal?.removeEventListener("abort", onAbort);
	}
}

/**
 * Waits for the current turn, preferring the event stream and polling as the
 * safety net. Polling is what makes a missed or unsupported event harmless.
 */
async function waitForTurn(
	context: Context,
	sessionID: string,
	before: number,
	deps: RunDeps,
	report: (text: string) => void,
	now: () => number,
): Promise<void> {
	const wait = deps.sleep ?? defaultSleep;
	const startedAt = now();
	const deadline = startedAt + TURN_TIMEOUT_MS;
	let notify: (() => void) | undefined;
	const controller = new AbortController();
	const watching = (async () => {
		try {
			const events = context.event.subscribe({
				signal: controller.signal,
				types: ["session.idle", "session.execution.succeeded", "session.execution.failed", "session.execution.interrupted"],
			});
			for await (const event of events) {
				if (isSessionEvent(event, sessionID)) notify?.();
			}
		} catch {
			// A host without an event stream still works: polling carries the wait.
		}
	})();

	try {
		while (true) {
			deps.signal?.throwIfAborted();
			const at = now();
			if (at >= deadline) throw new Error("timed out after 30 minutes waiting for the turn to finish");
			if (await turnFinished(context, sessionID, before)) return;
			report("working (" + Math.round((at - startedAt) / 1000) + "s)");
			await wakeAfter(wait, Math.min(POLL_MS, Math.max(0, deadline - at)), deps.signal, (wake) => {
				notify = wake;
			});
		}
	} finally {
		controller.abort();
		void watching.catch(() => undefined);
	}
}

/** A finished turn has at least one new assistant message, and that message is complete. */
async function turnFinished(context: Context, sessionID: string, before: number): Promise<boolean> {
	try {
		const messages = await context.session.context({ sessionID });
		if (count(messages) <= before) return false;
		const assistant = lastAssistant(messages);
		return assistant?.completed === true;
	} catch {
		// The session may be mid-write; the next poll tries again.
		return false;
	}
}

/** Sleeps for the poll interval, but resolves early when an event or cancel arrives. */
async function wakeAfter(
	wait: (ms: number, signal?: AbortSignal) => Promise<void>,
	ms: number,
	signal: AbortSignal | undefined,
	setWake: (wake: () => void) => void,
): Promise<void> {
	let resolveEarly: (() => void) | undefined;
	const early = new Promise<void>((resolve) => {
		resolveEarly = resolve;
	});
	setWake(() => resolveEarly?.());
	try {
		await Promise.race([wait(ms, signal), early]);
	} finally {
		setWake(() => undefined);
	}
}

async function countAssistants(context: Context, sessionID: string): Promise<number> {
	try {
		return count(await context.session.context({ sessionID }));
	} catch {
		return 0;
	}
}

function count(messages: Messages): number {
	let total = 0;
	for (const message of messages) if (message.type === "assistant") total += 1;
	return total;
}

/** The last assistant message, with its visible text and completion state. */
function lastAssistant(messages: Messages): { readonly text?: string; readonly completed: boolean; readonly error?: unknown } | undefined {
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message: Message | undefined = messages[index];
		if (message?.type !== "assistant") continue;
		const text = message.content
			.flatMap((part) => (part.type === "text" ? [part.text] : []))
			.join("\n\n")
			.trim();
		return {
			text: text.length === 0 ? undefined : text,
			completed: message.time.completed !== undefined,
			error: message.error,
		};
	}
	return undefined;
}

function isSessionEvent(event: { readonly data?: unknown }, sessionID: string): boolean {
	return isRecord(event.data) && event.data.sessionID === sessionID;
}

/** Parses a provider/model string at the first slash, keeping model ids that contain slashes. */
function parseModel(value: string | undefined): { readonly providerID: string; readonly id: string } | undefined {
	if (value === undefined || value.length === 0) return undefined;
	const slash = value.indexOf("/");
	if (slash <= 0 || slash === value.length - 1) throw new Error('model "' + value + '" must be written provider/model');
	return { providerID: value.slice(0, slash), id: value.slice(slash + 1) };
}
