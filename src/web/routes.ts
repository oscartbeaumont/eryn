/** The browser routes: sign-in, the server list, and server settings. */

import { Schema } from "effect";

import { capture } from "../analytics.ts";
import { log } from "../config.ts";
import { PermissionOverridesSchema } from "../core/policy.ts";
import type { PermissionOverrides, RoleMapping } from "../core/policy.ts";
import { DISCORD_CALLBACK_PATH, authorizeUrl, exchange, readState } from "../discord/oauth.ts";
import { describeError } from "../errors.ts";
import {
	clearSessionCookie,
	currentUser,
	fromWorker,
	field,
	formFields,
	ownedServers,
	ownsServer,
	sessionCookie,
	sessionId,
} from "../platform/clients.ts";
import type { BrowserUser } from "../platform/clients.ts";
import { catalogueEntry } from "../mcp/catalogue.ts";
import type { Mutable } from "../mutable.ts";
import type { LinkInput, LinkUpdate } from "../server/do.ts";
import { dashboardPage, isServerSection, loginPage, newServerPage, serverHref } from "./pages.ts";
import type { ServerSection } from "./pages.ts";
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
	/** Land somewhere more specific than the section, such as an MCP detail page. */
	readonly redirect?: string;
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

function serverUrl(
	id: string,
	section: ServerSection = "overview",
	query: ServerQuery = {},
): string {
	const params = new URLSearchParams();

	if (query.ok) params.set("ok", query.ok);
	if (query.error) params.set("error", query.error);
	if (query.oauth) params.set("oauth", query.oauth);
	const suffix = params.toString() ? "?" + params.toString() : "";

	return serverHref(id, section) + suffix;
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

	// The console used to live under /app. Keep old bookmarks working.
	if (path === "/app" || path.startsWith("/app/")) {
		return redirect("/console" + path.slice("/app".length) + url.search);
	}

	if (path === "/login" && request.method === "GET") return loginPage({});
	if (path === "/login" && request.method === "POST") return await sendCode(request, env);
	if (path === "/verify" && request.method === "GET") {
		return loginPage({ sent: true, email: url.searchParams.get("email") ?? undefined });
	}
	if (path === "/verify" && request.method === "POST") return await verifyCode(request, env);
	if (path === "/logout" && request.method === "POST") return await logout(request, env);
	if (path === DISCORD_CALLBACK_PATH && request.method === "GET") return await discordCallback(request, env);

	if ((path === "/console" || path === "/console/") && request.method === "GET") {
		return await dashboard(request, env);
	}
	if (path === "/console/new" && request.method === "GET") return await newServer(request, env);
	if (path === "/console/servers" && request.method === "POST") return await createServer(request, env, ctx);

	if (path.startsWith("/console/servers/")) {
		const parts = path.slice("/console/servers/".length).split("/");
		const id = parts[0] ?? "";

		if (!id) return redirect("/console");

		if (parts.length === 1 && request.method === "GET") {
			return await serverSettings(request, env, id, "overview");
		}

		const section = parts[1];

		// These sections were split, merged, or removed. Keep their URLs alive.
		if (parts.length === 2 && request.method === "GET" && section) {
			if (section === "messaging" || section === "triggers") {
				return redirect(serverHref(id, "connections") + url.search);
			}

			if (section === "plugins") return redirect(serverHref(id, "configuration") + url.search);
		}

		if (parts.length === 3 && parts[1] === "connections" && request.method === "GET") {
			const sub = decodeURIComponent(parts[2] ?? "");

			if (sub === "new") {
				return await serverSettings(request, env, id, "connections", {
					connectionNew: true,
					connectionType: url.searchParams.get("type") ?? undefined,
				});
			}

			return await serverSettings(request, env, id, "connections", { connectionId: sub });
		}

		if (parts[1] === "mcp" && request.method === "GET") {
			const sub = parts[2] ? decodeURIComponent(parts[2]) : undefined;

			if (parts.length === 4 && sub === "connect" && parts[3] === "custom") {
				return await serverSettings(request, env, id, "mcp", {
					mcpView: "custom",
					mcpCatalogue: url.searchParams.get("catalogue") ?? undefined,
				});
			}

			if (parts.length === 3 && sub === "connect") {
				return await serverSettings(request, env, id, "mcp", { mcpView: "connect" });
			}

			if (parts.length === 3 && sub === "new") {
				return await serverSettings(request, env, id, "mcp", {
					mcpView: "custom",
					mcpCatalogue: url.searchParams.get("catalogue") ?? undefined,
				});
			}

			if (parts.length === 3 && sub) {
				return await serverSettings(request, env, id, "mcp", { mcpId: sub });
			}
		}

		if (parts.length === 2 && request.method === "GET" && section && isServerSection(section)) {
			return await serverSettings(request, env, id, section);
		}

		if (
			parts.length === 4 &&
			parts[1] === "inference" &&
			parts[2] === "oauth" &&
			parts[3] === "check" &&
			request.method === "GET"
		) {
			return await oauthCheck(request, env, id);
		}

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
		const result = await fromWorker(env).control().requestCode(email);

		if (!result.sent) {
			return loginPage({ email, error: result.error ?? "The login email could not be sent. Try again." });
		}
	} catch (error) {
		return loginPage({ email, error: describeError(error) });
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
		const headers = new Headers({ location: "/console" });

		headers.append("set-cookie", sessionCookie(session, new URL(request.url).protocol === "https:"));

		return new Response(null, { status: 303, headers });
	} catch (error) {
		return loginPage({ sent: true, email: field(fields, "email"), error: describeError(error) });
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
	const servers = await ownedServers(env, user.id);
	const summaries = await Promise.all(
		servers.map(async (server) => {
			const brief = await fromWorker(env, new URL(request.url).origin)
				.server(server.id)
				.summary()
				.catch(() => undefined);

			return brief ?? { id: server.id, name: server.name };
		}),
	);

	return dashboardPage({ email: user.email, servers: summaries });
}

async function newServer(request: Request, env: Env): Promise<Response> {
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");

	return newServerPage({
		email: user.email,
		error: new URL(request.url).searchParams.get("error") ?? undefined,
	});
}

async function createServer(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
	if (!sameOrigin(request)) return redirect("/console");
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");
	const name = field(await formFields(request), "name").trim() || "My agent";
	const created = await fromWorker(env).control()
		.createServer(user.id, name)
		.catch(() => undefined);

	if (!created) {
		return redirect("/console/new?error=" + encodeURIComponent("The server could not be created."));
	}

	ctx.waitUntil(capture(env, "server_created", {}, { serverId: created.id }));
	await fromWorker(env, new URL(request.url).origin)
		.server(created.id)
		.init(created.id, created.name, user.id)
		.catch((error: unknown) => log("web", "could not initialise " + created.id + ": " + describeError(error)));

	return redirect(serverUrl(created.id));
}

interface ServerSectionOptions {
	readonly connectionId?: string;
	readonly connectionNew?: boolean;
	readonly connectionType?: string;
	/** An MCP link whose detail page is open. */
	readonly mcpId?: string;
	readonly mcpView?: "connect" | "custom";
	readonly mcpCatalogue?: string;
}

async function serverSettings(
	request: Request,
	env: Env,
	id: string,
	section: ServerSection,
	options: ServerSectionOptions = {},
): Promise<Response> {
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");

	if (!(await ownsServer(env, user.id, id))) return new Response("Not found", { status: 404 });
	const url = new URL(request.url);
	const target = fromWorker(env, url.origin).server(id);

	// The MCP list and detail pages are about what the host has loaded. Start it
	// on purpose so Console's remote servers are visible in a quiet server; the
	// connect and custom pages do not need the host.
	if (section === "mcp" && !options.mcpView) await target.wake().catch(() => undefined);
	const attemptID = url.searchParams.get("oauth");
	const wantsConversations =
		section === "overview" ||
		section === "connections" ||
		section === "access" ||
		section === "settings";
	const wantsLinks = section === "overview" || section === "mcp";
	const wantsConfiguration = section === "overview" || section === "configuration";
	const wantsAutomations = section === "overview" || section === "automations";
	const wantsModels = section === "inference";
	const wantsDirectories = section === "connections" || section === "access";
	// The host-backed lists can fail while inference is not set up yet; the page
	// still renders, with those sections empty.
	const [status, conversations, links, configuration, automations, models, directories, oauth] = await Promise.all([
		target.status(),
		wantsConversations ? target.conversations() : [],
		wantsLinks ? target.links() : [],
		wantsConfiguration ? target.configuration() : { raw: "", plugins: [] },
		wantsAutomations ? target.automations().catch(() => []) : [],
		wantsModels ? target.models().catch(() => []) : [],
		wantsDirectories ? target.discordDirectories().catch(() => ({})) : {},
		attemptID ? target.oauthAttempt(attemptID) : undefined,
	]);
	const connection = options.connectionId
		? status.connections.find((entry) => entry.id === options.connectionId)
		: undefined;

	if (options.connectionId && !connection) return new Response("Not found", { status: 404 });

	let mcpDetail: Awaited<ReturnType<typeof target.linkProbe>> | undefined;

	if (options.mcpId) {
		const link = links.find((entry) => entry.id === options.mcpId);

		if (!link) return new Response("Not found", { status: 404 });

		// Actions that just probed the server hand their result to this page; a
		// fresh visit probes once so the tool list reflects the server now.
		mcpDetail =
			url.searchParams.get("tested") === "1"
				? { link, probe: { ok: true, tools: link.tools ?? [] } }
				: await target.linkProbe(options.mcpId).catch(() => undefined);

		if (!mcpDetail) return new Response("Not found", { status: 404 });
	}

	return serverPage({
		email: user.email,
		id,
		name: status.server.name,
		model: status.server.model,
		ready: status.ready,
		conversations,
		connections: status.connections,
		connection,
		connectionNew: options.connectionNew === true,
		connectionType: options.connectionType,
		providers: status.providers,
		links,
		mcp: status.mcp,
		mcpView: options.mcpId ? "detail" : (options.mcpView ?? "list"),
		mcpDetail,
		mcpCatalogue: options.mcpCatalogue,
		mcpQuery: url.searchParams.get("q") ?? undefined,
		policy: status.policy,
		discordDirectories: directories,
		models,
		automations,
		configuration,
		oauth,
		section,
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
	if (!state || state.userId !== user.id || !(await ownsServer(env, user.id, state.serverId))) return redirect("/console");

	const code = url.searchParams.get("code");

	if (!code) return redirect(serverUrl(state.serverId, "connections", { error: "Discord was not connected." }));

	try {
		const connection = await exchange(env, url.origin, code);

		await fromWorker(env, url.origin).server(state.serverId).connectDiscord(connection.guildId, connection.guildName, connection.userId);

		return redirect(serverUrl(state.serverId, "connections", { ok: "Discord server connected." }));
	} catch (error) {
		return redirect(serverUrl(state.serverId, "connections", { error: describeError(error) }));
	}
}

/** Poll a pending provider sign-in and send the browser back to settings. */
async function oauthCheck(request: Request, env: Env, id: string): Promise<Response> {
	const url = new URL(request.url);
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");
	if (!(await ownsServer(env, user.id, id))) return new Response("Not found", { status: 404 });
	const integrationID = url.searchParams.get("integrationID");
	const attemptID = url.searchParams.get("attemptID");

	if (!integrationID || !attemptID) {
		return redirect(serverUrl(id, "inference", { error: "That sign-in is no longer available." }));
	}

	try {
		const status = await fromWorker(env, url.origin).server(id).oauthStatus(integrationID, attemptID);

		if (status.status === "complete") {
			return redirect(
				serverUrl(id, "inference", {
					ok: integrationID === "opencode" ? "OpenCode Console connected." : "Provider connected.",
				}),
			);
		}

		if (status.status === "failed") {
			return redirect(serverUrl(id, "inference", { error: status.message ?? "The provider sign-in failed." }));
		}

		return redirect(serverUrl(id, "inference", { oauth: attemptID }));
	} catch (error) {
		return redirect(serverUrl(id, "inference", { error: describeError(error) }));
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

function mcpDetailPath(id: string, linkId: string): string {
	return serverHref(id, "mcp") + "/" + encodeURIComponent(linkId);
}

function mcpAuthOf(value: string): LinkInput["auth"] {
	if (value === "none" || value === "oauth") return value;
	if (value === "api" || value === "token") return "token";

	return "automatic";
}

function elicitationOf(value: string): LinkInput["elicitation"] {
	if (value === "off" || value === "chat" || value === "browser" || value === "agent") return value;

	return undefined;
}

/** A checkbox preceded by a hidden off value; the checked box wins. */
function checked(fields: Record<string, string>, name: string): boolean {
	return field(fields, name) === "on" || field(fields, name) === "true";
}

async function addMcpLink({ env, id, origin, fields }: ActionInput): Promise<Done> {
	const entry = catalogueEntry(field(fields, "catalogueId") || undefined);
	const authentication = field(fields, "authentication");
	const token = field(fields, "token").trim();
	const sendAs = field(fields, "sendAs");
	const link: LinkInput = {
		url: entry?.url ?? field(fields, "url"),
		token: token || undefined,
		auth: authentication ? mcpAuthOf(authentication) : entry?.auth,
		header: field(fields, "header").trim() || undefined,
		prefix: token ? (sendAs === "raw" ? "" : "Bearer ") : undefined,
		scope: field(fields, "scope").trim() || entry?.scope,
		enabled: "enabled" in fields ? checked(fields, "enabled") : true,
		catalogueId: entry?.id,
		source: entry ? "catalogue" : "manual",
		elicitation: elicitationOf(field(fields, "elicitation")),
	};
	const slug = field(fields, "slug").trim() || entry?.id || "";
	const title = field(fields, "name").trim() || entry?.name;
	const description = field(fields, "description").trim() || entry?.description;
	const input: Mutable<LinkInput> = { ...link };

	if (slug) input.name = slug;
	if (title) input.title = title;
	if (description) input.description = description;

	const { signIn, linkId } = await fromWorker(env, origin).server(id).addLink(input);

	return signIn
		? { external: signIn }
		: { ok: "MCP server added.", redirect: linkId ? mcpDetailPath(id, linkId) + "?tested=1" : undefined };
}

function updateMcpLink({ env, id, origin, fields }: ActionInput): Promise<Done> {
	const input: Mutable<LinkUpdate> = {
		title: field(fields, "name"),
		description: field(fields, "description"),
		elicitation: elicitationOf(field(fields, "elicitation")),
	};

	if ("enabled" in fields) input.enabled = checked(fields, "enabled");

	return fromWorker(env, origin)
		.server(id)
		.updateLink(field(fields, "id"), input)
		.then(() => ({ ok: "MCP server saved.", redirect: mcpDetailPath(id, field(fields, "id")) + "?tested=1" }));
}

function updateMcpToken({ env, id, origin, fields }: ActionInput): Promise<Done> {
	const token = field(fields, "token").trim();

	if (!token) throw new Error("Enter the API key this server asks for.");

	const input: LinkUpdate = {
		token,
		header: field(fields, "header").trim() || undefined,
		prefix: field(fields, "sendAs") === "raw" ? "" : "Bearer ",
	};

	return fromWorker(env, origin)
		.server(id)
		.updateLink(field(fields, "id"), input)
		.then(() => ({ ok: "API key updated.", redirect: mcpDetailPath(id, field(fields, "id")) + "?tested=1" }));
}

/** Every settings form, by its path under `/console/servers/<id>/`. */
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
	"mcp/add": addMcpLink,
	"links/add": addMcpLink,
	"mcp/update": updateMcpLink,
	"mcp/token": updateMcpToken,
	"mcp/toggle": async ({ env, id, origin, fields }) => {
		const enabled = field(fields, "enabled") === "true";

		await fromWorker(env, origin).server(id).setLinkEnabled(field(fields, "id"), enabled);

		return { ok: enabled ? "MCP server enabled." : "MCP server disabled." };
	},
	"mcp/test": async ({ env, id, origin, fields }) => {
		const linkId = field(fields, "id");

		await fromWorker(env, origin).server(id).testLink(linkId);

		return { ok: "The MCP server answered.", redirect: mcpDetailPath(id, linkId) + "?tested=1" };
	},
	"links/test": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).testLink(field(fields, "id"));

		return { ok: "The MCP server answered." };
	},
	"mcp/remove": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).removeLink(field(fields, "id"));

		return { ok: "MCP server removed." };
	},
	"links/remove": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).removeLink(field(fields, "id"));

		return { ok: "MCP server removed." };
	},
	"mcp/disconnect": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).disconnectLink(field(fields, "id"));

		return { ok: "The server's credentials were removed.", redirect: mcpDetailPath(id, field(fields, "id")) + "?tested=1" };
	},
	"mcp/reconnect": async ({ env, id, origin, fields }) => {
		const { signIn } = await fromWorker(env, origin).server(id).reconnectLink(field(fields, "id"));

		return { external: signIn };
	},
	"mcp/refresh": async ({ env, id, origin }) => {
		await fromWorker(env, origin).server(id).reloadConfiguration();

		return { ok: "MCP servers refreshed. Console additions are picked up after this reload." };
	},
	"configuration/save": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).saveConfiguration(field(fields, "config"));

		return { ok: "Configuration saved. The agent restarted." };
	},
	"configuration/reload": async ({ env, id, origin }) => {
		await fromWorker(env, origin).server(id).reloadConfiguration();

		return { ok: "Agent reloaded." };
	},
	"configuration/plugin/add": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).addConfigurationPlugin(field(fields, "spec"));

		return { ok: "Plugin added. The agent restarted." };
	},
	"configuration/plugin/remove": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).removeConfigurationPlugin(field(fields, "key"));

		return { ok: "Plugin removed. The agent restarted." };
	},
	"connections/trigger/add": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).addTrigger(field(fields, "name"), field(fields, "channelId"));

		return { ok: "Trigger created." };
	},
	"connections/trigger/remove": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).removeConnection(field(fields, "id"));

		return { ok: "Trigger removed." };
	},
	"connections/trigger/update": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).updateTrigger(
			field(fields, "id"),
			field(fields, "name"),
			field(fields, "channelId"),
		);

		return { ok: "Trigger updated." };
	},
	"connections/attach": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).attach(
			field(fields, "connectionId"),
			field(fields, "channelId"),
			field(fields, "name") || undefined,
		);

		return { ok: "Conversation connected." };
	},
	"connections/detach": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).detach(field(fields, "channelId"));

		return { ok: "Conversation disconnected." };
	},
	"connections/rename": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).renameConnection(field(fields, "id"), field(fields, "name"));

		return { ok: "Connection renamed." };
	},
	"connections/remove": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).removeConnection(field(fields, "id"));

		return { ok: "Connection removed." };
	},
	"connections/imessage/add": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).addImessageConnection({
			name: field(fields, "name") || undefined,
			apiKeyId: field(fields, "apiKeyId"),
			apiSecret: field(fields, "apiSecret"),
			fromNumber: field(fields, "fromNumber"),
			ownerNumber: field(fields, "ownerNumber") || undefined,
		});

		return { ok: "iMessage connected." };
	},
	"connections/imessage/update": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).updateImessageConnection(field(fields, "id"), {
			name: field(fields, "name") || undefined,
			apiKeyId: field(fields, "apiKeyId") || undefined,
			apiSecret: field(fields, "apiSecret") || undefined,
			fromNumber: field(fields, "fromNumber") || undefined,
			ownerNumber: field(fields, "ownerNumber") || undefined,
		});

		return { ok: "iMessage settings saved." };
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
	"connections/discord": async ({ env, id, origin, user }) => ({ external: await authorizeUrl(env, origin, id, user.id) }),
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

/** The section an action belongs to, so its result lands on the right page. */
function sectionForAction(action: string): ServerSection {
	if (action.startsWith("inference/")) return "inference";
	if (action.startsWith("links/") || action.startsWith("mcp/")) return "mcp";
	if (action.startsWith("configuration/")) return "configuration";
	if (action.startsWith("connections/")) return "connections";
	if (action.startsWith("access/")) return "access";
	if (action.startsWith("automations/")) return "automations";
	if (action === "rename" || action === "reset") return "settings";

	return "overview";
}

async function serverAction(request: Request, env: Env, id: string, action: string): Promise<Response> {
	const section = sectionForAction(action);

	if (!sameOrigin(request)) {
		return redirect(serverUrl(id, section, { error: "That request did not come from this site." }));
	}
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");

	if (!(await ownsServer(env, user.id, id))) return new Response("Not found", { status: 404 });
	const run = actionFor(action);

	if (!run) return new Response("Not found", { status: 404 });

	const fields = await formFields(request);

	try {
		const done = await run({ env, id, user, origin: new URL(request.url).origin, fields });

		if (done.external) return redirect(done.external);

		if (done.redirect) {
			const separator = done.redirect.includes("?") ? "&" : "?";
			const query = done.ok ? separator + "ok=" + encodeURIComponent(done.ok) : "";

			return redirect(done.redirect + query);
		}

		return redirect(serverUrl(id, section, { ...done.query, ok: done.ok ?? "Saved." }));
	} catch (error) {
		const message = describeError(error);

		if (action === "mcp/add") {
			const catalogue = field(fields, "catalogueId");
			const separator = catalogue ? "?catalogue=" + encodeURIComponent(catalogue) + "&" : "?";

			return redirect(serverHref(id, "mcp") + "/connect/custom" + separator + "error=" + encodeURIComponent(message));
		}

		const linkId = field(fields, "id");

		if (linkId && action.startsWith("mcp/")) {
			return redirect(mcpDetailPath(id, linkId) + "?error=" + encodeURIComponent(message));
		}

		return redirect(serverUrl(id, section, { error: message }));
	}
}
