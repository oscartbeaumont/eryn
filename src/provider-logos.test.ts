import assert from "node:assert/strict";
import { test } from "node:test";

import { isProviderLogoRequest, providerLogoPath, providerLogoResponse } from "./provider-logos.ts";

test("provider logo paths are fixed and sanitised", () => {
	assert.equal(providerLogoPath("openai"), "/api/provider-logos/openai.svg");
	assert.equal(isProviderLogoRequest("/api/provider-logos/openai.svg"), true);
	assert.equal(isProviderLogoRequest("/api/provider-logos/../secret.svg"), true);
});

test("an invalid provider id is rejected", async () => {
	const response = await providerLogoResponse(new Request("https://eryn.example.com/api/provider-logos/..%2Fsecret.svg"));

	assert.equal(response.status, 404);
});

test("a missing logo falls back to the generic key mark", async () => {
	const original = globalThis.fetch;
	globalThis.fetch = async () => new Response("not found", { status: 404 });

	try {
		const response = await providerLogoResponse(new Request("https://eryn.example.com" + providerLogoPath("not-a-provider")));

		assert.equal(response.status, 200);
		assert.match(response.headers.get("content-type") ?? "", /image\/svg\+xml/);
		assert.match(await response.text(), /<svg/);
	} finally {
		globalThis.fetch = original;
	}
});

test("a provider logo comes from the models.dev index", async () => {
	const original = globalThis.fetch;
	let requested = "";
	globalThis.fetch = async (input) => {
		requested = String(input);

		return new Response('<svg viewBox="0 0 24 24"><path d="M0 0h24v24Z"/></svg>', { status: 200 });
	};

	try {
		const response = await providerLogoResponse(new Request("https://eryn.example.com" + providerLogoPath("openai")));

		assert.equal(response.status, 200);
		assert.equal(requested, "https://models.opencode.ai/logos/openai.svg");
		assert.match(await response.text(), /M0 0h24v24Z/);
	} finally {
		globalThis.fetch = original;
	}
});
