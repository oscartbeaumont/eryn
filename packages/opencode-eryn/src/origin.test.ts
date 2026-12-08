import assert from "node:assert/strict";
import { test } from "node:test";

import { BUILD_ORIGIN, connectUrl, normaliseOrigin } from "./origin.ts";

test("an origin is normalised to scheme and host", () => {
	assert.equal(normaliseOrigin("https://eryn.example"), "https://eryn.example");
	assert.equal(normaliseOrigin("https://eryn.example/"), "https://eryn.example");
	assert.equal(normaliseOrigin("https://eryn.example/console/account"), "https://eryn.example");
	assert.equal(normaliseOrigin("  ws://localhost:8787  "), "http://localhost:8787");
	assert.equal(normaliseOrigin("wss://eryn.example"), "https://eryn.example");
});

test("a missing or unusable origin is undefined", () => {
	assert.equal(normaliseOrigin(undefined), undefined);
	assert.equal(normaliseOrigin(""), undefined);
	assert.equal(normaliseOrigin("   "), undefined);
	assert.equal(normaliseOrigin("not a url"), undefined);
	assert.equal(normaliseOrigin("ftp://eryn.example"), undefined);
});

test("the build origin starts empty when nothing replaced it", () => {
	assert.equal(BUILD_ORIGIN, "");
});

test("the connect url carries the user and machine", () => {
	assert.equal(
		connectUrl("https://eryn.example", "usr_1", "mch_1"),
		"wss://eryn.example/machines/connect?user=usr_1&machine=mch_1",
	);
	assert.equal(
		connectUrl("http://localhost:8787", "usr_1", "mch_1"),
		"ws://localhost:8787/machines/connect?user=usr_1&machine=mch_1",
	);
});
