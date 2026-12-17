/**
 * The return cookie brings someone back to a link page after they sign in.
 * It must only ever lead to a link page on this site.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { returnPath } from "./link.ts";

function withCookie(value: string): Request {
	return new Request("https://eryn.example.com/verify", { headers: { cookie: "other=1; eryn_return=" + value } });
}

test("a link page is remembered across sign-in", () => {
	const path = "/link/abcdefghijklmnopqrstuvwx";

	assert.equal(returnPath(withCookie(encodeURIComponent(path))), path);
});

test("anything but a link page on this site is ignored", () => {
	assert.equal(returnPath(withCookie(encodeURIComponent("https://evil.example.com/link/abcdefghijklmnop"))), undefined);
	assert.equal(returnPath(withCookie(encodeURIComponent("//evil.example.com"))), undefined);
	assert.equal(returnPath(withCookie(encodeURIComponent("/console/servers"))), undefined);
	assert.equal(returnPath(withCookie(encodeURIComponent("/link/../console"))), undefined);
	assert.equal(returnPath(withCookie("%E0%A4%A")), undefined);
	assert.equal(returnPath(new Request("https://eryn.example.com/verify")), undefined);
});