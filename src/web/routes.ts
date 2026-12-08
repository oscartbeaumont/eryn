/** The browser routes: sign-in, the server list, and server settings. */

import { Schema } from "effect";

import { capture } from "../analytics.ts";
import { CONSOLE_CALLBACK_PATH, CONSOLE_ORIGIN, CONSOLE_START_PATH } from "../auth/console.ts";
import { log } from "../config.ts";
import { PermissionOverridesSchema } from "../core/policy.ts";
import type { PermissionOverrides, RoleMapping } from "../core/policy.ts";
import { DISCORD_CALLBACK_PATH, authorizeUrl, exchange, readState } from "../discord/oauth.ts";
import { describeError } from "../errors.ts";
import {
	clearConsoleStateCookie,
	clearSessionCookie,
	CONSOLE_STATE_COOKIE,
	consoleStateCookie,
	cookie,
	currentUser,
	fromWorker,
	field,
	formFields,
	ownedServers,
	ownsServer,
	sessionCookie,
	sessionId,
	truthy,
} from "../platform/clients.ts";
import type { BrowserUser } from "../platform/clients.ts";
import type { LinkInput } from "../server/do.ts";
import { dashboardPage, loginPage } from "./pages.ts";
import { serverPage } from "./server-page.ts";

interface ServerQuery {
	ok?: string;
	error?: string;
	oauth?: string;
}

/** What a settings action did: a message to show, or somewhere else to go. */
interface Done {
	readonly ok?: string;
	readonly query?: ServerQuery;
	/** Leave the settings page, for a sign-in on another site. */
	readonly external?: string;
}

interface ActionInput {
	readonly env: Env;
	readonly id: string;
	readonly user: BrowserUser;
	readonly origin: string;
	readonly fields: Record<string, string>;
}

function redirect(location: string): Response {
	return new Response(null, { status: 303, headers: { location } });
}

function serverUrl(id: string, query: ServerQuery = {}): string {
	const params = new URLSearchParams();

	if (query.ok) params.set("ok", query.ok);
	if (query.error) params.set("error", query.error);
	if (query.oauth) params.set("oauth", query.oauth);
	const suffix = params.toString() ? "?" + params.toString() : "";

	return "/app/servers/" + encodeURIComponent(id) + suffix;
}

/** Same-origin check for a form post. */
function sameOrigin(request: Request): boolean {
	const origin = request.headers.get("origin");

	if (!origin) return true;

	try {
		return new URL(origin).origin === new URL(request.url).origin;
	} catch {
		return false;
	}
}

export async function handleWeb(request: Request, env: Env, ctx: ExecutionContext): Promise<Response | undefined> {
	const url = new URL(request.url);
	const path = url.pathname;

	if (path === CONSOLE_START_PATH && request.method === "GET") return await startConsoleLogin(request, env);
	if (path === CONSOLE_CALLBACK_PATH && request.method === "GET") return await consoleCallback(request, env);
	if (path === "/login" && request.method === "GET") return loginPage({});
	if (path === "/login" && request.method === "POST") return await sendCode(request, env);
	if (path === "/verify" && request.method === "GET") {
		return loginPage({ sent: true, email: url.searchParams.get("email") ?? undefined });
	}
	if (path === "/verify" && request.method === "POST") return await verifyCode(request, env);
	if (path === "/logout" && request.method === "POST") return await logout(request, env);
	if (path === DISCORD_CALLBACK_PATH && request.method === "GET") return await discordCallback(request, env);

	if (path === "/app" && request.method === "GET") return await dashboard(request, env);
	if (path === "/app/servers" && request.method === "POST") return await createServer(request, env, ctx);

	if (path.startsWith("/app/servers/")) {
		const parts = path.slice("/app/servers/".length).split("/");
		const id = parts[0] ?? "";

		if (!id) return redirect("/app");

		if (parts.length === 1 && request.method === "GET") return await serverSettings(request, env, id);

		if (parts.length > 1 && request.method === "POST") {
			return await serverAction(request, env, id, parts.slice(1).join("/"));
		}
	}

	return undefined;
}

async function sendCode(request: Request, env: Env): Promise<Response> {
	if (!sameOrigin(request)) return loginPage({ error: "That request did not come from this site." });
	const email = field(await formFields(request), "email");

	try {
		await fromWorker(env).control().requestCode(email);
	} catch (error) {
		return loginPage({ error: describeError(error) });
	}

	return redirect("/verify?email=" + encodeURIComponent(email));
}

async function verifyCode(request: Request, env: Env): Promise<Response> {
	if (!sameOrigin(request)) return loginPage({ sent: true, error: "That request did not come from this site." });
	const fields = await formFields(request);

	try {
		const { session } = await fromWorker(env).control().verifyCode(
			field(fields, "email"),
			field(fields, "code"),
			request.headers.get("user-agent") ?? undefined,
		);
		const headers = new Headers({ location: "/app" });

		headers.append("set-cookie", sessionCookie(session, new URL(request.url).protocol === "https:"));

		return new Response(null, { status: 303, headers });
	} catch (error) {
		return loginPage({ sent: true, error: describeError(error) });
	}
}

/** Send the browser to Console's consent screen, with a state cookie to match it. */
async function startConsoleLogin(request: Request, env: Env): Promise<Response> {
	const url = new URL(request.url);

	try {
		const { url: target, state } = await fromWorker(env).control().startConsoleLogin(url.origin);
		const headers = new Headers({ location: target });

		headers.append("set-cookie", consoleStateCookie(state, url.protocol === "https:"));

		return new Response(null, { status: 303, headers });
	} catch (error) {
		return loginPage({ error: describeError(error) });
	}
}

/** Back from Console with the code, or with a refusal. */
async function consoleCallback(request: Request, env: Env): Promise<Response> {
	const url = new URL(request.url);
	const state = url.searchParams.get("state");
	const expected = cookie(request, CONSOLE_STATE_COOKIE);

	if (!state || !expected || state !== expected) {
		return loginPage({ error: "That sign-in could not be verified. Start again." });
	}

	if (url.searchParams.get("error")) {
		return loginPage({ error: "OpenCode Console sign-in was cancelled." });
	}

	// RFC 9207: when Console names the issuer, it must be the one we used.
	const issuer = url.searchParams.get("iss");

	if (issuer !== null && issuer !== CONSOLE_ORIGIN) {
		return loginPage({ error: "OpenCode Console sign-in could not be verified." });
	}

	const code = url.searchParams.get("code");

	if (!code) return loginPage({ error: "OpenCode Console did not return a sign-in code." });

	try {
		const { session } = await fromWorker(env).control().completeConsoleLogin(
			state,
			code,
			url.origin,
			request.headers.get("user-agent") ?? undefined,
		);
		const headers = new Headers({ location: "/app" });

		headers.append("set-cookie", sessionCookie(session, url.protocol === "https:"));
		headers.append("set-cookie", clearConsoleStateCookie());

		return new Response(null, { status: 303, headers });
	} catch (error) {
		return loginPage({ error: describeError(error) });
	}
}

async function logout(request: Request, env: Env): Promise<Response> {
	const id = sessionId(request);

	if (id) await fromWorker(env).control().logout(id).catch(() => undefined);
	const headers = new Headers({ location: "/" });
	headers.append("set-cookie", clearSessionCookie());

	return new Response(null, { status: 303, headers });
}

async function dashboard(request: Request, env: Env): Promise<Response> {
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");

	return dashboardPage({ email: user.email, servers: await ownedServers(env, user.id) });
}

async function createServer(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
	if (!sameOrigin(request)) return redirect("/app");
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");
	const name = field(await formFields(request), "name").trim() || "My agent";
	const created = await fromWorker(env).control()
		.createServer(user.id, name)
		.catch(() => undefined);

	if (!created) {
		return dashboardPage({ email: user.email, servers: await ownedServers(env, user.id), error: "The server could not be created." });
	}

	ctx.waitUntil(capture(env, "server_created", {}, { serverId: created.id }));
	await fromWorker(env, new URL(request.url).origin)
		.server(created.id)
		.init(created.id, created.name, user.id)
		.catch((error: unknown) => log("web", "could not initialise " + created.id + ": " + describeError(error)));

	return redirect(serverUrl(created.id));
}

async function serverSettings(request: Request, env: Env, id: string): Promise<Response> {
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");

	if (!(await ownsServer(env, user.id, id))) return new Response("Not found", { status: 404 });
	const url = new URL(request.url);
	const target = fromWorker(env, url.origin).server(id);
	const attemptID = url.searchParams.get("oauth");
	// The host-backed lists can fail while inference is not set up yet; the page
	// still renders, with those sections empty.
	const [status, conversations, links, plugins, automations, models, directory, oauth] = await Promise.all([
		target.status(),
		target.conversations(),
		target.links(),
		target.plugins(),
		target.automations().catch(() => []),
		target.models().catch(() => []),
		target.discordDirectory().catch(() => ({ channels: [], roles: [] })),
		attemptID ? target.oauthAttempt(attemptID) : undefined,
	]);

	return serverPage({
		email: user.email,
		id,
		name: status.server.name,
		model: status.server.model,
		ready: status.ready,
		conversations,
		messaging: status.messaging,
		providers: status.providers,
		links,
		mcp: status.mcp,
		policy: status.policy,
		discord: directory,
		models,
		automations,
		plugins,
		oauth,
		error: url.searchParams.get("error") ?? undefined,
		ok: url.searchParams.get("ok") ?? undefined,
	});
}

/** Back from Discord's "add bot" screen with the guild it authorized. */
async function discordCallback(request: Request, env: Env): Promise<Response> {
	const url = new URL(request.url);
	const user = await currentUser(env, request);
	const state = await readState(env, url.searchParams.get("state")).catch(() => undefined);

	if (!user) return redirect("/login");
	// The connection belongs to whoever started it, and only for their server.
	if (!state || state.userId !== user.id || !(await ownsServer(env, user.id, state.serverId))) return redirect("/app");

	const code = url.searchParams.get("code");

	if (!code) return redirect(serverUrl(state.serverId, { error: "Discord was not connected." }));

	try {
		const connection = await exchange(env, url.origin, code);

		await fromWorker(env, url.origin).server(state.serverId).connectDiscord(connection.guildId, connection.guildName, connection.userId);

		return redirect(serverUrl(state.serverId, { ok: "Discord server connected." }));
	} catch (error) {
		return redirect(serverUrl(state.serverId, { error: describeError(error) }));
	}
}

/** Parse one JSON override field, or say which field is wrong. */
function overridesOf(raw: string, label: string): PermissionOverrides | undefined {
	if (!raw.trim()) return undefined;
	let parsed: unknown;

	try {
		parsed = JSON.parse(raw);
	} catch {
		throw new Error("Overrides for " + label + " are not valid JSON.");
	}

	const decoded = Schema.decodeUnknownOption(PermissionOverridesSchema)(parsed);

	if (decoded._tag !== "Some") throw new Error("Overrides for " + label + " are not valid.");

	return decoded.value;
}

/** Every settings form, by its path under `/app/servers/<id>/`. */
const ACTIONS = {
	rename: async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).rename(field(fields, "name"));

		return { ok: "Saved." };
	},
	"inference/connect": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).connectProvider(field(fields, "integrationID"), field(fields, "key"));

		return { ok: "Provider connected." };
	},
	"inference/disconnect": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).disconnect(field(fields, "integrationID"));

		return { ok: "Provider removed." };
	},
	"inference/model": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).setModel(field(fields, "model"));

		return { ok: "Saved." };
	},
	"inference/oauth/start": async ({ env, id, origin, fields }) => {
		const attempt = await fromWorker(env, origin).server(id).oauthStart(field(fields, "integrationID"), field(fields, "methodID") || undefined);

		return { ok: "Provider sign-in started.", query: { oauth: attempt.attemptID } };
	},
	"inference/oauth/complete": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).oauthComplete(field(fields, "integrationID"), field(fields, "attemptID"), field(fields, "code") || undefined);

		return { ok: "Provider connected." };
	},
	"inference/oauth/check": async ({ env, id, origin, fields }) => {
		const attemptID = field(fields, "attemptID");
		const status = await fromWorker(env, origin).server(id).oauthStatus(field(fields, "integrationID"), attemptID);

		if (status.status === "complete") return { ok: "Provider connected." };
		if (status.status === "failed") throw new Error(status.message ?? "The provider sign-in failed.");

		return { ok: "Still waiting for the provider.", query: { oauth: attemptID } };
	},
	"inference/oauth/cancel": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).oauthCancel(field(fields, "integrationID"), field(fields, "attemptID"));

		return { ok: "Provider sign-in cancelled." };
	},
	"links/add": async ({ env, id, origin, fields }) => {
		const elicitation = field(fields, "elicitation");
		const token = field(fields, "token");
		const link: LinkInput = {
			name: field(fields, "name"),
			url: field(fields, "url"),
			token: token || undefined,
			elicitation:
				elicitation === "off" || elicitation === "chat" || elicitation === "browser" || elicitation === "agent"
					? elicitation
					: undefined,
		};
		const { signIn } = await fromWorker(env, origin).server(id).addLink(link);

		return signIn ? { external: signIn } : { ok: "MCP server added." };
	},
	"links/test": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).testLink(field(fields, "id"));

		return { ok: "The MCP server answered." };
	},
	"links/remove": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).removeLink(field(fields, "id"));

		return { ok: "MCP server removed." };
	},
	"plugins/add": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).addPlugin(field(fields, "name"), field(fields, "code"), truthy(fields, "allowNetwork"));

		return { ok: "Plugin added." };
	},
	"plugins/remove": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).removePlugin(field(fields, "id"));

		return { ok: "Plugin removed." };
	},
	"plugins/toggle": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).togglePlugin(field(fields, "id"), field(fields, "enabled") === "true");

		return { ok: "Plugin updated." };
	},
	"channels/attach": async ({ env, id, origin, fields }) => {
		const provider = field(fields, "provider");

		if (provider !== "discord" && provider !== "imessage") throw new Error("Choose Discord or iMessage.");
		await fromWorker(env, origin).server(id).attach(provider, field(fields, "channelId"), field(fields, "name") || undefined);

		return { ok: "Conversation connected." };
	},
	"channels/detach": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).detach(field(fields, "channelId"));

		return { ok: "Conversation disconnected." };
	},
	"access/save": async ({ env, id, origin, fields }) => {
		const target = fromWorker(env, origin).server(id);
		const current = await target.policy();
		const roles: RoleMapping[] = [];
		const channelOverrides: Record<string, PermissionOverrides> = {};

		for (const [key, value] of Object.entries(fields)) {
			if (key.startsWith("role:") && value) {
				const roleId = key.slice("role:".length);
				const roleName =
					field(fields, "rolename:" + roleId) || current.roles.find((role) => role.roleId === roleId)?.roleName || roleId;
				const overrides = overridesOf(field(fields, "overrides:" + roleId), roleName);

				roles.push(overrides ? { roleId, roleName, profileId: value, overrides } : { roleId, roleName, profileId: value });
			}

			if (key.startsWith("channel:")) {
				const channelId = key.slice("channel:".length);
				const overrides = overridesOf(value, "conversation " + channelId);

				if (overrides) channelOverrides[channelId] = overrides;
			}
		}

		await target.setPolicy({ defaultProfileId: field(fields, "defaultProfile"), roles, channelOverrides });

		return { ok: "Access saved." };
	},
	"messaging/discord": async ({ env, id, origin, user }) => ({ external: await authorizeUrl(env, origin, id, user.id) }),
	"messaging/imessage": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).setImessage({
			apiKeyId: field(fields, "apiKeyId"),
			apiSecret: field(fields, "apiSecret"),
			fromNumber: field(fields, "fromNumber"),
			ownerNumber: field(fields, "ownerNumber"),
		});

		return { ok: "SendBlue keys saved." };
	},
	"automations/toggle": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).automationAction(field(fields, "automationID"), field(fields, "action") === "resume" ? "resume" : "pause");

		return { ok: "Automation updated." };
	},
	"automations/remove": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).automationAction(field(fields, "automationID"), "delete");

		return { ok: "Automation removed." };
	},
	reset: async ({ env, id, origin }) => {
		await fromWorker(env, origin).server(id).reset();

		return { ok: "Files reset." };
	},
} satisfies Record<string, (input: ActionInput) => Promise<Done>>;

/** The action a form posted to, when there is one. */
function actionFor(name: string): ((input: ActionInput) => Promise<Done>) | undefined {
	return Object.entries(ACTIONS).find(([key]) => key === name)?.[1];
}

async function serverAction(request: Request, env: Env, id: string, action: string): Promise<Response> {
	if (!sameOrigin(request)) return redirect(serverUrl(id, { error: "That request did not come from this site." }));
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");

	if (!(await ownsServer(env, user.id, id))) return new Response("Not found", { status: 404 });
	const run = actionFor(action);

	if (!run) return new Response("Not found", { status: 404 });

	try {
		const done = await run({ env, id, user, origin: new URL(request.url).origin, fields: await formFields(request) });

		if (done.external) return redirect(done.external);

		return redirect(serverUrl(id, { ...done.query, ok: done.ok ?? "Saved." }));
	} catch (error) {
		return redirect(serverUrl(id, { error: describeError(error) }));
	}
}
