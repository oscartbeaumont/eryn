import assert from "node:assert/strict";
import { test } from "node:test";

import { mustDeliver } from "./gate.ts";
import type { ConversationMessage } from "./reply.ts";

function history(last: string, fromAgent = true): ConversationMessage[] {
	return [{ author: fromAgent ? "Eryn" : "Sam", text: last, at: Date.parse("2026-12-12T09:00:00+11:00"), fromAgent }];
}

test("an answer to Eryn's question is always delivered", () => {
	assert.equal(mustDeliver({ text: "12:30 works", history: history("Should I put it down for 12:30?") }), "eryn_asked");
	assert.equal(mustDeliver({ text: "thanks", history: history("Should I put it down for 12:30?") }), "eryn_asked");
});

test("a question from another person is left to the model", () => {
	assert.equal(mustDeliver({ text: "can you review my PR?", history: history("did you see the build?", false) }), undefined);
});

test("a correction after Eryn spoke is delivered", () => {
	assert.equal(mustDeliver({ text: "the deadline is Friday, not Thursday", history: history("The deadline is Thursday.") }), "correction");
	assert.equal(mustDeliver({ text: "that's the wrong repo", history: history("I pushed it.") }), "correction");
});

test("a continuation after Eryn spoke is delivered", () => {
	assert.equal(mustDeliver({ text: "what about the staging one?", history: history("Production is on the new build.") }), "follow_up");
	assert.equal(mustDeliver({ text: "make it 1pm then", history: history("I can put lunch down for 12:30.") }), "follow_up");
});

test("a request after Eryn spoke is delivered", () => {
	assert.equal(mustDeliver({ text: "what's on my calendar tomorrow?", history: history("I can help with that.") }), "request");
	assert.equal(mustDeliver({ text: "summarise the thread", history: history("I can help with that.") }), "request");
});

test("an acknowledgement after Eryn spoke is still left to the model", () => {
	assert.equal(mustDeliver({ text: "thanks!", history: history("I cleared the cache.") }), undefined);
	assert.equal(mustDeliver({ text: "nice one", history: history("The deploy finished.") }), undefined);
});