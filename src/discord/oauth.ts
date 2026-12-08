/**
 * Connecting a Discord guild through Discord's own OAuth flow.
 *
 * Eryn accounts sign in by email, so the web app has no Discord identity and a
 * guild picked on a settings page proves nothing. Instead the browser goes to
 * Discord's "add bot" screen, which lists only the guilds the person can
 * manage. Discord adds the bot (or keeps it) and sends the browser back with a
 * code. Exchanging the code server-to-server yields the guild Discord
 * authorized and the person who authorized it, so both come from Discord, not
 * from anything the browser could edit.
 */

import { Schema } from "effect";

import { optional, sessionSecret } from "../config.ts";
import { sign, verify } from "../crypto.ts";
import { botError } from "../errors.ts";
import { BOT_PERMISSIONS } from "../public.ts";
import { applicationId } from "./application.ts";

const API = "https://discord.com/api/v10";

/** Where Discord sends the browser back. Register it in the developer portal. */
export const DISCORD_CALLBACK_PATH = "/discord/callback";

/** How long a started connection stays valid. */
const STATE_TTL_MS = 10 * 60_000;

const StateSchema = Schema.Struct({ serverId: Schema.String, userId: Schema.String, expiresAt: Schema.Finite });

const TokenSchema = Schema.Struct({
	access_token: Schema.String,
	guild: Schema.optional(Schema.Struct({ id: Schema.String, name: Schema.optional(Schema.String) })),
});

const UserSchema = Schema.Struct({ id: Schema.String });

export interface DiscordConnection {
	readonly guildId: string;
	readonly guildName?: string;
	/** The Discord user who authorized the bot: the server's Discord owner. */
	readonly userId: string;
}

function secrets(env: Env) {
	const session = sessionSecret(env);
	const client = optional(env, "DISCORD_CLIENT_SECRET");

	if (!session || !client) throw botError("Discord sign-in is not configured. Set DISCORD_CLIENT_SECRET.");

	return { session, client };
}

/** The Discord screen that adds the bot to a guild the person manages. */
export async function authorizeUrl(env: Env, origin: string, serverId: string, userId: string): Promise<string> {
	const state = await sign({ serverId, userId, expiresAt: Date.now() + STATE_TTL_MS }, secrets(env).session);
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

/** The server and user a returning browser started the connection for. */
export async function readState(
	env: Env,
	state: string | null,
): Promise<{ readonly serverId: string; readonly userId: string } | undefined> {
	const payload = await verify<unknown>(state ?? undefined, secrets(env).session);
	const decoded = Schema.decodeUnknownOption(StateSchema)(payload);

	if (decoded._tag !== "Some" || decoded.value.expiresAt < Date.now()) return undefined;

	return { serverId: decoded.value.serverId, userId: decoded.value.userId };
}

/** Exchange the code for the guild Discord authorized and the person who did. */
export async function exchange(env: Env, origin: string, code: string): Promise<DiscordConnection> {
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
	if (!token.value.guild) throw botError("Choose a Discord server to add Eryn to.");

	const me = await fetch(API + "/users/@me", {
		headers: { authorization: "Bearer " + token.value.access_token },
		signal: AbortSignal.timeout(15_000),
	});
	const user = Schema.decodeUnknownOption(UserSchema)(await me.json().catch(() => undefined));

	if (!me.ok || user._tag !== "Some") throw botError("Discord did not say who you are. Try again.");

	return { guildId: token.value.guild.id, guildName: token.value.guild.name, userId: user.value.id };
}