/**
 * A hook edits a copy of the event, and the copy's changes have to reach the
 * live event without replacing arrays that other code already holds.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { syncInto } from "./copy.ts";

test("arrays are replaced in place", () => {
	const messages = [{ text: "before" }];
	const event = { messages };
	syncInto(event, { messages: [{ text: "after" }, { text: "second" }] });

	assert.equal(event.messages, messages);
	assert.deepEqual(event.messages, [{ text: "after" }, { text: "second" }]);
});

test("nested objects are merged", () => {
	const event = { model: { providerID: "a", id: "b" } };
	syncInto(event, { model: { providerID: "c" } });

	assert.deepEqual(event.model, { providerID: "c", id: "b" });
});

test("members absent from the copy are untouched", () => {
	const event = { keep: 1, change: 2 } satisfies { keep: number; change: number };
	syncInto(event, { change: 3 });

	assert.deepEqual(event, { keep: 1, change: 3 });
});

test("unchanged scalars are not written", () => {
	let written = 0;
	const event = { count: 0 } satisfies { count: number };
	Object.defineProperty(event, "count", {
		enumerable: true,
		configurable: true,
		get: () => 7,
		set: () => {
			written += 1;
		},
	});

	syncInto(event, { count: 7 });
	assert.equal(written, 0);

	syncInto(event, { count: 8 });
	assert.equal(written, 1);
});
