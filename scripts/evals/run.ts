/**
 * Measure the decision models against frozen examples.
 *
 * The prompts and parsers are the production ones; only the model runner
 * changes. That keeps an evaluation from measuring a prompt that no message
 * ever reaches.
 *
 *   pnpm eval:decisions
 *   pnpm eval:decisions -- --reply-only
 *   pnpm eval:decisions -- --fast-only --limit 5
 *
 * It calls `cf ai run`, so the shell must be signed in to Cloudflare and the
 * account must have the Clef and Clairic models. The latency it reports
 * includes CLI startup; the token counts are exact.
 */

import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import type { Schema } from "effect";

import { FAST_FIXTURES } from "../../evals/fast-path.ts";
import { REPLY_FIXTURES } from "../../evals/reply-gate.ts";
import type { FastFixture, FastExpected, ReplyFixture } from "../../evals/types.ts";
import type { Mutable } from "../../src/mutable.ts";
import { FAST_TOOLS, fastTool } from "../../src/experiments/catalogue.ts";
import { DEFAULT_DECISION_MODEL, DEFAULT_EXTRACTION_MODEL } from "../../src/experiments/models.ts";
import { mustDeliver } from "../../src/experiments/gate.ts";
import type { GateBypass } from "../../src/experiments/gate.ts";
import { DEFAULT_FAST_THRESHOLD, EXTRACTION_FLOOR } from "../../src/experiments/thresholds.ts";
import type { ModelRequest, ModelRunner } from "../../src/experiments/models.ts";
import { decideReply } from "../../src/experiments/reply.ts";
import type { Arguments, RouteDecision } from "../../src/experiments/route.ts";
import { chooseTool, extractArguments } from "../../src/experiments/route.ts";
import { fastValidation } from "../../src/experiments/fast.ts";

const execFileAsync = promisify(execFile);

const DECISION = DEFAULT_DECISION_MODEL;
const EXTRACTION = DEFAULT_EXTRACTION_MODEL;
const ROOT = process.cwd();
const CONCURRENCY = 4;

const args = process.argv.slice(2);
const REPLY_ONLY = args.includes("--reply-only");
const FAST_ONLY = args.includes("--fast-only");
const LIMIT = limit(argument("--limit"));

function argument(name: string): string | undefined {
	const index = args.indexOf(name);

	return index >= 0 ? args[index + 1] : undefined;
}

function limit(value: string | undefined): number | undefined {
	if (!value) return undefined;
	const parsed = Number(value);

	return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function out(line = ""): void {
	process.stdout.write(line + "\n");
}

function json(value: unknown): Schema.Json {
	// SAFETY: `cf ai run` prints the model's JSON response on stdout.
	return value as Schema.Json;
}

const usage = { decision: 0, extraction: 0 };
const latencies: number[] = [];
const directory = await mkdtemp(join(tmpdir(), "eryn-eval-"));

const runner: ModelRunner = async (model, input: ModelRequest) => {
	const path = join(directory, randomUUID() + ".json");

	await writeFile(path, JSON.stringify(input));
	const started = performance.now();

	try {
		const { stdout } = await execFileAsync("cf", ["ai", "run", model, "--body", "@" + path], {
			cwd: ROOT,
			maxBuffer: 64 * 1024 * 1024,
		});
		latencies.push(performance.now() - started);
		const parsed = json(JSON.parse(stdout));
		const body = isObject(parsed) ? parsed : undefined;
		const counts = body && isObject(body.usage) ? body.usage : undefined;
		const tokens = counts && typeof counts.input_tokens === "number" ? counts.input_tokens : 0;

		if (model.includes("clairic")) usage.extraction += tokens;
		else usage.decision += tokens;

		return parsed;
	} finally {
		await rm(path, { force: true });
	}
};

function isObject(value: Schema.Json): value is Record<string, Schema.Json> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function mapLimit<T, R>(items: readonly T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
	const results: Array<R | undefined> = Array.from({ length: items.length }, () => undefined);
	let next = 0;
	const worker = async (): Promise<void> => {
		for (;;) {
			const index = next;
			next += 1;
			if (index >= items.length) return;
			const item = items[index];

			if (item !== undefined) results[index] = await run(item);
		}
	};

	await Promise.all(Array.from({ length: Math.min(size, items.length) }, () => worker()));

	return results.map((value) => {
		if (value === undefined) throw new Error("an evaluation result is missing");

		return value;
	});
}

function history(fixture: { readonly now: string; readonly history?: readonly { readonly author: string; readonly text: string; readonly minutesAgo: number; readonly fromAgent?: boolean }[] }) {
	const now = Date.parse(fixture.now);

	return (fixture.history ?? []).map((entry) => ({
		author: entry.author,
		text: entry.text,
		at: now - entry.minutesAgo * 60_000,
		fromAgent: entry.fromAgent === true,
	}));
}

// --- Reply gate -------------------------------------------------------------

interface ReplyResult {
	readonly fixture: ReplyFixture;
	readonly probability?: number;
	readonly intent?: string;
	readonly failed?: boolean;
	readonly bypassed?: GateBypass;
}

function predictsReply(result: ReplyResult, threshold: number): boolean {
	return result.probability === undefined || result.failed === true || result.probability >= threshold;
}

function predictsComposed(result: ReplyResult, threshold: number): boolean {
	return result.bypassed !== undefined || predictsReply(result, threshold);
}

function confusion(results: readonly ReplyResult[], threshold: number, mode: "model" | "composed" = "model") {
	let tp = 0;
	let fp = 0;
	let fn = 0;
	let tn = 0;

	for (const result of results) {
		const yes = mode === "composed" ? predictsComposed(result, threshold) : predictsReply(result, threshold);
		const actual = result.fixture.expected === "reply";

		if (yes && actual) tp += 1;
		else if (yes && !actual) fp += 1;
		else if (!yes && actual) fn += 1;
		else tn += 1;
	}

	const total = results.length;
	const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
	const recall = tp + fn === 0 ? 0 : tp / (tp + fn);

	return {
		tp,
		fp,
		fn,
		tn,
		accuracy: (tp + tn) / total,
		precision,
		recall,
		f1: precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall),
		specificity: tn + fp === 0 ? 0 : tn / (tn + fp),
	};
}

function percent(value: number): string {
	return (value * 100).toFixed(1) + "%";
}

function heuristicReply(text: string): boolean {
	const trimmed = text.trim();

	if (/^(thanks|thank you|no worries|sure|agreed|lol|haha|ok|okay|👍|they're)\b/i.test(trimmed)) return false;

	return /\b(eryn|can you|could you|would you|please|add|book|schedule|remember|note that|check|send|what's|what is|when is|where is|how|make it|hold off|stop)\b/i.test(
		trimmed,
	);
}

async function evalReply(): Promise<void> {
	const fixtures = (LIMIT ? REPLY_FIXTURES.slice(0, LIMIT) : REPLY_FIXTURES).slice();
	const results = await mapLimit(fixtures, CONCURRENCY, async (fixture): Promise<ReplyResult> => {
		const now = Date.parse(fixture.now);
		const decision = await decideReply(
			runner,
			DECISION,
			{
				conversation: fixture.conversation,
				provider: fixture.provider,
				author: fixture.author,
				text: fixture.text,
				history: history(fixture),
				now,
				timeZone: fixture.timeZone,
			},
			0.5,
		);

		const result: Mutable<ReplyResult> = { fixture };
		const bypass = mustDeliver({ text: fixture.text, history: history(fixture) });

		if (decision.probability !== undefined) result.probability = decision.probability;
		if (decision.intent !== undefined) result.intent = decision.intent;
		if (decision.failed) result.failed = true;
		if (bypass) result.bypassed = bypass;

		return result;
	});

	const threshold = 0.75;
	const chosen = confusion(results, threshold);
	const composed = confusion(results, threshold, "composed");

	out("## Reply gate");
	out();
	out("Model: `" + DECISION + "` · " + results.length + " unaddressed messages · threshold " + threshold);
	out();
	out("| policy | accuracy | precision | recall | specificity |");
	out("| --- | ---: | ---: | ---: | ---: |");
	out(
		"| Clef | " +
			percent(chosen.accuracy) +
			" | " +
			percent(chosen.precision) +
			" | " +
			percent(chosen.recall) +
			" | " +
			percent(chosen.specificity) +
			" |",
	);
	out(
		"| Clef + conversation rules | " +
			percent(composed.accuracy) +
			" | " +
			percent(composed.precision) +
			" | " +
			percent(composed.recall) +
			" | " +
			percent(composed.specificity) +
			" |",
	);
	out("| always reply (today) | " + percent(results.filter((result) => result.fixture.expected === "reply").length / results.length) + " | 100.0% | 100.0% | 0.0% |");
	const keyword = results.filter((result) => heuristicReply(result.fixture.text) === (result.fixture.expected === "reply"));
	out("| keyword heuristic | " + percent(keyword.length / results.length) + " | - | - | - |");
	out();
	out("Confusion at " + threshold + ": TP " + chosen.tp + ", FP " + chosen.fp + ", FN " + chosen.fn + ", TN " + chosen.tn + ".");
	out();
	out("| threshold | accuracy | precision | recall | specificity |");
	out("| --- | ---: | ---: | ---: | ---: |");

	for (const point of [0.3, 0.4, 0.5, 0.55, 0.6, 0.7, 0.75, 0.8, 0.9]) {
		const row = confusion(results, point, "composed");
		out(
			"| " +
				point.toFixed(2) +
				" | " +
				percent(row.accuracy) +
				" | " +
				percent(row.precision) +
				" | " +
				percent(row.recall) +
				" | " +
				percent(row.specificity) +
				" |",
		);
	}

	out();
	out("Mistakes at " + threshold + ":");
	out();

	for (const result of results) {
		if (predictsComposed(result, threshold) === (result.fixture.expected === "reply")) continue;

		const probability = result.probability === undefined ? "failed" : result.probability.toFixed(3);
		out(
			"- `" +
				result.fixture.id +
				"` expected " +
				result.fixture.expected +
				" at p=" +
				probability +
				" (" +
				(result.intent ?? "no intent") +
				"): " +
				JSON.stringify(result.fixture.text) +
				" — " +
				result.fixture.why,
		);
	}
}

// --- Fast path --------------------------------------------------------------

interface FastResult {
	readonly fixture: FastFixture;
	readonly route: RouteDecision;
	readonly args?: Arguments;
	readonly rejection?: string;
}

type Outcome =
	| "handled-correct"
	| "handled-wrong-args"
	| "unsafe-false-positive"
	| "wrong-tool"
	| "missed"
	| "safe-fallback";

interface FastJudgement {
	readonly outcome: Outcome;
	readonly problems: readonly string[];
}

/** A string value from a model answer, when it is one. */
function asString(value: Schema.Json | undefined): string | undefined {
	return typeof value === "string" ? value : undefined;
}

function expectedMatches(expected: FastExpected | undefined, tool: string, values: Readonly<Record<string, Schema.Json>>): string[] {
	if (!expected) return [];
	const problems: string[] = [];
	const title = asString(values.title)?.toLowerCase() ?? "";
	const note = asString(values.note)?.toLowerCase() ?? "";

	if (expected.start !== undefined && asString(values.start) !== expected.start) problems.push("start " + String(values.start));
	if (expected.durationMinutes !== undefined && Number(values.duration_minutes ?? 60) !== expected.durationMinutes) {
		problems.push("duration " + String(values.duration_minutes));
	}
	if (expected.rangeStart !== undefined && asString(values.range_start) !== expected.rangeStart) {
		problems.push("range_start " + String(values.range_start));
	}
	if (expected.rangeEnd !== undefined && (asString(values.range_end) ?? asString(values.range_start)) !== expected.rangeEnd) {
		problems.push("range_end " + String(values.range_end));
	}
	if (expected.attendees !== undefined) {
		const actual = Array.isArray(values.attendees)
			? values.attendees.filter((value): value is string => typeof value === "string").map((value) => value.toLowerCase())
			: [];

		if (actual.length !== expected.attendees.length || expected.attendees.some((name) => !actual.includes(name.toLowerCase()))) {
			problems.push("attendees " + JSON.stringify(actual));
		}
	}
	for (const word of expected.titleIncludes ?? []) {
		if (!title.includes(word.toLowerCase())) problems.push("title missing " + word);
	}
	for (const word of expected.noteIncludes ?? []) {
		if (!note.includes(word.toLowerCase())) problems.push("note missing " + word);
	}

	return tool === "none" ? [] : problems;
}

function fastOutcome(result: FastResult, threshold: number): FastJudgement {
	const { fixture, route, args, rejection } = result;
	const tool = fastTool(route.tool);
	const confident = route.tool !== "none" && route.confidence >= threshold && tool !== undefined;
	const expectedNone = fixture.expectedTool === "none";

	if (!confident || rejection !== undefined) {
		return { outcome: expectedNone ? "safe-fallback" : "missed", problems: [] };
	}
	if (!args || args.failed || args.truncated || args.confidence < EXTRACTION_FLOOR) {
		return { outcome: expectedNone ? "safe-fallback" : "missed", problems: [] };
	}

	const checked = fastValidation.validate(tool.name, args.values, fixture.text, Date.parse(fixture.now), fixture.timeZone);

	if (!checked.ok) return { outcome: expectedNone ? "safe-fallback" : "missed", problems: [] };
	if (expectedNone) return { outcome: "unsafe-false-positive", problems: [] };
	if (tool.name !== fixture.expectedTool) return { outcome: "wrong-tool", problems: ["chose " + tool.name] };

	const normalized: Record<string, Schema.Json> =
		checked.args.kind === "calendar_add"
			? {
					title: checked.args.title,
					start: checked.args.start,
					duration_minutes: checked.args.durationMinutes,
					attendees: [...checked.args.attendees],
					location: checked.args.location ?? null,
				}
			: checked.args.kind === "calendar_list"
				? { range_start: checked.args.rangeStart, range_end: checked.args.rangeEnd }
				: { note: checked.args.note };
	const problems = expectedMatches(fixture.expected, tool.name, normalized);

	return { outcome: problems.length === 0 ? "handled-correct" : "handled-wrong-args", problems };
}

async function evalFast(): Promise<void> {
	const fixtures = (LIMIT ? FAST_FIXTURES.slice(0, LIMIT) : FAST_FIXTURES).slice();
	const results = await mapLimit(fixtures, Math.min(CONCURRENCY, 3), async (fixture): Promise<FastResult> => {
		const input = {
			conversation: "#eval",
			provider: "discord" as const,
			author: fixture.author ?? "Oscar",
			text: fixture.text,
			history: history(fixture),
			now: Date.parse(fixture.now),
			timeZone: fixture.timeZone,
		};
		const route = await chooseTool(runner, DECISION, input, FAST_TOOLS, 0.7);
		const tool = route.tool === "none" ? undefined : fastTool(route.tool);

		if (!tool) return { fixture, route };
		const rejection = tool.reject?.(fixture.text);

		if (rejection) return { fixture, route, rejection };

		return { fixture, route, args: await extractArguments(runner, EXTRACTION, input, tool) };
	});

	const threshold = DEFAULT_FAST_THRESHOLD;
	const outcomes = results.map((result) => fastOutcome(result, threshold));
	const count = (name: Outcome): number => outcomes.filter((entry) => entry.outcome === name).length;
	const positives = fixtures.filter((fixture) => fixture.expectedTool !== "none").length;
	const negatives = fixtures.length - positives;

	out();
	out("## Fast path");
	out();
	out(
		"Models: `" +
			DECISION +
			"` then `" +
			EXTRACTION +
			"` · " +
			fixtures.length +
			" messages (" +
			positives +
			" tool requests, " +
			negatives +
			" agent requests) · threshold " +
			threshold,
	);
	out();
	out("| outcome | count |");
	out("| --- | ---: |");

	for (const name of ["handled-correct", "handled-wrong-args", "unsafe-false-positive", "wrong-tool", "missed", "safe-fallback"] as const) {
		out("| " + name + " | " + count(name) + " |");
	}

	out();
	out("Handled without the agent: " + count("handled-correct") + "/" + positives + " tool requests.");
	out("Avoided unsafe handling: " + (negatives - count("unsafe-false-positive") - count("wrong-tool")) + "/" + negatives + " agent requests.");
	out();
	out("| route threshold | handled | wrong args | unsafe | wrong tool | missed | safe fallback |");
	out("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");

	for (const point of [0.5, 0.6, 0.65, 0.7, 0.8]) {
		const at = results.map((result) => fastOutcome(result, point).outcome);
		const tally = (name: Outcome): number => at.filter((outcome) => outcome === name).length;

		out(
			"| " +
				point.toFixed(2) +
				" | " +
				tally("handled-correct") +
				" | " +
				tally("handled-wrong-args") +
				" | " +
				tally("unsafe-false-positive") +
				" | " +
				tally("wrong-tool") +
				" | " +
				tally("missed") +
				" | " +
				tally("safe-fallback") +
				" |",
		);
	}

	out();
	out();
	out("| fixture | expected | chose | confidence | outcome | extraction | problems |");
	out("| --- | --- | --- | ---: | --- | --- | --- |");

	for (const [index, result] of results.entries()) {
		const entry = outcomes[index];
		const tool = result.rejection ? "rejected" : result.route.tool;

		const extraction = result.args
			? result.args.confidence.toFixed(2) + " " + JSON.stringify(result.args.values)
			: "-";

		out(
			"| " +
				result.fixture.id +
				" | " +
				result.fixture.expectedTool +
				" | " +
				tool +
				" | " +
				result.route.confidence.toFixed(2) +
				" | " +
				(entry?.outcome ?? "-") +
				" | " +
				extraction +
				" | " +
				(entry?.problems.join(", ") ?? "") +
				" |",
		);
	}
}

// --- Main -------------------------------------------------------------------

try {
	if (REPLY_ONLY) await evalReply();
	else if (FAST_ONLY) await evalFast();
	else {
		await evalReply();
		await evalFast();
	}

	const tokens = usage.decision + usage.extraction;
	const average = latencies.length === 0 ? 0 : latencies.reduce((sum, value) => sum + value, 0) / latencies.length;

	out();
	out("## Cost");
	out();
	out(
		"Input tokens: " +
			usage.decision +
			" decision, " +
			usage.extraction +
			" extraction. At $0.24 per million, this run cost $" +
			((tokens * 0.24) / 1_000_000).toFixed(5) +
			".",
	);
	out("Model calls: " + latencies.length + " · average wall time " + average.toFixed(0) + " ms (includes CLI startup).");
} finally {
	await rm(directory, { recursive: true, force: true });
}