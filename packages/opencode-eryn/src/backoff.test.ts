import assert from "node:assert/strict";
import { test } from "node:test";

import { Backoff, backoffDelay } from "./backoff.ts";

test("full jitter spreads across the exponential window", () => {
	assert.equal(backoffDelay(0, { random: () => 0 }), 0);
	assert.equal(backoffDelay(0, { random: () => 0.5 }), 500);
	assert.equal(backoffDelay(1, { random: () => 0.5 }), 1_000);
	assert.equal(backoffDelay(5, { random: () => 0.5 }), 16_000);
});

test("the window is capped at one minute", () => {
	assert.equal(backoffDelay(20, { random: () => 0.999_999 }), 59_999);
	assert.ok(backoffDelay(60, { random: () => 1 }) <= 60_000);
});

test("a backoff advances and resets", () => {
	const backoff = new Backoff({ random: () => 0.5 });
	assert.equal(backoff.next(), 500);
	assert.equal(backoff.next(), 1_000);
	assert.equal(backoff.next(), 2_000);
	backoff.reset();
	assert.equal(backoff.next(), 500);
});
