import assert from "node:assert/strict";
import { test } from "node:test";

import type { Schema } from "effect";

import type { ModelRunner } from "./models.ts";
import { decideReply, renderReplyState, shouldReply } from "./reply.ts";

/** A model runner that always returns the same response. */
function respondsWith(body: Schema.Json): ModelRunner {
	return async () => body;
}

/** A model runner that fails every call. */
const broken: ModelRunner = async () => {
	throw new Error("model unavailable");
};

const INPUT = {
	conversation: "#dev",
	provider: "discord",
	author: "Sam",
	text: "did you push the fix?",
	history: [
		{ author: "Oscar", text: "the build is red", at: Date.parse("2026-12-12T08:58:00+11:00"), fromAgent: false },
		{ author: "Eryn", text: "Looking at it now.", at: Date.parse("2026-12-12T08:59:00+11:00"), fromAgent: true },
	],
	now: Date.parse("2026-12-12T09:00:00+11:00"),
	timeZone: "Australia/Sydney",
};

test("the state shows the conversation, history, and new message", () => {
	const state = renderReplyState(INPUT);

	assert.match(state, /Conversation: #dev \(discord\)/);
	assert.match(state, /\[Sat 12 Dec, 08:58\] Oscar: the build is red/);
	assert.match(state, /\[Sat 12 Dec, 08:59\] Eryn: Looking at it now\./);
	assert.match(state, /New message, not addressed to Eryn:/);
	assert.match(state, /\[Sat 12 Dec, 09:00\] Sam: did you push the fix\?/);
});

test("a confident no withholds the message", async () => {
	const runner = respondsWith({
		answers: {
			reply: { type: "noul", noul: 0.12 },
			intent: { type: "choice", choice: "human_conversation", confidence: 0.9, probabilities: {} },
		},
	});
	const decision = await decideReply(runner, "test/clef", INPUT, 0.55);

	assert.equal(decision.reply, false);
	assert.equal(decision.probability, 0.12);
	assert.equal(decision.intent, "human_conversation");
});

test("a probability at the threshold replies", async () => {
	const runner = respondsWith({ answers: { reply: { type: "noul", noul: 0.55 } } });

	assert.equal((await decideReply(runner, "test/clef", INPUT, 0.55)).reply, true);
});

test("a broken model fails open", async () => {
	const decision = await shouldReply(broken, "test/clef", INPUT, 0.9);

	assert.equal(decision.reply, true);
	assert.equal(decision.failed, true);
});

test("a missing answer fails open", async () => {
	const runner = respondsWith({ answers: {} });
	const decision = await decideReply(runner, "test/clef", INPUT, 0.9);

	assert.equal(decision.reply, true);
	assert.equal(decision.failed, true);
});