/**
 * The connect broker holds a personal tool call open while someone signs in.
 * These tests pin down when it asks, what it waits for, and how a wait ends.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import type { McpLink } from "../core/schema.ts";
import type { ConnectionRequest } from "../mcp/host-fetch.ts";
import { ConnectBroker } from "./connect.ts";

const LINK: McpLink = { id: "mcp_1", name: "linear", url: "https://mcp.example.com/mcp", scope: "personal", createdAt: 1 };

function request(overrides: Partial<ConnectionRequest> = {}): ConnectionRequest {
	return {
		sessionID: "ses_1",
		link: LINK,
		principal: { name: "Ada", authorId: "42", identityKind: "discord", channel: "c1" },
		subjects: ["identity:discord:42"],
		...overrides,
	};
}

/** Let the broker run up to its wait. */
async function settle(): Promise<void> {
	for (let index = 0; index < 5; index++) await Promise.resolve();
}

test("parallel calls for one link share a single prompt and all go ahead", async () => {
	let prompts = 0;
	const broker = new ConnectBroker({
		prompt: async () => {
			prompts += 1;

			return true;
		},
	});
	const first = broker.request(request());
	const second = broker.request(request());

	await settle();
	broker.connected(LINK.id, "identity:discord:42");

	assert.deepEqual(await Promise.all([first, second]), ["connected", "connected"]);
	assert.equal(prompts, 1);
	assert.equal(broker.waiting(LINK.id), false);
});

test("another person's credential does not release the wait", async () => {
	const broker = new ConnectBroker({ prompt: async () => true, timeoutMs: 20 });
	const outcome = broker.request(request());

	await settle();
	broker.connected(LINK.id, "identity:discord:99");

	assert.equal(await outcome, "timeout");
});

test("a speaker who cannot be asked is unavailable at once", async () => {
	const broker = new ConnectBroker({ prompt: async () => false });

	assert.equal(await broker.request(request()), "unavailable");
	assert.equal(broker.waiting(LINK.id), false);
});

test("a prompt that fails counts as unavailable, not a hang", async () => {
	const broker = new ConnectBroker({
		prompt: async () => {
			throw new Error("surface down");
		},
	});

	assert.equal(await broker.request(request()), "unavailable");
});

test("stopping the turn ends the wait", async () => {
	const broker = new ConnectBroker({ prompt: async () => true });
	const controller = new AbortController();
	const outcome = broker.request(request({ signal: controller.signal }));

	await settle();
	controller.abort();

	assert.equal(await outcome, "cancelled");
	broker.close();
});

test("removing a session cancels only its waits", async () => {
	const broker = new ConnectBroker({ prompt: async () => true });
	const mine = broker.request(request());
	const theirs = broker.request(request({ sessionID: "ses_2" }));

	await settle();
	broker.cancelSession("ses_1");
	broker.connected(LINK.id, "identity:discord:42");

	assert.equal(await mine, "cancelled");
	assert.equal(await theirs, "connected");
});
