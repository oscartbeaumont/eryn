/**
 * The host fetch is the only place a shared MCP credential is added and the
 * only server for a personal link. These tests drive it without a host, so the
 * matching rules and the personal error paths are pinned down.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import type { McpLink, PersonalCredential } from "../core/schema.ts";
import type { LinkStore } from "./links.ts";
import { PERSONAL_MCP_ORIGIN, createHostFetch, mcpConfigEntry } from "./host-fetch.ts";

const ORIGIN = "https://eryn.example.com";
const SERVER_ID = "srv_1";

function link(overrides: Partial<McpLink> = {}): McpLink {
	return {
		id: "mcp_1",
		name: "linear",
		title: "Linear",
		url: "https://mcp.example.com/mcp",
		scope: "shared",
		createdAt: 1,
		...overrides,
	};
}

function credential(linkId: string, overrides: Partial<PersonalCredential> = {}): PersonalCredential {
	return { linkId, userId: "usr_1", accessToken: "tok", createdAt: 1, updatedAt: 1, ...overrides };
}

function storeWith(links: readonly McpLink[], credentials: readonly PersonalCredential[] = []): LinkStore {
	const credentialsByKey = new Map(credentials.map((entry) => [entry.linkId + ":" + entry.userId, entry]));

	return {
		links: async () => [...links],
		getLink: async (id) => links.find((entry) => entry.id === id),
		putLink: async () => undefined,
		authAttempts: async () => [],
		putAuthAttempt: async () => undefined,
		removeAuthAttempt: async () => undefined,
		personal: async (linkId, userId) => credentialsByKey.get(linkId + ":" + userId),
		putPersonal: async (entry) => {
			credentialsByKey.set(entry.linkId + ":" + entry.userId, entry);
		},
		removePersonal: async (linkId, userId) => {
			credentialsByKey.delete(linkId + ":" + userId);
		},
		personals: async (linkId) => [...credentialsByKey.values()].filter((entry) => entry.linkId === linkId),
	};
}

function rpc(url: string, body: unknown): Request {
	return new Request(url, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
}

const noPrincipal = async () => undefined;

/** A fetch that fails when called with anything but an undefined receiver. */
function fetchWithoutReceiver(this: unknown, _input: RequestInfo | URL): Promise<Response> {
	assert.equal(this, undefined);

	return Promise.resolve(new Response("ok"));
}

test("a shared link has its header injected on a matching URL, query ignored", async () => {
	const shared = link({ token: "secret" });
	let seen: Request | undefined;
	const fetchStub: typeof fetch = async (input) => {
		seen = input instanceof Request ? input : new Request(input);

		return new Response("ok");
	};
	const hostFetch = createHostFetch({
		links: async () => [shared],
		store: storeWith([shared]),
		principalFor: noPrincipal,
		origin: ORIGIN,
		serverId: SERVER_ID,
		fetch: fetchStub,
	});

	const response = await hostFetch(
		rpc("https://mcp.example.com/mcp?elicitation_mode=native", { jsonrpc: "2.0", id: 1, method: "ping" }),
	);

	assert.equal(response.status, 200);
	assert.equal(seen?.headers.get("authorization"), "Bearer secret");
	assert.equal(new URL(seen?.url ?? "").searchParams.get("elicitation_mode"), "native");
});

test("a URL that does not match a link passes through untouched", async () => {
	const shared = link({ token: "secret" });
	let seen: Request | undefined;
	const fetchStub: typeof fetch = async (input) => {
		seen = input instanceof Request ? input : new Request(input);

		return new Response("hello");
	};
	const hostFetch = createHostFetch({
		links: async () => [shared],
		store: storeWith([shared]),
		principalFor: noPrincipal,
		origin: ORIGIN,
		serverId: SERVER_ID,
		fetch: fetchStub,
	});

	const response = await hostFetch(rpc("https://other.example.com/mcp", { hello: true }));

	assert.equal(await response.text(), "hello");
	assert.equal(seen?.headers.get("authorization"), null);
	assert.equal(await seen?.text(), JSON.stringify({ hello: true }));
});

test("a pass-through calls fetch without binding the context as its receiver", async () => {
	// workerd's global fetch throws an illegal-invocation error when called as a
	// method on another object, which made provider sign-in requests fail.
	const hostFetch = createHostFetch({
		links: async () => [],
		store: storeWith([]),
		principalFor: noPrincipal,
		origin: ORIGIN,
		serverId: SERVER_ID,
		fetch: fetchWithoutReceiver,
	});

	const response = await hostFetch("https://opencode.ai/console/auth/device/code");

	assert.equal(await response.text(), "ok");
});

test("a personal link answers initialize, tools/list, and ping locally", async () => {
	const personal = link({
		id: "mcp_personal",
		scope: "personal",
		url: "https://upstream.example.com/mcp",
		tools: [
			{
				name: "list_issues",
				description: "List issues",
				inputSchema: { type: "object", properties: { team: { type: "string" } } },
				readOnly: true,
			},
		],
	});
	const hostFetch = createHostFetch({
		links: async () => [personal],
		store: storeWith([personal]),
		principalFor: noPrincipal,
		origin: ORIGIN,
		serverId: SERVER_ID,
		fetch: async () => {
			throw new Error("a local personal call must not reach the network");
		},
	});
	const url = PERSONAL_MCP_ORIGIN + "/" + personal.id;

	const initialized = await hostFetch(
		rpc(url, {
			jsonrpc: "2.0",
			id: 1,
			method: "initialize",
			params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
		}),
	);
	const initBody: {
		result: { protocolVersion: string; capabilities: { tools: object }; serverInfo: { name: string } };
	} = await initialized.json();

	assert.equal(initBody.result.protocolVersion, "2025-06-18");
	assert.deepEqual(initBody.result.capabilities.tools, {});
	assert.equal(initBody.result.serverInfo.name, "linear");

	const listing = await hostFetch(rpc(url, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }));
	const listBody: {
		result: { tools: Array<{ name: string; inputSchema: { type: string }; annotations?: { readOnlyHint?: boolean } }> };
	} = await listing.json();

	assert.equal(listBody.result.tools[0]?.name, "list_issues");
	assert.equal(listBody.result.tools[0]?.inputSchema.type, "object");
	assert.equal(listBody.result.tools[0]?.annotations?.readOnlyHint, true);

	const ping = await hostFetch(rpc(url, { jsonrpc: "2.0", id: 3, method: "ping", params: {} }));
	const pingBody: { result: object } = await ping.json();

	assert.deepEqual(pingBody.result, {});
});

test("a notification is accepted with 202 and a batch answers each request", async () => {
	const personal = link({ id: "mcp_personal", scope: "personal" });
	const hostFetch = createHostFetch({
		links: async () => [personal],
		store: storeWith([personal]),
		principalFor: noPrincipal,
		origin: ORIGIN,
		serverId: SERVER_ID,
		fetch: async () => new Response("unused"),
	});
	const url = PERSONAL_MCP_ORIGIN + "/" + personal.id;

	const notified = await hostFetch(
		rpc(url, { jsonrpc: "2.0", method: "notifications/initialized" }),
	);

	assert.equal(notified.status, 202);

	const batched = await hostFetch(
		rpc(url, [
			{ jsonrpc: "2.0", id: 1, method: "ping", params: {} },
			{ jsonrpc: "2.0", method: "notifications/initialized" },
			{ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
		]),
	);
	const body: Array<{ id: number; result: object }> = await batched.json();

	assert.deepEqual(
		body.map((entry) => entry.id),
		[1, 2],
	);
});

function callRequest(linkId: string): Request {
	return rpc(PERSONAL_MCP_ORIGIN + "/" + linkId, {
		jsonrpc: "2.0",
		id: 1,
		method: "tools/call",
		params: { name: "list_issues", arguments: {}, _meta: { "ai.opencode/sessionID": "ses_1" } },
	});
}

type CallBody = { result: { isError: boolean; content: Array<{ text: string }> } };

test("a personal tool call from a speaker nobody can identify says so", async () => {
	const personal = link({ id: "mcp_personal", scope: "personal" });
	const hostFetch = createHostFetch({
		links: async () => [personal],
		store: storeWith([personal]),
		principalFor: async () => ({ name: "Ada" }),
		origin: ORIGIN,
		serverId: SERVER_ID,
		fetch: async () => new Response("unused"),
	});

	const body: CallBody = await (await hostFetch(callRequest(personal.id))).json();

	assert.equal(body.result.isError, true);
	assert.match(body.result.content[0]?.text ?? "", /Linear/);
});

test("a speaker with no account is asked to connect, and the call goes ahead once they have", async () => {
	const personal = link({ id: "mcp_personal", scope: "personal", url: "https://upstream.example.com/mcp" });
	const store = storeWith([personal]);
	const calls: Array<{ method: string; authorization: string | null }> = [];
	const requested: string[][] = [];
	const hostFetch = createHostFetch({
		links: async () => [personal],
		store,
		principalFor: async () => ({ name: "Ada", authorId: "42", identityKind: "discord", channel: "c1" }),
		requestConnection: async (request) => {
			requested.push([...request.subjects]);
			// The person signs in while the call waits.
			await store.putPersonal(credential(personal.id, { userId: "identity:discord:42", accessToken: "fresh" }));

			return "connected";
		},
		origin: ORIGIN,
		serverId: SERVER_ID,
		fetch: upstreamStub(calls),
	});

	const body: CallBody = await (await hostFetch(callRequest(personal.id))).json();

	assert.deepEqual(requested, [["identity:discord:42"]]);
	assert.equal(body.result.isError, false);
	assert.equal(calls.find((call) => call.method === "POST")?.authorization, "Bearer fresh");
});

test("a credential connected before the account existed moves onto the account", async () => {
	const personal = link({ id: "mcp_personal", scope: "personal", url: "https://upstream.example.com/mcp" });
	const store = storeWith([personal], [credential("mcp_personal", { userId: "identity:imessage:+15550104477" })]);
	const calls: Array<{ method: string; authorization: string | null }> = [];
	const hostFetch = createHostFetch({
		links: async () => [personal],
		store,
		principalFor: async () => ({ userId: "usr_1", name: "Ada", authorId: "+15550104477", identityKind: "imessage" }),
		requestConnection: async () => {
			throw new Error("an existing credential must not ask again");
		},
		origin: ORIGIN,
		serverId: SERVER_ID,
		fetch: upstreamStub(calls),
	});

	const body: CallBody = await (await hostFetch(callRequest(personal.id))).json();

	assert.equal(body.result.isError, false);
	assert.equal((await store.personal(personal.id, "usr_1"))?.accessToken, "tok");
	assert.equal(await store.personal(personal.id, "identity:imessage:+15550104477"), undefined);
});

test("a speaker who does not connect in time gets a message the agent can pass on", async () => {
	const personal = link({ id: "mcp_personal", scope: "personal" });
	const hostFetch = createHostFetch({
		links: async () => [personal],
		store: storeWith([personal]),
		principalFor: async () => ({ name: "Ada", authorId: "42", identityKind: "discord" }),
		requestConnection: async () => "timeout",
		origin: ORIGIN,
		serverId: SERVER_ID,
		fetch: async () => new Response("unused"),
	});

	const body: CallBody = await (await hostFetch(callRequest(personal.id))).json();

	assert.equal(body.result.isError, true);
	assert.match(body.result.content[0]?.text ?? "", /Ada did not connect their Linear account in time/);
});

test("a trigger's turn cannot wait, so it points the owner at the console", async () => {
	const personal = link({ id: "mcp_personal", scope: "personal" });
	const hostFetch = createHostFetch({
		links: async () => [personal],
		store: storeWith([personal]),
		principalFor: async () => ({ userId: "usr_1", name: "Nightly", authorId: "trigger:trg_1" }),
		requestConnection: async () => "unavailable",
		origin: ORIGIN,
		serverId: SERVER_ID,
		fetch: async () => new Response("unused"),
	});

	const body: CallBody = await (await hostFetch(callRequest(personal.id))).json();
	const text = body.result.content[0]?.text ?? "";

	assert.equal(body.result.isError, true);
	assert.match(text, /trigger runs as its owner/);
	assert.ok(text.includes(ORIGIN + "/console/servers/" + SERVER_ID + "/mcp/" + personal.id));
});

test("a personal tool call without a credential points at the server's page", async () => {
	const personal = link({ id: "mcp_personal", scope: "personal" });
	const hostFetch = createHostFetch({
		links: async () => [personal],
		store: storeWith([personal]),
		principalFor: async () => ({ userId: "usr_1", name: "Ada" }),
		origin: ORIGIN,
		serverId: SERVER_ID,
		fetch: async () => new Response("unused"),
	});

	const response = await hostFetch(
		rpc(PERSONAL_MCP_ORIGIN + "/" + personal.id, {
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: { name: "list_issues", arguments: {}, _meta: { "ai.opencode/sessionID": "ses_1" } },
		}),
	);
	const body: { result: { isError: boolean; content: Array<{ text: string }> } } = await response.json();
	const text = body.result.content[0]?.text ?? "";

	assert.equal(body.result.isError, true);
	assert.ok(text.includes(ORIGIN + "/console/servers/" + SERVER_ID + "/mcp/" + personal.id));
});

/** A tiny upstream MCP server: enough of the protocol for one tool call. */
function upstreamStub(calls: Array<{ method: string; authorization: string | null }>): typeof fetch {
	return async (input, init) => {
		const request = new Request(input, init);

		calls.push({ method: request.method, authorization: request.headers.get("authorization") });

		if (request.method !== "POST") return new Response(null, { status: 405 });

		const body: unknown = await request.json();
		const message = body as { id?: number; method?: string };

		if (message.method === "initialize") {
			return Response.json({
				jsonrpc: "2.0",
				id: message.id,
				result: {
					protocolVersion: "2025-06-18",
					capabilities: { tools: {} },
					serverInfo: { name: "upstream", version: "1" },
				},
			});
		}

		if (message.method === "tools/call") {
			return Response.json({
				jsonrpc: "2.0",
				id: message.id,
				result: { content: [{ type: "text", text: "hello from upstream" }], isError: false },
			});
		}

		return new Response(null, { status: 202 });
	};
}

test("a personal tool call with a credential forwards with that user's token", async () => {
	const personal = link({ id: "mcp_personal", scope: "personal", url: "https://upstream.example.com/mcp" });
	const calls: Array<{ method: string; authorization: string | null }> = [];
	const hostFetch = createHostFetch({
		links: async () => [personal],
		store: storeWith([personal], [credential(personal.id)]),
		principalFor: async () => ({ userId: "usr_1", name: "Ada" }),
		origin: ORIGIN,
		serverId: SERVER_ID,
		fetch: upstreamStub(calls),
	});

	const response = await hostFetch(
		rpc(PERSONAL_MCP_ORIGIN + "/" + personal.id, {
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: { name: "list_issues", arguments: { team: "eng" }, _meta: { "ai.opencode/sessionID": "ses_1" } },
		}),
	);
	const body: { result: { isError: boolean; content: Array<{ text: string }> } } = await response.json();

	assert.equal(body.result.isError, false);
	assert.equal(body.result.content[0]?.text, "hello from upstream");
	assert.equal(calls.find((call) => call.method === "POST")?.authorization, "Bearer tok");
});

test("a config entry names the real URL for shared and the personal origin for personal", () => {
	assert.equal(mcpConfigEntry(link()).url, "https://mcp.example.com/mcp");
	assert.equal(
		mcpConfigEntry(link({ id: "mcp_personal", scope: "personal" })).url,
		PERSONAL_MCP_ORIGIN + "/mcp_personal",
	);
});
