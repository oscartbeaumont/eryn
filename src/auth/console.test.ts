import assert from "node:assert/strict";
import test from "node:test";

import { CONSOLE_ORIGIN, consoleAuthorizeUrl, pkceChallenge } from "./console.ts";

test("a PKCE challenge is a base64url SHA-256 digest", async () => {
	const verifier = "a".repeat(43);
	const challenge = await pkceChallenge(verifier);

	assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
	assert.notEqual(challenge, verifier);
});

test("the Console authorization URL carries PKCE and the required resource", () => {
	const url = new URL(
		consoleAuthorizeUrl({
			clientId: "client-id",
			redirectUri: "https://example.com/console/callback",
			state: "state-value",
			challenge: "challenge-value",
		}),
	);

	assert.equal(url.origin + url.pathname, CONSOLE_ORIGIN + "/oauth/authorize");
	assert.equal(url.searchParams.get("response_type"), "code");
	assert.equal(url.searchParams.get("client_id"), "client-id");
	assert.equal(url.searchParams.get("redirect_uri"), "https://example.com/console/callback");
	assert.equal(url.searchParams.get("state"), "state-value");
	assert.equal(url.searchParams.get("code_challenge"), "challenge-value");
	assert.equal(url.searchParams.get("code_challenge_method"), "S256");
	assert.equal(url.searchParams.get("resource"), CONSOLE_ORIGIN);
});
