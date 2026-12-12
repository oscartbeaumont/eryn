/**
 * Run the decision models against the larger generated set.
 *
 * The hand-written fixtures in `run.ts` are small and curated. These examples
 * come from scenario templates with a fixed seed, so they are held out from the
 * prompt tuning and their labels come from the scenario, not from a model.
 *
 *   pnpm eval:generated
 *   pnpm eval:generated -- --no-baseline
 *   pnpm eval:generated -- --verbose
 */

import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import type { Schema } from "effect";

import type { FastFixture, FastExpected, ReplyFixture } from "../../evals/types.ts";
import { toJsonObject } from "../../src/json.ts";
import type { Mutable } from "../../src/mutable.ts";
import { FAST_TOOLS, fastTool } from "../../src/experiments/catalogue.ts";
import { DEFAULT_DECISION_MODEL, DEFAULT_EXTRACTION_MODEL } from "../../src/experiments/models.ts";
import type { ModelRequest, ModelRunner } from "../../src/experiments/models.ts";
import { decideReply, renderReplyState } from "../../src/experiments/reply.ts";
import type { Arguments, RouteDecision } from "../../src/experiments/route.ts";
import { chooseTool, extractArguments } from "../../src/experiments/route.ts";
import { mustDeliver } from "../../src/experiments/gate.ts";
import type { GateBypass } from "../../src/experiments/gate.ts";
import { DEFAULT_FAST_THRESHOLD, EXTRACTION_FLOOR, DEFAULT_GATE_THRESHOLD } from "../../src/experiments/thresholds.ts";
import { fastValidation } from "../../src/experiments/fast.ts";

const execFileAsync = promisify(execFile);

const DECISION = DEFAULT_DECISION_MODEL;
const EXTRACTION = DEFAULT_EXTRACTION_MODEL;
const BASELINE = "@cf/deepseek-ai/deepseek-v4.1-flash-1017";
const ROOT = process.cwd();
const CONCURRENCY = 2;

const delay = async (ms: number): Promise<void> => {
	await new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});
};

const args = process.argv.slice(2);
const options = new Set(args);
const NO_BASELINE = options.has("--no-baseline");
const VERBOSE = options.has("--verbose");
const REPLY_ONLY = options.has("--reply-only");
const FAST_ONLY = options.has("--fast-only");
const BASELINE_ONLY = options.has("--baseline-only");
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

interface GeneratedReply extends ReplyFixture {
	readonly category: string;
	readonly difficulty: "clear" | "ambiguous";
}

interface GeneratedFast extends FastFixture {
	readonly category: string;
	readonly difficulty: "clear" | "ambiguous";
}

function out(line = ""): void {
	process.stdout.write(line + "\n");
}

function asObject(value: Schema.Json | undefined): Schema.JsonObject | undefined {
	return toJsonObject(value);
}

function asJson(value: unknown): Schema.Json {
	// SAFETY: `cf ai run` prints the model's JSON response on stdout.
	return value as Schema.Json;
}

const usage = {
	decision: 0,
	extraction: 0,
	baselineIn: 0,
	baselineOut: 0,
};

const latencies: number[] = [];
const directory = await mkdtemp(join(tmpdir(), "eryn-generated-"));

async function runModel(model: string, input: unknown): Promise<Schema.Json> {
	const path = join(directory, randomUUID() + ".json");

	await writeFile(path, JSON.stringify(input));
	const started = performance.now();

	for (let attempt = 0; attempt < 3; attempt += 1) {
		try {
			const { stdout } = await execFileAsync("cf", ["ai", "run", model, "--body", "@" + path], {
				cwd: ROOT,
				maxBuffer: 64 * 1024 * 1024,
			});
			latencies.push(performance.now() - started);
			const parsed = asJson(JSON.parse(stdout));
			const body = asObject(parsed);
			const counts = body ? asObject(body.usage) : undefined;
			const inputTokens =
				typeof counts?.input_tokens === "number"
					? counts.input_tokens
					: typeof counts?.prompt_tokens === "number"
						? counts.prompt_tokens
						: 0;
			const outputTokens =
				typeof counts?.output_tokens === "number"
					? counts.output_tokens
					: typeof counts?.completion_tokens === "number"
						? counts.completion_tokens
						: 0;

			if (model.includes("clairic")) usage.extraction += inputTokens;
			else if (model.includes("clef")) usage.decision += inputTokens;
			else {
				usage.baselineIn += inputTokens;
				usage.baselineOut += outputTokens;
			}

			return parsed;
		} catch (error) {
			if (attempt === 2) throw error;
			await delay(1_500 * (attempt + 1));
		}
	}

	throw new Error("unreachable");
}

const runner: ModelRunner = async (model, input: ModelRequest) => await runModel(model, input);

async function mapLimit<T, R>(items: readonly T[], size: number, execute: (item: T) => Promise<R>): Promise<R[]> {
	const results: Array<R | undefined> = Array.from({ length: items.length }, () => undefined);
	let next = 0;
	const worker = async (): Promise<void> => {
		for (;;) {
			const index = next;
			next += 1;
			if (index >= items.length) return;
			const item = items[index];

			if (item !== undefined) results[index] = await execute(item);
		}
	};

	await Promise.all(Array.from({ length: Math.min(size, items.length) }, () => worker()));

	return results.map((value) => {
		if (value === undefined) throw new Error("a generated result is missing");

		return value;
	});
}

function stratified<T extends { readonly category: string }>(items: readonly T[], perCategory: number): T[] {
	const counts = new Map<string, number>();

	return items.filter((item) => {
		const count = counts.get(item.category) ?? 0;

		counts.set(item.category, count + 1);

		return count < perCategory;
	});
}

function percent(value: number): string {
	return (value * 100).toFixed(1) + "%";
}

interface ReplyResult {
	readonly fixture: GeneratedReply;
	readonly probability?: number;
	readonly intent?: string;
	readonly failed?: boolean;
	readonly baseline?: boolean;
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

function replyHistory(fixture: { readonly now: string; readonly history?: ReplyFixture["history"] }) {
	const now = Date.parse(fixture.now);

	return (fixture.history ?? []).map((entry) => ({
		author: entry.author,
		text: entry.text,
		at: now - entry.minutesAgo * 60_000,
		fromAgent: entry.fromAgent === true,
	}));
}

async function clefReply(fixture: GeneratedReply): Promise<ReplyResult> {
	const now = Date.parse(fixture.now);
	const decision = await decideReply(
		runner,
		DECISION,
		{
			conversation: fixture.conversation,
			provider: fixture.provider,
			author: fixture.author,
			text: fixture.text,
			history: replyHistory(fixture),
			now,
			timeZone: fixture.timeZone,
		},
		DEFAULT_GATE_THRESHOLD,
	);

	const result: Mutable<ReplyResult> = { fixture };
	const bypass = mustDeliver({ text: fixture.text, history: replyHistory(fixture) });

	if (decision.probability !== undefined) result.probability = decision.probability;
	if (decision.intent !== undefined) result.intent = decision.intent;
	if (decision.failed) result.failed = true;
	if (bypass) result.bypassed = bypass;

	return result;
}

/** Ask a full chat model the same question, as a sanity check on the gate. */
async function baselineReply(fixture: GeneratedReply): Promise<ReplyResult> {
	const now = Date.parse(fixture.now);
	const state = renderReplyState({
		conversation: fixture.conversation,
		provider: fixture.provider,
		author: fixture.author,
		text: fixture.text,
		history: replyHistory(fixture),
		now,
		timeZone: fixture.timeZone,
	});
	const output = await runModel(BASELINE, {
		messages: [
			{
				role: "system",
				content:
					"You decide whether an assistant named Eryn should send a visible reply in a group chat. Answer with exactly REPLY or SILENT and nothing else.",
			},
			{
				role: "user",
				content: state + "\n\nShould Eryn reply? Answer exactly REPLY or SILENT.",
			},
		],
		max_tokens: 300,
		temperature: 0,
	});
	const body = asObject(output);
	const choices = body?.choices;
	const first = Array.isArray(choices) ? asObject(choices[0] as Schema.Json | undefined) : undefined;
	const message = first ? asObject(first.message) : undefined;
	const content = typeof message?.content === "string" ? message.content : "";
	const match = /\b(REPLY|SILENT)\b/i.exec(content);
	const reply = match ? match[1]?.toUpperCase() === "REPLY" : true;

	return { fixture, probability: reply ? 1 : 0, baseline: true };
}

function replyTable(
	title: string,
	results: readonly ReplyResult[],
	threshold: number,
	mode: "model" | "composed" = "model",
): void {
	const chosen = confusion(results, threshold, mode);

	out("### " + title);
	out();
	out("| accuracy | precision | recall | specificity | TP | FP | FN | TN |");
	out("| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
	out(
		"| " +
			percent(chosen.accuracy) +
			" | " +
			percent(chosen.precision) +
			" | " +
			percent(chosen.recall) +
			" | " +
			percent(chosen.specificity) +
			" | " +
			chosen.tp +
			" | " +
			chosen.fp +
			" | " +
			chosen.fn +
			" | " +
			chosen.tn +
			" |",
	);
	out();
}

function replyByCategory(results: readonly ReplyResult[], threshold: number, mode: "model" | "composed" = "model"): void {
	const categories = [...new Set(results.map((result) => result.fixture.category))];
	out("| category | n | accuracy | reply recall | silent specificity |");
	out("| --- | ---: | ---: | ---: | ---: |");

	for (const category of categories) {
		const rows = results.filter((result) => result.fixture.category === category);
		const row = confusion(rows, threshold, mode);

		out(
			"| " +
				category +
				" | " +
				rows.length +
				" | " +
				percent(row.accuracy) +
				" | " +
				percent(row.recall) +
				" | " +
				percent(row.specificity) +
				" |",
		);
	}
}

interface FastResult {
	readonly fixture: GeneratedFast;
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

	if (!confident || rejection !== undefined) return { outcome: expectedNone ? "safe-fallback" : "missed", problems: [] };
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

async function fastFixture(fixture: GeneratedFast): Promise<FastResult> {
	const input = {
		conversation: "#eval",
		provider: "discord" as const,
		author: fixture.author ?? "Oscar",
		text: fixture.text,
		history: replyHistory(fixture),
		now: Date.parse(fixture.now),
		timeZone: fixture.timeZone,
	};
	const route = await chooseTool(runner, DECISION, input, FAST_TOOLS, DEFAULT_FAST_THRESHOLD);
	const tool = route.tool === "none" ? undefined : fastTool(route.tool);

	if (!tool) return { fixture, route };
	const rejection = tool.reject?.(fixture.text);

	if (rejection) return { fixture, route, rejection };

	return { fixture, route, args: await extractArguments(runner, EXTRACTION, input, tool) };
}

function fastTable(results: readonly FastResult[], threshold: number): void {
	const outcomes = results.map((result) => fastOutcome(result, threshold));
	const count = (name: Outcome): number => outcomes.filter((entry) => entry.outcome === name).length;
	const positives = results.filter((result) => result.fixture.expectedTool !== "none").length;
	const negatives = results.length - positives;

	out("| outcome | count |");
	out("| --- | ---: |");

	for (const name of ["handled-correct", "handled-wrong-args", "unsafe-false-positive", "wrong-tool", "missed", "safe-fallback"] as const) {
		out("| " + name + " | " + count(name) + " |");
	}

	out();
	out("Handled without the agent: " + count("handled-correct") + "/" + positives + " tool requests.");
	out("Avoided unsafe handling: " + (negatives - count("unsafe-false-positive") - count("wrong-tool")) + "/" + negatives + " agent requests.");
	out();
	out("| category | n | handled | wrong args | unsafe / wrong tool | missed | safe fallback |");
	out("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");

	for (const category of new Set(results.map((result) => result.fixture.category))) {
		const indices = results.flatMap((result, index) => (result.fixture.category === category ? [index] : []));
		const tally = (name: Outcome): number => indices.filter((index) => outcomes[index]?.outcome === name).length;

		out(
			"| " +
				category +
				" | " +
				indices.length +
				" | " +
				tally("handled-correct") +
				" | " +
				tally("handled-wrong-args") +
				" | " +
				(tally("unsafe-false-positive") + tally("wrong-tool")) +
				" | " +
				tally("missed") +
				" | " +
				tally("safe-fallback") +
				" |",
		);
	}

	out();
	out("Failures:");
	out();

	const failures = results.flatMap((result, index) => {
		const entry = outcomes[index];
		const outcome = entry?.outcome;

		if (outcome === "handled-correct" || outcome === "safe-fallback") return [];

		return [
			{
				id: result.fixture.id,
				expected: result.fixture.expectedTool,
				chose: result.rejection ? "rejected" : result.route.tool,
				confidence: result.route.confidence,
				outcome: outcome ?? "-",
				problems: entry?.problems.join(", ") ?? "",
				text: result.fixture.text,
			},
		];
	});

	for (const failure of failures.slice(0, VERBOSE ? failures.length : 25)) {
		out(
			"- `" +
				failure.id +
				"` expected " +
				failure.expected +
				", chose " +
				failure.chose +
				" at " +
				failure.confidence.toFixed(2) +
				" → " +
				failure.outcome +
				(failure.problems ? " (" + failure.problems + ")" : "") +
				": " +
				JSON.stringify(failure.text),
		);
	}

	if (failures.length > 25 && !VERBOSE) out("- …and " + (failures.length - 25) + " more");
}

// --- Main -------------------------------------------------------------------

const generatedReplies = JSON.parse(await readFile("evals/generated/reply-gate.json", "utf8")) as GeneratedReply[];
const generatedFast = JSON.parse(await readFile("evals/generated/fast-path.json", "utf8")) as GeneratedFast[];

const allPrimary = generatedReplies.filter(
	(fixture) => fixture.difficulty === "clear" && fixture.category !== "addressed",
);
const primaryReplies = LIMIT ? allPrimary.slice(0, LIMIT) : allPrimary;
const addressed = generatedReplies.filter((fixture) => fixture.category === "addressed").slice(0, LIMIT);
const ambiguous = generatedReplies.filter((fixture) => fixture.difficulty === "ambiguous").slice(0, LIMIT);

if (BASELINE_ONLY) {
	out("# Generated baseline");
	out();
	const sample = stratified(allPrimary, LIMIT ?? 4);
	const results = await mapLimit(sample, 1, async (fixture) => {
		const result = await baselineReply(fixture);

		await delay(1_200);

		return result;
	});

	out("Model `" + BASELINE + "` · " + sample.length + " examples, stratified by category");
	out();
	replyTable("Full model baseline", results, 0.5);
	replyByCategory(results, 0.5);
	out();
	out("Mistakes:");
	out();

	for (const result of results) {
		if (predictsReply(result, 0.5) === (result.fixture.expected === "reply")) continue;

		out(
			"- `" +
				result.fixture.id +
				"` expected " +
				result.fixture.expected +
				": " +
				JSON.stringify(result.fixture.text),
		);
	}

	await rm(directory, { recursive: true, force: true });
	process.exit(0);
}

if (FAST_ONLY) {
	out("# Generated evaluation");
	out();
	out("## Fast path");
	out();
	const onlyFast = generatedFast.filter((fixture) => fixture.difficulty === "clear").slice(0, LIMIT);
	const onlyResults = await mapLimit(onlyFast, Math.min(CONCURRENCY, 3), fastFixture);
	fastTable(onlyResults, DEFAULT_FAST_THRESHOLD);
	await rm(directory, { recursive: true, force: true });
	process.exit(0);
}

out("# Generated evaluation");
out();
out(
	"Decision `" +
		DECISION +
		"` · extraction `" +
		EXTRACTION +
		"` · " +
		primaryReplies.length +
		" clear unaddressed reply examples · " +
		generatedFast.filter((fixture) => fixture.difficulty === "clear").length +
		" clear fast examples",
);
out();
out("## Reply gate");
out();

const clefResults = await mapLimit(primaryReplies, CONCURRENCY, clefReply);
replyTable("Clef, model only, threshold " + DEFAULT_GATE_THRESHOLD, clefResults, DEFAULT_GATE_THRESHOLD);
out();
replyTable("Clef + conversation rules", clefResults, DEFAULT_GATE_THRESHOLD, "composed");

const bypassed = clefResults.filter((result) => result.bypassed !== undefined);
const reasons = { eryn_asked: 0, correction: 0, follow_up: 0, request: 0 };

for (const result of bypassed) {
	if (result.bypassed) reasons[result.bypassed] += 1;
}

out("The rules bypassed the model for " + bypassed.length + "/" + clefResults.length + " messages: " + reasons.eryn_asked + " answers, " + reasons.correction + " corrections, " + reasons.follow_up + " follow-ups, " + reasons.request + " requests.");
out();

out("| threshold | accuracy | precision | recall | specificity |");
out("| --- | ---: | ---: | ---: | ---: |");

for (const point of [0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8]) {
	const row = confusion(clefResults, point, "composed");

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
replyByCategory(clefResults, DEFAULT_GATE_THRESHOLD, "composed");

if (!NO_BASELINE) {
	out();
	out("Asking a full model the same question (" + BASELINE + "):");

	const baselineResults = await mapLimit(primaryReplies, CONCURRENCY, baselineReply);
	replyTable("DeepSeek V4.1 Flash baseline", baselineResults, 0.5);
}

out();
out("### Side sets");
out();

for (const [name, fixtures] of [
	["addressed by name (production skips the gate)", addressed],
	["ambiguous", ambiguous],
] as const) {
	const results = await mapLimit(fixtures, CONCURRENCY, clefReply);
	const replies = results.filter((result) => predictsReply(result, DEFAULT_GATE_THRESHOLD)).length;

	out("- " + name + ": " + replies + "/" + results.length + " replied.");
}

out();
out("Mistakes on the primary set:");
out();

for (const result of clefResults) {
	if (predictsComposed(result, DEFAULT_GATE_THRESHOLD) === (result.fixture.expected === "reply")) continue;

	out(
		"- `" +
			result.fixture.id +
			"` expected " +
			result.fixture.expected +
			" at p=" +
			(result.probability === undefined ? "failed" : result.probability.toFixed(3)) +
			": " +
			JSON.stringify(result.fixture.text),
	);
}

out();
out("## Fast path");
out();

const clearFast = generatedFast.filter((fixture) => fixture.difficulty === "clear").slice(0, LIMIT);

if (!FAST_ONLY && !REPLY_ONLY) {
	const fastResults = await mapLimit(clearFast, Math.min(CONCURRENCY, 3), fastFixture);
	fastTable(fastResults, DEFAULT_FAST_THRESHOLD);
}

out();
out("## Cost");
out();
out(
	"Clef/Clairic input tokens: " +
		usage.decision +
		" decision, " +
		usage.extraction +
		" extraction. At $0.24 per million: $" +
		((usage.decision + usage.extraction) * 0.24 / 1_000_000).toFixed(5) +
		".",
);
out(
	"Baseline tokens: " +
		usage.baselineIn +
		" input, " +
		usage.baselineOut +
		" output. At the DeepSeek V4.1 Flash rates: $" +
		((usage.baselineIn * 0.12 + usage.baselineOut * 0.48) / 1_000_000).toFixed(5) +
		".",
);
out("Model calls: " + latencies.length + " · average wall time " + (latencies.reduce((sum, value) => sum + value, 0) / Math.max(latencies.length, 1)).toFixed(0) + " ms (includes CLI startup).");

await rm(directory, { recursive: true, force: true });