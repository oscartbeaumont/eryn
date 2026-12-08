/**
 * The trigger endpoint's protocol surface: discovery and errors, without a
 * Durable Object behind it. Tool execution is covered through the Server and
 * Agent paths, which need a host.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { handleTriggerMcp } from "./trigger.ts";

const options = {
	env: {} as Env,
	origin: "https://eryn.example.com",
	serverId: "srv_1",
	triggerId: "trg_1",
	ctx: { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext,
};

function post(body: unknown): Request {
	return new Request("https://eryn.example.com/mcp/trigger/token", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
}

test("initialize negotiates the requested protocol and advertises tools", async () => {
	const response = await handleTriggerMcp(
		options,
		post({
			jsonrpc: "2.0",
			id: 1,
			method: "initialize",
			params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
		}),
	);
	const body: {
		result: { protocolVersion: string; capabilities: { tools: unknown }; serverInfo: { name: string } };
	} = await response.json();

	assert.equal(response.status, 200);
	assert.equal(body.result.protocolVersion, "2025-06-18");
	assert.deepEqual(body.result.capabilities.tools, {});
	assert.equal(body.result.serverInfo.name, "eryn-trigger");
});

test("tools/list exposes prompt and read_reply with Effect AI input schemas", async () => {
	const response = await handleTriggerMcp(
		options,
		post({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
	);
	const body: {
		result: { tools: Array<{ name: string; inputSchema: { type: string; properties?: object } }> };
	} = await response.json();

	assert.deepEqual(
		body.result.tools.map((tool) => tool.name),
		["prompt", "read_reply"],
	);
	assert.equal(body.result.tools[0]?.inputSchema.type, "object");
	assert.ok(body.result.tools[0]?.inputSchema.properties);
});

test("a notification is accepted without a JSON-RPC response", async () => {
	const response = await handleTriggerMcp(
		options,
		post({ jsonrpc: "2.0", method: "notifications/initialized" }),
	);

	assert.equal(response.status, 202);
	assert.equal(await response.text(), "");
});

test("an unknown tool is an invalid-params error", async () => {
	const response = await handleTriggerMcp(
		options,
		post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "nope", arguments: {} } }),
	);
	const body: { error: { code: number; message: string } } = await response.json();

	assert.equal(body.error.code, -32602);
	assert.match(body.error.message, /Unknown tool/);
});
