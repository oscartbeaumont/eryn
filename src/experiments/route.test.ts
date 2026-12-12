import assert from "node:assert/strict";
import { test } from "node:test";

import type { Schema } from "effect";

import { FAST_TOOLS, fastTool } from "./catalogue.ts";
import type { ModelRunner } from "./models.ts";
import { chooseTool, extractArguments, routeFast, routeQuestions } from "./route.ts";

/** A model runner that always returns the same response. */
function respondsWith(body: Schema.Json): ModelRunner {
	return async () => body;
}

const INPUT = {
	conversation: "#dev",
	provider: "discord",
	author: "Oscar",
	text: "add lunch with Sam tomorrow at 12:30",
	history: [],
	now: Date.parse("2026-12-12T09:00:00+11:00"),
	timeZone: "Australia/Sydney",
};

test("the routing question lists every tool and none", () => {
	const questions = routeQuestions(FAST_TOOLS);
	const criteria = questions.tool.type === "choice" ? questions.tool.criteria : {};

	assert.ok("none" in criteria);
	assert.ok("calendar_add" in criteria);
	assert.ok("calendar_list" in criteria);
	assert.ok("remember" in criteria);
});

test("a confident tool choice is returned", async () => {
	const runner = respondsWith({
		answers: { tool: { type: "choice", choice: "calendar_add", confidence: 0.9, probabilities: {} } },
	});
	const decision = await chooseTool(runner, "test/clef", INPUT, FAST_TOOLS, 0.7);

	assert.equal(decision.tool, "calendar_add");
	assert.equal(decision.confidence, 0.9);
});

test("a broken router chooses none", async () => {
	const runner = respondsWith({ answers: {} });
	const decision = await chooseTool(runner, "test/clef", INPUT, FAST_TOOLS, 0.7);

	assert.equal(decision.tool, "none");
	assert.equal(decision.failed, true);
});

test("extraction keeps each value and the weakest confidence", async () => {
	const runner = respondsWith({
		answers: {
			title: { value: "Lunch with Sam", confidence: 0.98 },
			start: { value: "2026-12-13T12:30:00", confidence: 0.8 },
			duration_minutes: { value: 60, confidence: 0.99 },
			attendees: { value: ["Sam"], confidence: 0.95 },
			location: { value: null, confidence: 0.99 },
		},
	});
	const tool = fastTool("calendar_add");
	assert.ok(tool);
	const extraction = await extractArguments(runner, "test/clairic", INPUT, tool);

	assert.equal(extraction.values.title, "Lunch with Sam");
	assert.equal(extraction.values.start, "2026-12-13T12:30:00");
	assert.equal(extraction.confidence, 0.8);
});

test("the fast decision only extracts after a confident tool choice", async () => {
	const seen: string[] = [];
	const runner: ModelRunner = async (model): Promise<Schema.Json> => {
		seen.push(model);

		if (model === "test/clef") {
			return { answers: { tool: { type: "choice", choice: "calendar_add", confidence: 0.9, probabilities: {} } } };
		}

		return { answers: { title: { value: "Lunch with Sam", confidence: 0.95 }, start: { value: "2026-12-13T12:30:00", confidence: 0.95 } } };
	};
	const result = await routeFast(runner, "test/clef", "test/clairic", INPUT, FAST_TOOLS, 0.7);

	assert.equal(result.route.tool, "calendar_add");
	assert.equal(result.tool?.name, "calendar_add");
	assert.equal(result.args?.values.start, "2026-12-13T12:30:00");
	assert.deepEqual(seen, ["test/clef", "test/clairic"]);
});

test("a low-confidence choice never reaches extraction", async () => {
	const seen: string[] = [];
	const runner: ModelRunner = async (model) => {
		seen.push(model);

		return { answers: { tool: { type: "choice", choice: "calendar_add", confidence: 0.3, probabilities: {} } } };
	};
	const result = await routeFast(runner, "test/clef", "test/clairic", INPUT, FAST_TOOLS, 0.7);

	assert.equal(result.route.confidence, 0.3);
	assert.equal(result.tool, undefined);
	assert.equal(result.args, undefined);
	assert.deepEqual(seen, ["test/clef"]);
});

test("a recurrence is rejected before extraction", async () => {
	const seen: string[] = [];
	const runner: ModelRunner = async (model) => {
		seen.push(model);

		return { answers: { tool: { type: "choice", choice: "calendar_add", confidence: 0.9, probabilities: {} } } };
	};
	const result = await routeFast(
		runner,
		"test/clef",
		"test/clairic",
		{ ...INPUT, text: "add standup every Monday at 9am" },
		FAST_TOOLS,
		0.7,
	);

	assert.equal(result.route.tool, "none");
	assert.deepEqual(seen, ["test/clef"]);
});