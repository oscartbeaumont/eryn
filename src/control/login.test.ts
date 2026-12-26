import assert from "node:assert/strict";
import { test } from "node:test";

import { CLOSED_LOGIN_ERROR, PRIVATE_LOGIN_ERROR, loginAllowed, loginError } from "./login.ts";

function env(values: { ERYN_CLOUD?: string; ADMIN_EMAIL?: string }): Env {
	return values as unknown as Env;
}

test("the hosted deployment takes no new accounts but lets existing ones sign in", () => {
	assert.equal(loginAllowed(env({ ERYN_CLOUD: "true" }), "new@example.com", false), false);
	assert.equal(loginAllowed(env({ ERYN_CLOUD: "true" }), "existing@example.com", true), true);
	assert.equal(loginError(env({ ERYN_CLOUD: "true" })), CLOSED_LOGIN_ERROR);
	assert.equal(loginError(env({})), PRIVATE_LOGIN_ERROR);
});

test("the admin address can sign in and claim a fresh self-hosted deployment", () => {
	assert.equal(loginAllowed(env({ ADMIN_EMAIL: " Owner@Example.com " }), "owner@example.com", false), true);
});

test("a non-admin account cannot sign in to a self-hosted deployment", () => {
	assert.equal(loginAllowed(env({ ADMIN_EMAIL: "owner@example.com" }), "member@example.com", true), false);
	assert.equal(loginAllowed(env({}), "member@example.com", true), false);
});

test("a stranger cannot sign in to a self-hosted deployment", () => {
	assert.equal(loginAllowed(env({}), "stranger@example.com", false), false);
	assert.equal(loginAllowed(env({ ADMIN_EMAIL: "owner@example.com" }), "stranger@example.com", false), false);
	assert.equal(loginAllowed(env({ ADMIN_EMAIL: "   " }), "stranger@example.com", false), false);
});
