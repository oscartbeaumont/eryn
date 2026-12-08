/**
 * Trigger tokens are bearer URLs: signed, scoped to one trigger, and never
 * mistakable for the embedded agent's short-lived MCP bearer.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { mintMcpToken, mintTriggerToken, readTriggerToken } from "./token.ts";

const env = { SESSION_SECRET: "trigger-test-secret" } as unknown as Env;

test("a trigger token round-trips its server and trigger", async () => {
	const token = await mintTriggerToken(env, "srv_1", "trg_1");

	assert.ok(token);
	assert.deepEqual(await readTriggerToken(env, token), { serverId: "srv_1", triggerId: "trg_1" });
});

test("the embedded agent token is not a trigger token", async () => {
	const token = await mintMcpToken(env, "srv_1");

	assert.ok(token);
	assert.equal(await readTriggerToken(env, token), undefined);
});

test("a tampered trigger token is refused", async () => {
	const token = await mintTriggerToken(env, "srv_1", "trg_1");

	assert.ok(token);
	const tampered = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");

	assert.equal(await readTriggerToken(env, tampered), undefined);
});
