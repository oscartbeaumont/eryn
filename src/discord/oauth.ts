/**
 * Signing in with Discord.
 *
 * Eryn accounts sign in by email, so the web app has no Discord identity and a
 * guild picked on a settings page proves nothing. Instead the browser goes to
 * Discord's own screen, which lists only the guilds the person can manage, and
 * Discord sends the browser back with a code. Exchanging the code
 * server-to-server yields the guild Discord authorized and the person who
 * authorized it, so both come from Discord, not from anything the browser could
 * edit.
 *
 * The same flow with the `identify` scope only proves which Discord user is
 * signed in. It adds no bot and asks for no permission, so it is safe to use
 * when linking an identity to a console account.
 */

import { Schema } from "effect";

import { readSignedState, signState } from "../auth/state.ts";
import type { OAuthState } from "../auth/state.ts";
import { optional, sessionSecret } from "../config.ts";
import { botError } from "../errors.ts";
import { BOT_PERMISSIONS } from "../public.ts";
import { applicationId } from "./application.ts";

const API = "https://discord.com/api/v10";

/** Where Discord sends the browser back. Register it in the developer portal. */
export const DISCORD_CALLBACK_PATH = "/discord/callback";

/** How long a started sign-in stays valid. */
const STATE_TTL_MS = 10 * 60_000;

const TokenSchema = Schema.Struct({
	access_token: Schema.String,
	guild: Schema.optional(Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.optional(Schema.String) }))),
});

const UserSchema = Schema.Struct({
	id: Schema.String,
	username: Schema.optional(Schema.String),
	global_name: Schema.optional(Schema.NullOr(Schema.String)),
});

export type { OAuthState };

/** What a guild sign-in proved: the guild Discord added the bot to, and who did. */
export interface DiscordConnection {
	readonly guildId: string;
	readonly guildName?: string;
	/** The Discord user who authorized the bot: the server's Discord owner. */
	readonly userId: string;
	/** Their Discord name, for display. */
	readonly username?: string;
}

interface DiscordIdentity {
	readonly id: string;
	readonly username?: string;
}

function secrets(env: Env) {
	const session = sessionSecret(env);
	const client = optional(env, "DISCORD_CLIENT_SECRET");

	if (!session || !client) throw botError("Discord sign-in is not configured. Set DISCORD_CLIENT_SECRET.");

	return { session, client };
}

/** The Discord screen that adds the bot to a guild the person manages. */
export async function authorizeUrl(env: Env, origin: string, serverId: string, userId: string): Promise<string> {
	const state = await signState(
		{ purpose: "guild", serverId, userId, expiresAt: Date.now() + STATE_TTL_MS },
		secrets(env).session,
	);
	const params = new URLSearchParams({
		client_id: await applicationId(env),
		scope: "bot applications.commands identify",
		permissions: BOT_PERMISSIONS.toString(),
		response_type: "code",
		redirect_uri: origin + DISCORD_CALLBACK_PATH,
		state,
	});

	return "https://discord.com/oauth2/authorize?" + params.toString();
}

/** The Discord screen that only proves which person is signed in. */
export async function identifyUrl(env: Env, origin: string, userId: string): Promise<string> {
	const state = await signState({ purpose: "identify", userId, expiresAt: Date.now() + STATE_TTL_MS }, secrets(env).session);
	const params = new URLSearchParams({
		client_id: await applicationId(env),
		scope: "identify",
		response_type: "code",
		redirect_uri: origin + DISCORD_CALLBACK_PATH,
		state,
	});

	return "https://discord.com/oauth2/authorize?" + params.toString();
}

/** The start a returning browser belongs to. */
export async function readState(env: Env, state: string | null): Promise<OAuthState | undefined> {
	return await readSignedState(state, secrets(env).session);
}

interface Tokens {
	readonly accessToken: string;
	readonly guild?: { readonly id: string; readonly name?: string };
}

/** Exchange a callback code for its token, and the guild when the flow added one. */
async function tokens(env: Env, origin: string, code: string): Promise<Tokens> {
	const response = await fetch(API + "/oauth2/token", {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: await applicationId(env),
			client_secret: secrets(env).client,
			grant_type: "authorization_code",
			code,
			redirect_uri: origin + DISCORD_CALLBACK_PATH,
		}),
		signal: AbortSignal.timeout(15_000),
	});
	const token = Schema.decodeUnknownOption(TokenSchema)(await response.json().catch(() => undefined));

	if (!response.ok || token._tag !== "Some") throw botError("Discord did not accept the sign-in. Try again.");

	const guild = token.value.guild ?? undefined;

	return guild
		? { accessToken: token.value.access_token, guild }
		: { accessToken: token.value.access_token };
}

/** Ask Discord who the access token belongs to. */
async function identity(accessToken: string): Promise<DiscordIdentity> {
	const response = await fetch(API + "/users/@me", {
		headers: { authorization: "Bearer " + accessToken },
		signal: AbortSignal.timeout(15_000),
	});
	const user = Schema.decodeUnknownOption(UserSchema)(await response.json().catch(() => undefined));

	if (!response.ok || user._tag !== "Some") throw botError("Discord did not say who you are. Try again.");

	// The global name is the display name; the username is always there.
	const username = user.value.global_name ?? user.value.username;

	return username ? { id: user.value.id, username } : { id: user.value.id };
}

/** Exchange the code for the guild Discord authorized and the person who did. */
export async function exchange(env: Env, origin: string, code: string): Promise<DiscordConnection> {
	const token = await tokens(env, origin, code);

	if (!token.guild) throw botError("Choose a Discord server to add Eryn to.");
	const user = await identity(token.accessToken);

	return { guildId: token.guild.id, guildName: token.guild.name, userId: user.id, username: user.username };
}

/** Exchange the code for the Discord person it proves, without touching any guild. */
export async function exchangeIdentity(
	env: Env,
	origin: string,
	code: string,
): Promise<{ userId: string; username?: string }> {
	const token = await tokens(env, origin, code);
	const user = await identity(token.accessToken);

	return { userId: user.id, username: user.username };
}
