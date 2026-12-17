/** The browser routes: sign-in, the server list, and server settings. */

import { capture, createTracker } from "../analytics.ts";
import { log } from "../config.ts";
import { DISCORD_CALLBACK_PATH, exchange, readState } from "../discord/oauth.ts";
import { control } from "../control/index.ts";
import { isTimeZone } from "../core/timezone.ts";
import { describeError } from "../errors.ts";
import {
	belongsToServer,
	clearSessionCookie,
	currentUser,
	field,
	formFields,
	formInput,
	fromWorker,
	ownedServers,
	serverAccess,
	sessionCookie,
	sessionId,
} from "../platform/clients.ts";
import { dashboardPage, isServerSection, loginPage, newServerPage, serverHref } from "./pages.ts";
import { publicId } from "./slug.ts";
import type { ServerSection } from "./pages.ts";
import { actions as automationActions } from "./sections/automations.ts";
import {
	actions as connectionActions,
	load as loadConnections,
	memberActions as connectionMemberActions,
	prepare as prepareConnections,
} from "./sections/connections.ts";
import { actions as experimentActions } from "./sections/experiments.ts";
import { actions as mcpActions, mcpDetailPath, memberActions as mcpMemberActions } from "./sections/mcp.ts";
import { actions as memberActions } from "./sections/members.ts";
import { actions as modelActions, load as loadModel } from "./sections/model.ts";
import { load as loadOverview } from "./sections/overview.ts";
import { load as loadPeople } from "./sections/people.ts";
import { actions as pluginActions } from "./sections/plugins.ts";
import { actions as roleActions } from "./sections/roles.ts";
import { actions as settingsActions, load as loadSettings } from "./sections/settings.ts";
import { load as loadTools, prepare as prepareTools } from "./sections/tools.ts";
import type {
	ActionInput,
	ActionMap,
	Done,
	SectionData,
	SectionRequest,
	SectionScope,
	ServerQuery,
	ServerSectionOptions,
} from "./sections/shared.ts";
import { handleAccount } from "./account.ts";
import { clearReturnCookie, handleIdentityLink, returnPath as linkReturnPath } from "./link.ts";
import { IDENTITY_LINK_PATH } from "../mcp/paths.ts";
import { serverPage } from "./server-page.ts";

function redirect(location: string): Response {
	return new Response(null, { status: 303, headers: { location } });
}

function withMessage(location: string, key: "ok" | "error", message: string): string {
	const separator = location.includes("?") ? "&" : "?";

	return location + separator + key + "=" + encodeURIComponent(message);
}

/**
 * A form may ask to land back on the page it came from, such as a connection's
 * detail page. Only a path inside this server is honoured, so a posted field
 * cannot send the browser off-site.
 */
function returnPath(id: string, value: string | undefined): string | undefined {
	if (!value) return undefined;

	const prefix = "/console/servers/" + encodeURIComponent(publicId(id)) + "/";

	if (!value.startsWith(prefix)) return undefined;
	if (value.includes("//") || value.includes("\\") || value.includes(":")) return undefined;

	return value;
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

/** Section paths that moved, so bookmarks and old links keep working. */
const LEGACY_SECTIONS = new Map<string, ServerSection>([
	["messaging", "connections"],
	["triggers", "connections"],
	["model", "inference"],
	["people", "permissions"],
	["tools", "mcp"],
	["access", "permissions"],
	["members", "permissions"],
	["roles", "permissions"],
]);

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
	if (path === "/login" && request.method === "POST") return await sendCode(request, env, ctx);
	if (path === "/verify" && request.method === "GET") {
		return loginPage({ sent: true, email: url.searchParams.get("email") ?? undefined });
	}
	if (path === "/verify" && request.method === "POST") return await verifyCode(request, env, ctx);
	if (path === "/logout" && request.method === "POST") return await logout(request, env, ctx);
	if (path === DISCORD_CALLBACK_PATH && request.method === "GET") return await discordCallback(request, env, ctx);
	if (path.startsWith(IDENTITY_LINK_PATH)) return await handleIdentityLink(request, env, ctx, path);

	if ((path === "/console" || path === "/console/") && request.method === "GET") {
		return await dashboard(request, env, ctx);
	}
	if (path === "/console/account" || path.startsWith("/console/account/")) return await handleAccount(request, env, url, ctx);
	if (path === "/console/new" && request.method === "GET") return await newServer(request, env);
	if (path === "/console/servers" && request.method === "POST") return await createServer(request, env, ctx);

	if (path.startsWith("/console/servers/")) {
		const parts = path.slice("/console/servers/".length).split("/");
		const segment = decodeURIComponent(parts[0] ?? "");
		// The path already says "servers", so links omit the id's srv_ prefix.
		// Old links that still carry it resolve too.
		const id = segment.startsWith("srv_") ? segment : "srv_" + segment;

		if (!segment) return redirect("/console");

		if (parts.length === 1 && request.method === "GET") {
			return await serverSettings(request, env, ctx, id, "overview");
		}

		const section = parts[1];

		// The provider sign-in poll stays under /inference even though its page moved.
		if (
			parts.length === 4 &&
			parts[1] === "inference" &&
			parts[2] === "oauth" &&
			parts[3] === "check" &&
			request.method === "GET"
		) {
			return await oauthCheck(request, env, id);
		}

		// These sections were split, merged, or renamed. Keep their URLs alive.
		if (section && request.method === "GET") {
			// Channels became Connections, sub-pages included.
			if (section === "channels") {
				const rest = parts.slice(2).filter((part) => part !== "");

				return redirect(serverHref(id, "connections") + (rest.length ? "/" + rest.join("/") : "") + url.search);
			}

			if (parts.length === 2) {
				if (section === "plugins") return redirect(serverHref(id, "mcp") + url.search + "#plugins");
				if (section === "automations") return redirect(serverHref(id) + url.search + "#automations");
				if (section === "configuration") return redirect(serverHref(id, "settings") + url.search + "#config");
			}

			const legacySection = LEGACY_SECTIONS.get(section);

			if (legacySection) return redirect(serverHref(id, legacySection) + url.search);
		}

		if (parts.length === 3 && parts[1] === "connections" && request.method === "GET") {
			const sub = decodeURIComponent(parts[2] ?? "");

			if (sub === "new") {
				return await serverSettings(request, env, ctx, id, "connections", {
					connectionNew: true,
					connectionType: url.searchParams.get("type") ?? undefined,
				});
			}

			return await serverSettings(request, env, ctx, id, "connections", { connectionId: sub });
		}

		// The Inference sub-pages: picking a provider to connect, one provider's
		// sign-in flow, and each connected credential's detail page.
		if (parts.length === 3 && parts[1] === "inference" && request.method === "GET") {
			const sub = decodeURIComponent(parts[2] ?? "");

			if (sub === "connect") {
				return await serverSettings(request, env, ctx, id, "inference", { inferenceView: "connect" });
			}

			return await serverSettings(request, env, ctx, id, "inference", {
				inferenceView: "detail",
				inferenceConnectionId: sub,
			});
		}

		// The MCP sub-pages kept their URLs because external links point at them.
		if (parts[1] === "mcp" && request.method === "GET") {
			const sub = parts[2] ? decodeURIComponent(parts[2]) : undefined;

			if (parts.length === 4 && sub === "connect" && parts[3] === "custom") {
				return await serverSettings(request, env, ctx, id, "mcp", {
					mcpView: "custom",
					mcpCatalogue: url.searchParams.get("catalogue") ?? undefined,
				});
			}

			if (parts.length === 3 && sub === "connect") {
				return await serverSettings(request, env, ctx, id, "mcp", { mcpView: "connect" });
			}

			if (parts.length === 3 && sub === "new") {
				return await serverSettings(request, env, ctx, id, "mcp", {
					mcpView: "custom",
					mcpCatalogue: url.searchParams.get("catalogue") ?? undefined,
				});
			}

			if (parts.length === 3 && sub) {
				return await serverSettings(request, env, ctx, id, "mcp", { mcpId: sub });
			}
		}

		if (parts.length === 2 && request.method === "GET" && section && isServerSection(section)) {
			return await serverSettings(request, env, ctx, id, section);
		}

		if (parts.length > 1 && request.method === "POST") {
			return await serverAction(request, env, ctx, id, parts.slice(1).join("/"));
		}
	}

	return undefined;
}

async function sendCode(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
	if (!sameOrigin(request)) return loginPage({ error: "That request did not come from this site." });
	const email = field(await formFields(request), "email");

	try {
		const result = await control(env, (work) => ctx.waitUntil(work)).requestCode(email, new URL(request.url).origin);

		if (result.cooldown) {
			// A code is already on its way. A second submit (double click, refresh,
			// or a retry after a slow mail) belongs on the code page, not an error.
			return redirect("/verify?email=" + encodeURIComponent(email));
		}

		if (!result.sent) {
			return loginPage({ email, error: result.error ?? "The login email could not be sent. Try again." });
		}
	} catch (error) {
		return loginPage({ email, error: describeError(error) });
	}

	return redirect("/verify?email=" + encodeURIComponent(email));
}

async function verifyCode(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
	if (!sameOrigin(request)) return loginPage({ sent: true, error: "That request did not come from this site." });
	const fields = await formFields(request);

	try {
		const { session } = await control(env, (work) => ctx.waitUntil(work)).verifyCode(
			field(fields, "email"),
			field(fields, "code"),
			request.headers.get("user-agent") ?? undefined,
		);
		// Someone who opened a link from chat before signing in goes back to it.
		const back = linkReturnPath(request);
		const headers = new Headers({ location: back ?? "/console" });

		headers.append("set-cookie", sessionCookie(session, new URL(request.url).protocol === "https:"));
		if (back) headers.append("set-cookie", clearReturnCookie());

		return new Response(null, { status: 303, headers });
	} catch (error) {
		return loginPage({ sent: true, email: field(fields, "email"), error: describeError(error) });
	}
}

async function logout(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
	const user = await currentUser(env, request);
	const id = sessionId(request);

	if (id) await control(env).logout(id).catch(() => undefined);
	if (user) createTracker(ctx, env, { userId: user.id })("eryn_logout_completed", { method: "browser" });
	const headers = new Headers({ location: "/" });
	headers.append("set-cookie", clearSessionCookie());

	return new Response(null, { status: 303, headers });
}

async function dashboard(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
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

	createTracker(ctx, env, { userId: user.id })("eryn_console_viewed", { servers: summaries.length });

	return dashboardPage({ email: user.email, servers: summaries });
}

/** Cloudflare reports the browser's timezone when the plan provides it. */
function browserTimeZone(request: Request): string | undefined {
	const zone = (request as Request & { readonly cf?: { readonly timezone?: string } }).cf?.timezone;

	return zone && isTimeZone(zone) ? zone : undefined;
}

async function newServer(request: Request, env: Env): Promise<Response> {
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");

	return newServerPage({
		email: user.email,
		timeZone: browserTimeZone(request),
		error: new URL(request.url).searchParams.get("error") ?? undefined,
	});
}

async function createServer(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
	if (!sameOrigin(request)) return redirect("/console");
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");
	const fields = await formFields(request);
	const name = field(fields, "name").trim() || "My agent";
	const timeZone = field(fields, "timeZone").trim() || browserTimeZone(request) || "UTC";

	if (!isTimeZone(timeZone)) {
		return redirect("/console/new?error=" + encodeURIComponent("Choose a valid timezone."));
	}
	const created = await control(env)
		.createServer(user.id, name)
		.catch(() => undefined);

	if (!created) {
		return redirect("/console/new?error=" + encodeURIComponent("The server could not be created."));
	}

	ctx.waitUntil(capture(env, "eryn_server_created", {}, { userId: user.id, serverId: created.id }));
	await fromWorker(env, new URL(request.url).origin)
		.server(created.id)
		.init(created.id, created.name, user.id, user.email, timeZone)
		.catch((error: unknown) => log("web", "could not initialise " + created.id + ": " + describeError(error)));

	return redirect(serverUrl(created.id));
}

/** The loaders each section contributes, and any step before its data is read. */
const LOADERS: Record<ServerSection, (scope: SectionScope) => Promise<SectionData>> = {
	overview: loadOverview,
	connections: loadConnections,
	permissions: loadPeople,
	inference: loadModel,
	mcp: loadTools,
	settings: loadSettings,
};

const PREPARERS: Partial<Record<ServerSection, (scope: SectionRequest) => Promise<void>>> = {
	connections: prepareConnections,
	mcp: prepareTools,
};

async function serverSettings(
	request: Request,
	env: Env,
	ctx: ExecutionContext,
	id: string,
	section: ServerSection,
	options: ServerSectionOptions = {},
): Promise<Response> {
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");

	const url = new URL(request.url);
	const target = fromWorker(env, url.origin).server(id);
	const access = await target.access(user.id);

	if (!access.member) return new Response("Not found", { status: 404 });

	// The MCP list and detail pages are about what the host has loaded. Start it
	// on purpose so Console's remote servers are visible in a quiet server; the
	// connect and custom pages do not need the host.
	await PREPARERS[section]?.({ target, url, options });
	const status = target.status(user.id);
	const scope: SectionScope = { target, status, url, options, viewer: { userId: user.id } };
	const attemptID = url.searchParams.get("attempt") ?? url.searchParams.get("oauth");
	// The host-backed lists can fail while inference is not set up yet; the page
	// still renders, with those sections empty.
	const [current, sectionData, oauth, experiments] = await Promise.all([
		status,
		LOADERS[section](scope),
		attemptID ? target.oauthAttempt(attemptID) : undefined,
		section === "settings" ? target.experimentSettings(user.email).catch(() => undefined) : undefined,
	]);

	if (sectionData.missing) return new Response("Not found", { status: 404 });
	createTracker(ctx, env, { userId: user.id, serverId: id })("eryn_server_viewed", { section });

	return serverPage({
		email: user.email,
		id,
		name: current.server.name,
		model: current.server.model,
		timeZone: current.server.timeZone ?? "UTC",
		experiments,
		ready: current.ready,
		conversations: sectionData.conversations ?? [],
		connections: current.connections,
		connection: sectionData.connection,
		connectionNew: options.connectionNew === true,
		connectionType: options.connectionType,
		providers: current.providers,
		links: sectionData.links ?? [],
		mcp: current.mcp,
		mcpView: options.mcpId ? "detail" : (options.mcpView ?? "list"),
		mcpDetail: sectionData.mcpDetail,
		mcpCatalogue: options.mcpCatalogue,
		mcpQuery: url.searchParams.get("q") ?? undefined,
		policy: current.policy,
		viewer: { userId: user.id, ...access },
		plugins: sectionData.plugins ?? [],
		discordDirectories: sectionData.discordDirectories ?? {},
		models: sectionData.models ?? [],
		providerCatalogue: sectionData.providerCatalogue ?? [],
		providerConnections: sectionData.providerConnections ?? [],
		providerQuery: url.searchParams.get("q") ?? undefined,
		inferenceProvider: sectionData.inferenceProvider,
		inferenceView: options.inferenceView,
		inferenceConnectionId: sectionData.inferenceConnectionId,
		automations: sectionData.automations ?? [],
		configuration: sectionData.configuration ?? { raw: "", plugins: [] },
		oauth,
		section,
		error: url.searchParams.get("error") ?? undefined,
		ok: url.searchParams.get("ok") ?? undefined,
	});
}

/**
 * Discord's own screen sent the browser back.
 *
 * The signed state names the server the guild connection was started for. The
 * flow also links the installer's Discord identity when nobody has claimed it
 * yet, so their messages resolve to their account.
 */
async function discordCallback(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
	const url = new URL(request.url);
	const user = await currentUser(env, request);
	const state = await readState(env, url.searchParams.get("state")).catch(() => undefined);

	if (!user) return redirect("/login");
	if (!state || state.userId !== user.id) return redirect("/console");

	const code = url.searchParams.get("code");

	// A guild connection is a server mutation, so only an admin may finish one.
	if (!(await serverAccess(env, user.id, state.serverId)).admin) return redirect("/console");
	if (!code) return redirect(serverUrl(state.serverId, "connections", { error: "Discord was not connected." }));

	try {
		const connection = await exchange(env, url.origin, code);

		// Discord proved who installed the bot. Claim that identity for the
		// installer when it is unlinked; an identity someone else owns stays theirs.
		const plane = control(env);
		const linked = await plane.userForIdentity("discord", connection.userId).catch(() => undefined);

		if (linked === undefined) {
			const claimed = await plane
				.linkIdentity(state.userId, "discord", connection.userId, connection.username)
				.then(() => true)
				.catch(() => false);

			if (claimed) {
				createTracker(ctx, env, { userId: state.userId })("eryn_identity_linked", { kind: "discord" });
			}
		}

		await fromWorker(env, url.origin)
			.server(state.serverId)
			.connectDiscord(connection.guildId, connection.guildName, connection.userId, state.userId, "shared");

		return redirect(serverUrl(state.serverId, "connections", { ok: "Discord server connected." }));
	} catch (error) {
		return redirect(serverUrl(state.serverId, "connections", { error: describeError(error) }));
	}
}

function jsonResponse(body: Record<string, string>): Response {
	return new Response(JSON.stringify(body), {
		headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
	});
}

/** Poll a pending provider sign-in. Browsers get a redirect; the flow page polls for JSON. */
async function oauthCheck(request: Request, env: Env, id: string): Promise<Response> {
	const url = new URL(request.url);
	const wantsJson =
		url.searchParams.get("format") === "json" || request.headers.get("accept")?.includes("application/json") === true;
	const user = await currentUser(env, request);

	if (!user) {
		return wantsJson ? jsonResponse({ status: "failed", message: "Your session expired. Sign in again." }) : redirect("/login");
	}
	if (!(await belongsToServer(env, user.id, id))) return new Response("Not found", { status: 404 });
	const integrationID = url.searchParams.get("integrationID");
	const attemptID = url.searchParams.get("attemptID");

	if (!integrationID || !attemptID) {
		return wantsJson
			? jsonResponse({ status: "failed", message: "That sign-in is no longer available." })
			: redirect(serverUrl(id, "inference", { error: "That sign-in is no longer available." }));
	}

	try {
		const status = await fromWorker(env, url.origin).server(id).oauthStatus(integrationID, attemptID);

		if (status.status === "complete") {
			const location = serverUrl(id, "inference", { ok: "Provider connected." });

			return wantsJson ? jsonResponse({ status: "complete", redirect: location }) : redirect(location);
		}

		if (status.status === "failed" || status.status === "expired") {
			const message =
				status.status === "expired"
					? "That sign-in expired. Start again or try another method."
					: (status.message ?? "The provider sign-in failed.");

			return wantsJson ? jsonResponse({ status: status.status, message }) : redirect(serverUrl(id, "inference", { error: message }));
		}

		const location =
			serverHref(id, "inference") +
			"/connect?provider=" +
			encodeURIComponent(integrationID) +
			"&attempt=" +
			encodeURIComponent(attemptID);

		return wantsJson ? jsonResponse({ status: status.status || "pending" }) : redirect(location);
	} catch (error) {
		const message = describeError(error);

		return wantsJson ? jsonResponse({ status: "failed", message }) : redirect(serverUrl(id, "inference", { error: message }));
	}
}

/** Actions a non-admin member may run; each section exports its own. */
const MEMBER_ACTIONS: ReadonlySet<string> = new Set([...connectionMemberActions, ...mcpMemberActions]);

const ACTIONS: ActionMap = {
	...automationActions,
	...connectionActions,
	...experimentActions,
	...memberActions,
	...modelActions,
	...mcpActions,
	...pluginActions,
	...roleActions,
	...settingsActions,
};

/** The action a form posted to, when there is one. */
function actionFor(name: string): ((input: ActionInput) => Promise<Done>) | undefined {
	return Object.entries(ACTIONS).find(([key]) => key === name)?.[1];
}

/** The section an action belongs to, so its result lands on the right page. */
function sectionForAction(action: string): ServerSection {
	if (action.startsWith("inference/")) return "inference";
	if (action.startsWith("mcp/") || action.startsWith("links/") || action.startsWith("plugins/")) return "mcp";
	if (action.startsWith("connections/")) return "connections";
	if (action.startsWith("access/")) return "permissions";
	if (action.startsWith("experiments/")) return "settings";
	if (action.startsWith("automations/")) return "overview";
	if (
		action.startsWith("configuration/") ||
		action === "rename" ||
		action === "reset" ||
		action === "delete"
	) {
		return "settings";
	}

	return "overview";
}

async function serverAction(
	request: Request,
	env: Env,
	ctx: ExecutionContext,
	id: string,
	action: string,
): Promise<Response> {
	const section = sectionForAction(action);

	if (!sameOrigin(request)) {
		return redirect(serverUrl(id, section, { error: "That request did not come from this site." }));
	}
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");

	// A mutation needs admin. A member may only run the personal actions a
	// section lists in `memberActions`, and those handlers check ownership.
	const access = await serverAccess(env, user.id, id);

	if (!access.member) return new Response("Not found", { status: 404 });
	if (!access.admin && !MEMBER_ACTIONS.has(action)) return new Response("Not found", { status: 404 });
	const run = actionFor(action);

	if (!run) return new Response("Not found", { status: 404 });

	const { fields, multiple } = await formInput(request);
	// A form on another page, such as a connection's detail page, can ask to
	// come back there with the result instead of landing on the section home.
	const back = returnPath(id, field(fields, "returnTo"));

	try {
		const done = await run({
			env,
			id,
			user,
			access,
			origin: new URL(request.url).origin,
			fields,
			multiple,
			track: createTracker(ctx, env, { userId: user.id, serverId: id }),
		});

		if (done.external) return redirect(done.external);
		if (back) return redirect(withMessage(back, "ok", done.ok ?? "Saved."));

		if (done.redirect) {
			const separator = done.redirect.includes("?") ? "&" : "?";
			const query = done.ok ? separator + "ok=" + encodeURIComponent(done.ok) : "";

			return redirect(done.redirect + query);
		}

		return redirect(serverUrl(id, section, { ...done.query, ok: done.ok ?? "Saved." }));
	} catch (error) {
		const message = describeError(error);

		if (back) return redirect(withMessage(back, "error", message));

		if (action === "mcp/add") {
			const catalogue = field(fields, "catalogueId");
			const separator = catalogue ? "?catalogue=" + encodeURIComponent(catalogue) + "&" : "?";

			return redirect(serverHref(id) + "/mcp/connect/custom" + separator + "error=" + encodeURIComponent(message));
		}

		const linkId = field(fields, "id");

		if (linkId && action.startsWith("mcp/")) {
			return redirect(mcpDetailPath(id, linkId) + "?error=" + encodeURIComponent(message));
		}

		return redirect(serverUrl(id, section, { error: message }));
	}
}
