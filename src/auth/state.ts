/**
 * The state a Discord OAuth round trip carries.
 *
 * The browser sends this value back untouched, so it is signed: what it says is
 * what the flow started, not what a page could put into a URL. It lives in
 * `auth` rather than the Discord module because it is only proof that a sign-in
 * started and what it was for.
 */

import { Schema } from "effect";

import { sign, verify } from "../crypto.ts";

/**
 * Why a Discord sign-in started.
 *
 * A guild connection adds the bot and names the server it was started for. An
 * identity link only proves which Discord user signed in, so it carries no
 * server.
 */
export const OAuthStateSchema = Schema.Union([
	Schema.Struct({
		purpose: Schema.Literal("guild"),
		serverId: Schema.String,
		userId: Schema.String,
		expiresAt: Schema.Finite,
	}),
	Schema.Struct({
		purpose: Schema.Literal("identify"),
		userId: Schema.String,
		expiresAt: Schema.Finite,
	}),
]);

export type OAuthState = typeof OAuthStateSchema.Type;

/** Sign one started sign-in into the `state` parameter Discord echoes back. */
export async function signState(state: OAuthState, secret: string): Promise<string> {
	return await sign(state, secret);
}

/** The start a callback belongs to, or undefined when it is forged, malformed, or expired. */
export async function readSignedState(
	token: string | null | undefined,
	secret: string,
): Promise<OAuthState | undefined> {
	const payload = await verify<unknown>(token ?? undefined, secret);
	const decoded = Schema.decodeUnknownOption(OAuthStateSchema)(payload);

	if (decoded._tag !== "Some" || decoded.value.expiresAt < Date.now()) return undefined;

	return decoded.value;
}
