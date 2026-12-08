/**
 * Signing in with OpenCode Console.
 *
 * Console exposes an OAuth 2.0 authorization server for its own MCP server. It
 * is not OIDC: there is no userinfo endpoint and no ID token, so identity comes
 * from `/console/api/user` after the code exchange. Registration is dynamic and
 * the client is public, which is why no deployment secret is involved.
 *
 * The grant is broad ("act as you"), so the access token is revoked as soon as
 * the identity has been read and is never stored.
 */

import { Schema } from "effect";

import { log } from "../config.ts";
import { base64url, randomToken } from "../crypto.ts";
import { botError } from "../errors.ts";

/** The Console authorization server, and the resource its tokens are for. */
export const CONSOLE_ORIGIN = "https://opencode.ai/console";

const AUTHORIZE = CONSOLE_ORIGIN + "/oauth/authorize";

const TOKEN = CONSOLE_ORIGIN + "/auth/oauth/token";

const REGISTER = CONSOLE_ORIGIN + "/auth/oauth/register";

const REVOKE = CONSOLE_ORIGIN + "/auth/oauth/revoke";

const USER = CONSOLE_ORIGIN + "/api/user";

/** Where Console sends the browser back. Registered dynamically per origin. */
export const CONSOLE_CALLBACK_PATH = "/console/callback";

/** The browser starts here. */
export const CONSOLE_START_PATH = "/login/console";

const TIMEOUT_MS = 15_000;

const ClientSchema = Schema.Struct({ client_id: Schema.String });

const TokenSchema = Schema.Struct({
	access_token: Schema.String,
	token_type: Schema.optional(Schema.String),
	expires_in: Schema.optional(Schema.Finite),
	refresh_token: Schema.optional(Schema.String),
	scope: Schema.optional(Schema.String),
});

const IdentitySchema = Schema.Struct({ id: Schema.String, email: Schema.String });

export interface ConsoleIdentity {
	readonly id: string;
	readonly email: string;
}

/** The S256 PKCE challenge for a verifier. */
export async function pkceChallenge(verifier: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));

	return base64url(new Uint8Array(digest));
}

/**
 * Register a public client for this deployment's callback. Console issues a new
 * client each time; the caller caches the id beside the origin.
 */
export async function registerConsoleClient(redirectUri: string): Promise<{ clientId: string; redirectUri: string }> {
	const response = await fetch(REGISTER, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			client_name: "Eryn",
			redirect_uris: [redirectUri],
			token_endpoint_auth_method: "none",
			grant_types: ["authorization_code", "refresh_token"],
			response_types: ["code"],
		}),
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	const client = Schema.decodeUnknownOption(ClientSchema)(await response.json().catch(() => undefined));

	if (!response.ok || client._tag !== "Some") {
		log("auth", `OpenCode Console client registration failed: HTTP ${response.status}`);
		throw botError("OpenCode Console sign-in is not available right now.");
	}

	return { clientId: client.value.client_id, redirectUri };
}

/** The Console consent screen for a started login. */
export function consoleAuthorizeUrl(input: {
	readonly clientId: string;
	readonly redirectUri: string;
	readonly state: string;
	readonly challenge: string;
}): string {
	const params = new URLSearchParams({
		response_type: "code",
		client_id: input.clientId,
		redirect_uri: input.redirectUri,
		state: input.state,
		code_challenge: input.challenge,
		code_challenge_method: "S256",
		// Console rejects an authorization request that names no resource.
		resource: CONSOLE_ORIGIN,
	});

	return AUTHORIZE + "?" + params.toString();
}

/** A fresh verifier and its challenge, plus the state that ties the callback. */
export function consoleLoginAttempt() {
	return { verifier: randomToken(32), state: randomToken(24) };
}

/** Exchange the code, then read the identity the grant belongs to. */
export async function exchangeConsoleCode(input: {
	readonly clientId: string;
	readonly redirectUri: string;
	readonly code: string;
	readonly verifier: string;
}): Promise<{ identity: ConsoleIdentity; accessToken: string }> {
	const response = await fetch(TOKEN, {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "authorization_code",
			client_id: input.clientId,
			redirect_uri: input.redirectUri,
			code: input.code,
			code_verifier: input.verifier,
			resource: CONSOLE_ORIGIN,
		}),
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	const token = Schema.decodeUnknownOption(TokenSchema)(await response.json().catch(() => undefined));

	if (!response.ok || token._tag !== "Some") {
		log("auth", `OpenCode Console token exchange failed: HTTP ${response.status}`);
		throw botError("OpenCode Console did not accept the sign-in. Try again.");
	}

	const me = await fetch(USER, {
		headers: { authorization: "Bearer " + token.value.access_token },
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	const identity = Schema.decodeUnknownOption(IdentitySchema)(await me.json().catch(() => undefined));

	if (!me.ok || identity._tag !== "Some") {
		log("auth", `OpenCode Console identity lookup failed: HTTP ${me.status}`);
		throw botError("OpenCode Console did not say who you are. Try again.");
	}

	return { identity: identity.value, accessToken: token.value.access_token };
}

/** Throw away the grant once the identity is known. Never fails the login. */
export async function revokeConsoleToken(clientId: string, token: string): Promise<void> {
	try {
		const response = await fetch(REVOKE, {
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ token, client_id: clientId, token_type_hint: "access_token" }),
			signal: AbortSignal.timeout(5_000),
		});

		if (!response.ok) log("auth", `OpenCode Console token revocation returned HTTP ${response.status}`);
	} catch (error) {
		log("auth", "OpenCode Console token revocation failed: " + String(error));
	}
}
