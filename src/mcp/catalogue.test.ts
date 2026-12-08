import assert from "node:assert/strict";
import test from "node:test";

import type { McpLink } from "../core/schema.ts";
import { MCP_CATALOGUE, catalogueEntry } from "./catalogue.ts";
import { isHeaderName, linkHeaders, personalHeaders, probeCredentials } from "./credentials.ts";

function link(overrides: Partial<McpLink> = {}): McpLink {
	return {
		id: "mcp_test",
		name: "test",
		url: "https://example.com/mcp",
		scope: "shared",
		createdAt: 1,
		...overrides,
	};
}

function personal(token: string, accessToken?: string) {
	return { linkId: "mcp_test", userId: "usr_1", token, accessToken, createdAt: 1, updatedAt: 1 };
}

test("catalogue entries have unique ids and secure URLs", () => {
	const ids = new Set<string>();

	for (const entry of MCP_CATALOGUE) {
		assert.ok(!ids.has(entry.id), "duplicate catalogue id " + entry.id);
		ids.add(entry.id);
		assert.equal(new URL(entry.url).protocol, "https:");
		assert.match(entry.id, /^[a-z0-9-]+$/);
	}
});

test("a catalogue entry resolves by id", () => {
	assert.equal(catalogueEntry("linear")?.name, "Linear");
	assert.equal(catalogueEntry("missing"), undefined);
});

test("a token in Authorization is sent as a bearer", () => {
	assert.deepEqual(linkHeaders(link({ token: "secret" })), { Authorization: "Bearer secret" });
	assert.deepEqual(probeCredentials(link({ token: "secret" })), { token: "secret" });
});

test("a token in another header is sent as a plain value", () => {
	const custom = link({ token: "secret", header: "X-API-Key" });

	assert.deepEqual(linkHeaders(custom), { "X-API-Key": "secret" });
	assert.deepEqual(probeCredentials(custom), { headers: { "X-API-Key": "secret" } });
});

test("a header name is validated before it reaches a request", () => {
	assert.equal(isHeaderName("X-API-Key"), true);
	assert.equal(isHeaderName("__proto__"), false);
	assert.equal(isHeaderName("bad header"), false);
});

test("a stored prefix is respected", () => {
	assert.deepEqual(linkHeaders(link({ token: "secret", prefix: "Token " })), {
		Authorization: "Token secret",
	});
});

test("a personal OAuth access token is always a bearer", () => {
	assert.deepEqual(personalHeaders(link({ header: "X-API-Key" }), personal("", "access")), {
		Authorization: "Bearer access",
	});
});

test("a personal static token follows the link's header shape", () => {
	assert.deepEqual(personalHeaders(link(), personal("secret")), { Authorization: "Bearer secret" });
	assert.deepEqual(personalHeaders(link({ header: "X-API-Key" }), personal("secret")), { "X-API-Key": "secret" });
	assert.equal(personalHeaders(link(), personal("")), undefined);
});
