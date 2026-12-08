/**
 * The personal half of the link rules: one user's credential is stored and
 * refreshed separately from the link's own, so a shared token can never stand
 * in for it.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import type { McpLink, PersonalCredential } from "../core/schema.ts";
import type { PendingMcpAuth } from "./types.ts";
import { refreshPersonal } from "./links.ts";
import type { LinkStore } from "./links.ts";

function store(links: McpLink[], credentials: PersonalCredential[]): LinkStore {
	const byKey = new Map(credentials.map((entry) => [entry.linkId + ":" + entry.userId, entry]));

	return {
		links: async () => links,
		getLink: async (id) => links.find((entry) => entry.id === id),
		putLink: async () => undefined,
		authAttempts: async () => [] as PendingMcpAuth[],
		putAuthAttempt: async () => undefined,
		removeAuthAttempt: async () => undefined,
		personal: async (linkId, userId) => byKey.get(linkId + ":" + userId),
		putPersonal: async (entry) => {
			byKey.set(entry.linkId + ":" + entry.userId, entry);
		},
		removePersonal: async (linkId, userId) => {
			byKey.delete(linkId + ":" + userId);
		},
		personals: async (linkId) => [...byKey.values()].filter((entry) => entry.linkId === linkId),
	};
}

const link: McpLink = {
	id: "mcp_personal",
	name: "linear",
	url: "https://mcp.linear.app/mcp",
	scope: "personal",
	createdAt: 1,
};

function credential(overrides: Partial<PersonalCredential> = {}): PersonalCredential {
	return {
		linkId: link.id,
		userId: "usr_1",
		accessToken: "old",
		oauth: {
			clientId: "client_1",
			clientSecret: "shh",
			tokenEndpoint: "https://auth.example.com/token",
			refreshToken: "refresh_1",
			expiresAt: Date.now() - 1,
		},
		createdAt: 1,
		updatedAt: 1,
		...overrides,
	};
}

test("a personal token near expiry is refreshed and written back", async () => {
	const original = globalThis.fetch;
	const requests: Request[] = [];

	globalThis.fetch = async (input, init) => {
		requests.push(new Request(input, init));

		return Response.json({
			access_token: "new",
			token_type: "Bearer",
			expires_in: 3600,
			refresh_token: "refresh_2",
		});
	};

	try {
		const current = credential();
		const links = store([link], [current]);
		const next = await refreshPersonal(links, link, current);

		assert.equal(next.accessToken, "new");
		assert.equal(next.oauth?.refreshToken, "refresh_2");
		assert.ok(next.oauth !== undefined && next.oauth.expiresAt > Date.now());

		const stored = await links.personal(link.id, "usr_1");

		assert.equal(stored?.accessToken, "new");
		assert.equal(stored?.createdAt, 1);
		assert.ok((stored?.updatedAt ?? 0) > 0);
		assert.equal(requests.length, 1);
	} finally {
		globalThis.fetch = original;
	}
});

test("a personal token well inside its life is left alone", async () => {
	const original = globalThis.fetch;
	let calls = 0;

	globalThis.fetch = async () => {
		calls += 1;

		return Response.json({ access_token: "unexpected" });
	};

	try {
		const current = credential({
			oauth: {
				clientId: "client_1",
				tokenEndpoint: "https://auth.example.com/token",
				refreshToken: "refresh_1",
				expiresAt: Date.now() + 3_600_000,
			},
		});
		const next = await refreshPersonal(store([link], [current]), link, current);

		assert.equal(next, current);
		assert.equal(calls, 0);
	} finally {
		globalThis.fetch = original;
	}
});

test("a personal credential whose user disconnected is not resurrected", async () => {
	const original = globalThis.fetch;

	globalThis.fetch = async () => Response.json({ access_token: "new", token_type: "Bearer", expires_in: 3600 });

	try {
		const current = credential();
		const next = await refreshPersonal(store([link], []), link, current);

		assert.equal(next, current);
	} finally {
		globalThis.fetch = original;
	}
});
