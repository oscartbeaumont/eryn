import assert from "node:assert/strict";
import { test } from "node:test";

import { normaliseIdentity, normaliseNumber, sameNumber } from "./identity.ts";

test("a phone number is stored as a plus and its digits", () => {
	assert.equal(normaliseNumber("+1 (555) 010-4477"), "+15550104477");
	assert.equal(normaliseNumber("00 1 555 010 4477"), "+15550104477");
	assert.equal(normaliseNumber("5550104477"), "+5550104477");
});

test("a value that is not a phone number has no normalised form", () => {
	assert.equal(normaliseNumber("12345"), undefined);
	assert.equal(normaliseNumber("+1 555 010 4477 12345"), undefined);
	assert.equal(normaliseNumber("group:iMessage;+;chat123"), undefined);
});

test("the same number matches with or without formatting and a country code", () => {
	assert.equal(sameNumber("+1 555 010 4477", "5550104477"), true);
	assert.equal(sameNumber("+1 (555) 010-4477", "15550104477"), true);
	assert.equal(sameNumber("+1 555 010 4477", "+1 555 010 4478"), false);
	assert.equal(sameNumber("123456", "123456"), false);
});

test("a Discord identity only loses surrounding whitespace", () => {
	assert.equal(normaliseIdentity("discord", " 123456789012345678 "), "123456789012345678");
	assert.equal(normaliseIdentity("discord", "   "), undefined);
	assert.equal(normaliseIdentity("imessage", "+1 555 010 4477"), "+15550104477");
});
