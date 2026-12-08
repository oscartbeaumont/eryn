/**
 * Signing in with OpenCode Console.
 *
 * Console exposes an OAuth 2.0 authorization server for its own tooling. It is
 * not OIDC, and its dynamic registration only permits a loopback redirect for a
 * native client, so a hosted page cannot use the authorization-code flow.
 * Instead this uses the device flow, which OpenCode's own CLI already uses:
 * request a user code, send the browser to Console to approve it, then poll for
 * the token.
 *
 * The grant is broad ("act as you"), so both tokens are revoked as soon as the
 * identity has been read and are never stored.
 */

import { Schema } from "effect";

import { log } from "../config.ts";
import { base64url } from "../crypto.ts";
import { botError } from "../errors.ts";

/** The Console authorization server. */
export const CONSOLE_ORIGIN = "https://opencode.ai/console";

const DEVICE_CODE = CONSOLE_ORIGIN + "/auth/device/code";

const DEVICE_TOKEN = CONSOLE_ORIGIN + "/auth/device/token";

const REGISTER = CONSOLE_ORIGIN + "/auth/oauth/register";

const REVOKE = CONSOLE_ORIGIN + "/auth/oauth/revoke";

const USER = CONSOLE_ORIGIN + "/api/user";

const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";

/** The browser starts here. */
export const CONSOLE_START_PATH = "/login/console";

/** The page that polls while the person approves the code. */
export const CONSOLE_WAIT_PATH = "/login/console/wait";

/**
 * Dynamic registration only accepts a loopback redirect for a native client.
 * The device flow never uses it; it exists so Console can name the client.
 */
const LOOPBACK_REDIRECT = "http://127.0.0.1:1/console/callback";

const TIMEOUT_MS = 15_000;

const ClientSchema = Schema.Struct({ client_id: Schema.String });

const DeviceCodeSchema = Schema.Struct({
	device_code: Schema.String,
	user_code: Schema.String,
	verification_uri: Schema.String,
	verification_uri_complete: Schema.String,
	expires_in: Schema.Finite,
	interval: Schema.Finite,
});

const TokenSchema = Schema.Struct({
	access_token: Schema.String,
	refresh_token: Schema.optional(Schema.String),
	expires_in: Schema.optional(Schema.Finite),
	org_id: Schema.optional(Schema.NullOr(Schema.String)),
});

const IdentitySchema = Schema.Struct({ id: Schema.String, email: Schema.String });

/** A token endpoint refusal, which the device flow expects while it polls. */
const ErrorSchema = Schema.Struct({ error: Schema.String, error_description: Schema.optional(Schema.String) });

export interface ConsoleIdentity {
	readonly id: string;
	readonly email: string;
}

/**
 * Only trust a verification link that stays on Console. The response comes over
 * TLS, but a link rendered into a page deserves its own check.
 */
export function safeVerificationUrl(value: string): string | undefined {
	// Console returns a path such as "/console/device"; accept that or the
	// absolute form, and nothing else.
	if (!value.startsWith("/console/") && !value.startsWith(CONSOLE_ORIGIN + "/")) return undefined;

	try {
		const url = new URL(value, CONSOLE_ORIGIN + "/");

		if (url.protocol !== "https:" || url.hostname !== "opencode.ai") return undefined;
		if (!url.pathname.startsWith("/console/")) return undefined;

		return url.toString();
	} catch {
		return undefined;
	}
}

/** Register the public native client this deployment uses, once. */
export async function registerConsoleClient(): Promise<string> {
	const response = await fetch(REGISTER, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			client_name: "Eryn",
			redirect_uris: [LOOPBACK_REDIRECT],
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

	return client.value.client_id;
}

/** Ask for a user code and the link that approves it. */
export async function requestConsoleDeviceCode(clientId: string): Promise<{
	deviceCode: string;
	userCode: string;
	verificationUrl: string;
	expiresAt: number;
	interval: number;
}> {
	const response = await fetch(DEVICE_CODE, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ client_id: clientId, supports_org_scope: true }),
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	const device = Schema.decodeUnknownOption(DeviceCodeSchema)(await response.json().catch(() => undefined));

	if (!response.ok || device._tag !== "Some") {
		log("auth", `OpenCode Console device code request failed: HTTP ${response.status}`);
		throw botError("OpenCode Console sign-in is not available right now.");
	}

	const verificationUrl = safeVerificationUrl(device.value.verification_uri_complete);

	if (!verificationUrl) {
		log("auth", "OpenCode Console returned an unrecognised verification URL");
		throw botError("OpenCode Console sign-in is not available right now.");
	}

	return {
		deviceCode: device.value.device_code,
		userCode: device.value.user_code,
		verificationUrl,
		expiresAt: Date.now() + device.value.expires_in * 1_000,
		interval: Math.max(5, Math.ceil(device.value.interval)),
	};
}

export type ConsolePoll =
	| { readonly status: "pending" }
	| { readonly status: "complete"; readonly accessToken: string; readonly refreshToken?: string }
	| { readonly status: "failed"; readonly message: string };

/** Poll once for the token the person approved, if they have. */
export async function pollConsoleDeviceToken(clientId: string, deviceCode: string): Promise<ConsolePoll> {
	const response = await fetch(DEVICE_TOKEN, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ grant_type: DEVICE_GRANT, device_code: deviceCode, client_id: clientId }),
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	const body: unknown = await response.json().catch(() => undefined);

	if (body && typeof body === "object" && "error" in body) {
		const error = Schema.decodeUnknownOption(ErrorSchema)(body);

		if (error._tag === "Some") {
			if (error.value.error === "authorization_pending" || error.value.error === "slow_down") {
				return { status: "pending" };
			}

			return {
				status: "failed",
				message:
					error.value.error === "access_denied"
						? "OpenCode Console sign-in was denied."
						: "OpenCode Console sign-in expired. Start again.",
			};
		}
	}

	const token = Schema.decodeUnknownOption(TokenSchema)(body);

	if (!response.ok || token._tag !== "Some") {
		log("auth", `OpenCode Console device token failed: HTTP ${response.status}`);
		return { status: "failed", message: "OpenCode Console did not accept the sign-in. Try again." };
	}

	return { status: "complete", accessToken: token.value.access_token, refreshToken: token.value.refresh_token };
}

/** Read the identity the grant belongs to. */
export async function fetchConsoleIdentity(accessToken: string): Promise<ConsoleIdentity> {
	const response = await fetch(USER, {
		headers: { authorization: "Bearer " + accessToken },
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	const identity = Schema.decodeUnknownOption(IdentitySchema)(await response.json().catch(() => undefined));

	if (!response.ok || identity._tag !== "Some") {
		log("auth", `OpenCode Console identity lookup failed: HTTP ${response.status}`);
		throw botError("OpenCode Console did not say who you are. Try again.");
	}

	return identity.value;
}

/** Throw away the grant once the identity is known. Never fails the login. */
export async function revokeConsoleToken(clientId: string, token: string, hint = "access_token"): Promise<void> {
	try {
		const response = await fetch(REVOKE, {
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ token, client_id: clientId, token_type_hint: hint }),
			signal: AbortSignal.timeout(5_000),
		});

		if (!response.ok) log("auth", `OpenCode Console token revocation returned HTTP ${response.status}`);
	} catch (error) {
		log("auth", "OpenCode Console token revocation failed: " + String(error));
	}
}

/** A fresh, unguessable key for one started device login. */
export function consoleLoginAttempt(): string {
	return base64url(crypto.getRandomValues(new Uint8Array(24)));
}
