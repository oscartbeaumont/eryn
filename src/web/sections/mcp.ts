/** The MCP section: linked servers, the catalogue, and each server's sign-in. */

import type { PublicLink } from "../../core/schema.ts";
import { botError } from "../../errors.ts";
import { MCP_CATALOGUE, catalogueEntry } from "../../mcp/catalogue.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import type { Mutable } from "../../mutable.ts";
import type { LinkInput, LinkUpdate, McpStatusEntry } from "../../server/do.ts";
import { alert, badge, card, emptyState } from "../components.ts";
import { brandIcon, icon } from "../icons.ts";
import { h, raw } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option, serverHref } from "../pages.ts";
import { publicId } from "../slug.ts";
import { base, detailShell, humanize } from "./shared.ts";
import type {
	ActionInput,
	ActionMap,
	Done,
	SectionData,
	SectionRequest,
	SectionScope,
	ServerPageData,
} from "./shared.ts";

type McpView = "list" | "connect" | "custom" | "detail";

function mcpStatusBadge(status: string): Markup {
	const value = status.toLowerCase();
	const label =
		value === "needs_auth"
			? "Needs auth"
			: value === "not_connected"
				? "Not connected"
				: value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ");

	if (value === "connected" || value === "ready" || value === "active" || value === "running") {
		return badge(label, "success", true);
	}
	if (value === "pending" || value === "starting" || value === "needs_auth") return badge(label, "warning", true);
	if (value === "failed" || value === "error" || value === "unavailable") return badge(label, "destructive", true);
	if (value === "disabled") return badge(label, "outline");

	return badge(label);
}

function scopeBadge(link: PublicLink): Markup {
	return link.scope === "personal" ? badge("Personal", "info") : badge("Shared");
}

function rawKey(link: PublicLink): boolean {
	if (link.prefix !== undefined) return !link.prefix.toLowerCase().startsWith("bearer");

	return link.header !== undefined && link.header.toLowerCase() !== "authorization";
}

function mcpAuthLabel(link: PublicLink): string {
	if (link.credential === "oauth" || link.auth === "oauth") return "OAuth";
	if (link.credential === "token" || link.auth === "token") return "API key";
	if (link.auth === "none") return "No auth";

	return "Automatic";
}

function mcpToolsLabel(link: PublicLink): string {
	const count = link.tools?.length ?? 0;

	return count ? count + " tool" + (count === 1 ? "" : "s") : "Not checked";
}

function mcpSearchForm(action: string, query: string | undefined, placeholder: string): Markup {
	return h`<form class="search-form" method="get" action="${action}" role="search"><span class="search-icon">${icon("search")}</span><input class="input" type="search" name="q" value="${query ?? ""}" placeholder="${placeholder}" aria-label="${placeholder}"></form>`;
}

function mcpToggle(data: ServerPageData, link: PublicLink): Markup {
	const enabled = link.enabled !== false;

	return h`<form class="inline" method="post" action="${base(data)}/mcp/toggle"><input type="hidden" name="id" value="${link.id}"><input type="hidden" name="enabled" value="${enabled ? "false" : "true"}"><button class="switch" type="submit" role="switch" aria-checked="${enabled ? "true" : "false"}" aria-label="${link.title ?? humanize(link.name)}"><span class="sr-only">${enabled ? "Disable" : "Enable"} ${link.title ?? humanize(link.name)}</span></button></form>`;
}

/** A personal link says whether the person looking has connected their own account. */
function accountState(link: PublicLink): string | undefined {
	if (link.scope !== "personal") return undefined;

	return "Your account: " + (link.credential === "none" ? "Not connected" : "Connected");
}

function mcpLinkRow(data: ServerPageData, link: PublicLink): Markup {
	const enabled = link.enabled !== false;
	const host = enabled ? data.mcp.find((entry) => entry.name === link.name) : undefined;
	const account = accountState(link);

	return h`<div class="row row-link row-stretch mcp-row"><span class="mark mark-mcp">${brandIcon("mcp")}</span><div class="row-main"><div class="row-title"><a class="row-stretch-link truncate" href="${base(data)}/mcp/${encodeURIComponent(publicId(link.id))}">${link.title ?? humanize(link.name)}</a>${scopeBadge(link)}${enabled ? "" : badge("Disabled")}${link.credential === "oauth" && link.scope !== "personal" ? badge("OAuth", "info") : ""}${host ? mcpStatusBadge(host.status) : ""}</div><div class="row-sub">${link.description ? link.description + " · " : ""}<span class="mono">${link.url}</span>${account ? " · " + account : ""}${host?.error ? " · " + host.error : ""}</div></div><div class="row-meta">${mcpToolsLabel(link)}</div><div class="row-actions">${data.viewer.admin ? mcpToggle(data, link) : ""}</div></div>`;
}

function mcpHostRow(entry: McpStatusEntry, consoleConnected: boolean): Markup {
	const fromConsole = entry.integrationID === "opencode" || (entry.integrationID === undefined && consoleConnected);
	const source = fromConsole
		? "From OpenCode Console"
		: entry.integrationID
			? "From " + entry.integrationID
			: "Loaded by the agent";

	return h`<div class="row mcp-row"><span class="mark ${fromConsole ? "mark-model" : "mark-mcp"}">${fromConsole ? icon("sparkles") : brandIcon("mcp")}</span><div class="row-main"><div class="row-title"><span class="truncate">${entry.title ?? humanize(entry.name)}</span>${mcpStatusBadge(entry.status)}</div><div class="row-sub">${source} · <span class="mono">${entry.name}</span>${entry.error ? " · " + entry.error : ""}</div></div></div>`;
}

/** The MCP servers card: the linked servers, the search, and the ways to add one. */
export function mcpServersCard(data: ServerPageData): Markup {
	const query = (data.mcpQuery ?? "").trim().toLowerCase();
	const matches = (...values: ReadonlyArray<string | undefined>): boolean =>
		!query || values.some((value) => (value ?? "").toLowerCase().includes(query));
	const linkedNames = new Set(data.links.filter((link) => link.enabled !== false).map((link) => link.name));
	const consoleConnected = data.providers.some((provider) => provider.integrationID === "opencode");
	const links = data.links.filter((link) => matches(link.title, link.name, link.url, link.description));
	const integrations = data.mcp.filter(
		(entry) =>
			entry.name !== "eryn" &&
			!linkedNames.has(entry.name) &&
			matches(entry.title, entry.name),
	);
	const total = links.length + integrations.length;

	const rows = total
		? h`<div class="rows">${links.map((link) => mcpLinkRow(data, link))}${integrations.map((entry) => mcpHostRow(entry, consoleConnected))}</div>`
		: h`<div class="panel-body">${emptyState({
				icon: "plug",
				title: query ? "No servers match" : "No MCP servers yet",
				description: query
					? "Try another name or URL."
					: data.viewer.admin
						? "Connect a well-known server or add any remote MCP endpoint. Servers from OpenCode Console appear here automatically."
						: "An admin can add remote MCP servers. Servers from OpenCode Console appear here automatically.",
			})}</div>`;

	const consoleNote = consoleConnected
		? h`<div class="panel-foot"><span class="hint">Remote MCP servers in your OpenCode Console account are loaded automatically. <a class="btn-link" href="https://opencode.ai/console" target="_blank" rel="noreferrer">Open Console ${icon("external")}</a></span></div>`
		: h`<div class="panel-foot"><span class="hint">${data.viewer.admin ? "Connect" : "An admin can connect"} OpenCode Console under <a class="btn-link" href="${serverHref(data.id, "inference")}">Inference</a> to load its remote MCP servers automatically.</span></div>`;

	const search = mcpSearchForm(base(data) + "/mcp", data.mcpQuery, "Search servers");
	const actions = data.viewer.admin
		? h`${search}<a class="btn btn-primary" href="${base(data)}/mcp/connect">${icon("plus")} Connect</a>`
		: search;

	return card({
		title: "MCP servers",
		description: "Extra tools like searching Linear or reading a Notion page. A shared server uses one sign-in for everyone; a personal one uses the account of the person who asked.",
		action: actions,
		flush: true,
		body: h`${rows}${consoleNote}`,
	});
}

function mcpConnectRow(data: ServerPageData, entry: (typeof MCP_CATALOGUE)[number]): Markup {
	const linked = data.links.find((link) => link.catalogueId === entry.id || link.url.replace(/\/$/, "") === entry.url.replace(/\/$/, ""));
	const hosted = data.mcp.some(
		(server) =>
			server.name === entry.id &&
			!data.links.some((candidate) => candidate.name === server.name && candidate.enabled !== false),
	);
	const connectedBadge = linked
		? linked.enabled === false
			? badge("Disabled")
			: badge("Connected", "success")
		: hosted
			? badge("Connected", "success")
			: "";
	const href = linked
		? base(data) + "/mcp/" + encodeURIComponent(publicId(linked.id))
		: hosted
			? undefined
			: entry.auth === "oauth"
				? undefined
				: base(data) + "/mcp/connect/custom?catalogue=" + encodeURIComponent(entry.id);
	const action = hosted
		? ""
		: entry.auth === "oauth" && !linked
			? h`<form method="post" action="${base(data)}/mcp/add"><input type="hidden" name="catalogueId" value="${entry.id}"><input type="hidden" name="authentication" value="oauth"><button class="btn btn-outline btn-sm" type="submit" aria-label="Sign in to ${entry.name}">Sign in</button></form>`
			: href
				? icon("arrow-right", "row-arrow")
				: "";
	const title = href
		? h`<a class="row-stretch-link truncate" href="${href}">${entry.name}</a>`
		: h`<span class="truncate">${entry.name}</span>`;

	return h`<div class="row${href ? " row-link row-stretch" : ""} mcp-row"><span class="mark mark-tone tone-${entry.tone}">${entry.name.charAt(0).toUpperCase()}</span><div class="row-main"><div class="row-title">${title}${connectedBadge}</div><div class="row-sub">${entry.description}</div></div><div class="row-actions">${action}</div></div>`;
}

function mcpConnect(data: ServerPageData): Markup {
	const query = (data.mcpQuery ?? "").trim().toLowerCase();
	const entries = MCP_CATALOGUE.filter(
		(entry) => !query || entry.name.toLowerCase().includes(query) || entry.description.toLowerCase().includes(query),
	);
	const rows = entries.length
		? h`<div class="rows">${entries.map((entry) => mcpConnectRow(data, entry))}</div>`
		: h`<div class="panel-body">${emptyState({ icon: "search", title: "No servers match", description: "Add any remote MCP endpoint with a custom server instead." })}</div>`;

	if (!data.viewer.admin) {
		return detailShell(
			data,
			{
				section: "mcp",
				title: "Connect a server",
				description: "Only an admin can add servers to this agent.",
			},
			alert("info", "Ask an admin of this server to add it."),
		);
	}

	return detailShell(
		data,
		{
			section: "mcp",
			title: "Connect a server",
			description: "Well-known servers sign in with OAuth or an API key. Anything else can be added as a custom server.",
			actions: h`${mcpSearchForm(base(data) + "/mcp/connect", data.mcpQuery, "Search servers")}<a class="btn btn-primary" href="${base(data)}/mcp/connect/custom">${icon("plus")} Custom server</a>`,
		},
		h`<section class="panel">${rows}</section>`,
	);
}

function mcpAuthValue(selected: string | undefined): "automatic" | "none" | "api" | "oauth" {
	if (selected === "token" || selected === "api") return "api";
	if (selected === "none" || selected === "oauth") return selected;

	return "automatic";
}

function mcpAuthOptions(selected: string | undefined): Markup {
	const value = mcpAuthValue(selected);
	const options = [
		["automatic", "Automatic"],
		["none", "None"],
		["api", "API key"],
		["oauth", "OAuth sign-in"],
	] as const;

	return h`${options.map(([key, label]) => option(key, label, value === key))}`;
}

const MCP_AUTH_SCRIPT = raw(
	'<script>(function(){var select=document.getElementById("mcpAuth");if(!select)return;var panels=document.querySelectorAll("[data-auth-panel]");var token=document.getElementById("mcpToken");function sync(){var value=select.value;Array.prototype.forEach.call(panels,function(panel){panel.hidden=panel.getAttribute("data-auth-panel")!==value;});if(token)token.required=value==="api";}select.addEventListener("change",sync);sync();})();</script>',
);

function mcpCustom(data: ServerPageData): Markup {
	const entry = catalogueEntry(data.mcpCatalogue);
	const auth = entry?.auth;
	const title = entry ? "Add " + entry.name : "Add a custom server";
	const selectedAuth = mcpAuthValue(auth);
	const back = { label: "Connect a server", href: base(data) + "/mcp/connect" };

	if (!data.viewer.admin) {
		return detailShell(
			data,
			{
				section: "mcp",
				title,
				description: "Only an admin can add servers to this agent.",
				back,
			},
			alert("info", "Ask an admin of this server to add it."),
		);
	}

	const panel = (name: "automatic" | "none" | "api" | "oauth", content: Markup): Markup =>
		h`<div class="mcp-auth-panel stack-sm" data-auth-panel="${name}"${name === selectedAuth ? "" : raw(" hidden")}>${content}</div>`;
	const apiPanel = panel(
		"api",
		h`<div class="field"><label class="label" for="mcpToken">API key</label><input class="input" id="mcpToken" name="token" type="password" autocomplete="off" placeholder="Paste the key" aria-describedby="mcpToken-hint"${selectedAuth === "api" ? raw(" required") : ""}></div><p class="hint" id="mcpToken-hint">For a personal server this key only checks that the server answers; each member connects their own later.</p><div class="form-grid two"><div class="field"><label class="label" for="mcpHeader">Header name</label><input class="input" id="mcpHeader" name="header" value="Authorization" autocomplete="off"></div><div class="field"><label class="label" for="mcpSendAs">Send key as</label><select class="select" id="mcpSendAs" name="sendAs"><option value="bearer">Bearer token</option><option value="raw">Raw header value</option></select></div></div>`,
	);
	const oauthPanel = panel(
		"oauth",
		h`<div class="field"><label class="label" for="mcpOauthScope">OAuth scopes <span class="muted">Optional</span></label><input class="input" id="mcpOauthScope" name="oauthScope" placeholder="Server default" value="${entry?.scope ?? ""}" aria-describedby="mcpOauthScope-hint"><p class="hint" id="mcpOauthScope-hint">Leave empty to request the server's default scopes.</p></div>`,
	);
	const automaticPanel = panel(
		"automatic",
		h`<p class="hint">Eryn checks the server first. If it asks for a sign-in, OAuth starts; otherwise it connects without credentials.</p>`,
	);
	const nonePanel = panel(
		"none",
		h`<p class="hint">No credentials are sent. Use this only for a server that needs no sign-in.</p>`,
	);

	return detailShell(
		data,
		{
			section: "mcp",
			title,
			description: entry?.description ?? "Point the agent at any remote MCP endpoint.",
			back,
		},
		h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark ${entry ? "mark-tone tone-" + entry.tone : "mark-mcp"}">${entry ? entry.name.charAt(0).toUpperCase() : brandIcon("mcp")}</span><div><h2 class="provider-name">${entry?.name ?? "Custom server"}</h2><div class="provider-meta">${entry?.url ?? "A remote MCP endpoint"}</div></div></div></div><div class="panel-body"><form method="post" action="${base(data)}/mcp/add" class="form-grid">${entry ? h`<input type="hidden" name="catalogueId" value="${entry.id}"><input type="hidden" name="description" value="${entry.description}">` : ""}<div class="field"><label class="label" for="mcpUrl">URL</label><input class="input" id="mcpUrl" name="url" type="url" placeholder="https://mcp.example.com/mcp" value="${entry?.url ?? ""}" required${entry ? raw(" readonly") : ""}></div><div class="form-grid two"><div class="field"><label class="label" for="mcpName">Name <span class="muted">Optional</span></label><input class="input" id="mcpName" name="name" placeholder="Docs search" value="${entry?.name ?? ""}" autocomplete="off"></div><div class="field"><label class="label" for="mcpSlug">Slug <span class="muted">Optional</span></label><input class="input" id="mcpSlug" name="slug" placeholder="docs_search" value="${entry?.id ?? ""}" autocomplete="off" aria-describedby="mcpSlug-hint"><p class="hint" id="mcpSlug-hint">The prefix on this server's tools.</p></div></div><fieldset class="field"><legend class="label">Who is this for?</legend><label class="check"><input type="radio" name="linkScope" value="shared" checked><span><strong>Shared</strong> — one sign-in is used for everyone. Access rules like <span class="mono">linear_*</span> decide who may use it.</span></label><label class="check"><input type="radio" name="linkScope" value="personal"><span><strong>Personal</strong> — each member connects their own account, and the agent uses the account of the person who asked. A server that needs no sign-in is better shared.</span></label></fieldset><div class="field field-narrow"><label class="label" for="mcpAuth">Authentication</label><select class="select" id="mcpAuth" name="authentication">${mcpAuthOptions(auth)}</select></div>${automaticPanel}${nonePanel}${apiPanel}${oauthPanel}<div class="field field-narrow"><label class="label" for="mcpElicitation">Approvals</label><select class="select" id="mcpElicitation" name="elicitation"><option value="chat">In this chat</option><option value="browser">Browser</option><option value="agent">Agent</option><option value="off">Off</option></select></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Add server</button><a class="btn btn-ghost" href="${base(data)}/mcp/connect">Cancel</a></div></form></div></section>${MCP_AUTH_SCRIPT}`,
	);
}

function toolRows(link: PublicLink, tools: PublicLink["tools"], emptyDescription: string): Markup {
	const items = tools ?? [];

	if (items.length === 0) {
		return h`<div class="panel-body">${emptyState({ icon: "plug", title: "No tools listed", description: emptyDescription })}</div>`;
	}

	return h`<div class="rows">${items.map(
		(tool) =>
			h`<div class="row"><div class="row-main"><div class="row-title"><span class="truncate">${tool.title ?? tool.name}</span>${tool.readOnly ? badge("Read-only", "success") : ""}${tool.destructive ? badge("Destructive", "destructive") : ""}</div><div class="row-sub">${tool.description ?? "No description."}</div><div class="row-sub"><span class="mono">${link.name}_${tool.name}</span></div></div></div>`,
	)}</div>`;
}

/** The shared sign-in form: one credential the whole server uses. */
function sharedSignInPanel(data: ServerPageData, link: PublicLink): Markup {
	const credential = link.credential ?? "none";
	const usesOAuth = link.auth === "oauth" || credential === "oauth";
	const usesToken = link.auth === "token" || credential === "token";

	const keyForm = h`<details class="disclosure"${credential === "token" ? "" : raw(" open")}><summary>${icon("chevron-right")} ${credential === "token" ? "Replace API key" : "Add API key"}</summary><div class="disclosure-body"><form method="post" action="${base(data)}/mcp/token" class="form-grid"><input type="hidden" name="id" value="${link.id}"><div class="field"><label class="label" for="mcpToken">API key</label><input class="input" id="mcpToken" name="token" type="password" autocomplete="off" required></div><div class="form-grid two"><div class="field"><label class="label" for="mcpHeader">Header name</label><input class="input" id="mcpHeader" name="header" value="${link.header ?? "Authorization"}" autocomplete="off"></div><div class="field"><label class="label" for="mcpSendAs">Send key as</label><select class="select" id="mcpSendAs" name="sendAs">${option("bearer", "Bearer token", !rawKey(link))}${option("raw", "Raw header value", rawKey(link))}</select></div></div><button class="btn btn-outline btn-sm" type="submit">Save key</button></form></div></details>`;

	const disconnect = h`<form method="post" action="${base(data)}/mcp/disconnect"><input type="hidden" name="id" value="${link.id}"><button class="btn-link danger" type="submit">Disconnect</button></form>`;

	const credentials = usesOAuth
		? h`<div class="stack-sm"><p class="hint">${credential === "oauth" ? "Signed in with OAuth. The access token is refreshed automatically." : "No OAuth token is stored. Reconnect to authorise this server again."}</p><div class="form-actions"><form method="post" action="${base(data)}/mcp/reconnect"><input type="hidden" name="id" value="${link.id}"><button class="btn btn-outline btn-sm" type="submit">Reconnect</button></form>${credential === "oauth" ? disconnect : ""}</div></div>`
		: usesToken
			? h`<div class="stack-sm"><p class="hint">${credential === "token" ? h`The API key travels in <span class="mono">${link.header ?? "Authorization"}</span>.` : "No API key is stored."}</p>${keyForm}${credential === "token" ? disconnect : ""}</div>`
			: h`<p class="hint">This server does not use credentials.</p>`;

	return h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Sign-in</h2><div class="panel-desc">One sign-in, used for everyone who may call this server.</div></div><span class="badge">${mcpAuthLabel(link)}</span></div><div class="panel-body">${credentials}</div></section>`;
}

/** A personal server's panel: connect or forget the viewer's own account. */
function personalAccountPanel(data: ServerPageData, link: PublicLink): Markup {
	const connected = link.credential !== "none";
	const needsAuth = link.auth !== "none";
	const connectAction = base(data) + "/mcp/personal/connect";
	const disconnectAction = base(data) + "/mcp/personal/disconnect";
	const hidden = h`<input type="hidden" name="id" value="${link.id}">`;
	const oauth = h`<form method="post" action="${connectAction}">${hidden}<button class="btn btn-primary btn-sm" type="submit">${icon("external")} Connect with OAuth</button></form>`;
	const tokenField = h`<div class="field"><label class="label" for="personalToken">API key</label><input class="input" id="personalToken" name="token" type="password" autocomplete="off" placeholder="Paste your key" required></div>`;
	const tokenForm = (label: string, open: boolean): Markup =>
		h`<details class="disclosure"${open ? raw(" open") : ""}><summary>${icon("chevron-right")} ${label}</summary><div class="disclosure-body"><form method="post" action="${connectAction}" class="form-grid">${hidden}${tokenField}<button class="btn btn-outline btn-sm" type="submit">Save key</button></form></div></details>`;
	const disconnect = h`<form method="post" action="${disconnectAction}">${hidden}<button class="btn-link danger" type="submit">Disconnect</button></form>`;

	let body: Markup;

	if (connected) {
		body = h`<div class="stack-sm"><p class="hint">Connected with ${link.credential === "oauth" ? "OAuth" : "an API key"}. Calls use your account when you are the one asking.</p><div class="form-actions">${disconnect}</div>${link.credential === "token" ? tokenForm("Replace API key", false) : ""}</div>`;
	} else {
		const start = link.auth === "token" || !needsAuth ? "" : oauth;
		const hint = needsAuth
			? "Each member connects their own account. Calls to this server use the account of the person who asked."
			: "This server lists no sign-in. If it asks for a key, add yours below.";

		body = h`<div class="stack-sm"><p class="hint">${hint}</p><div class="form-actions">${start}</div>${tokenForm(link.auth === "token" ? "Add your API key" : "Use an API key", link.auth === "token")}</div>`;
	}

	return h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Your account</h2><div class="panel-desc">This server is personal, so your own sign-in is what it uses when you ask.</div></div>${connected ? badge("Connected", "success", true) : badge("Not connected", "warning")}</div><div class="panel-body">${body}</div></section>`;
}

function serverSettingsPanel(data: ServerPageData, link: PublicLink): Markup {
	return h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Server</h2><div class="panel-desc">The name and description shown in the console.</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/mcp/update" class="form-grid"><input type="hidden" name="id" value="${link.id}"><div class="field"><label class="label" for="mcpName">Name</label><input class="input" id="mcpName" name="name" value="${link.title ?? humanize(link.name)}" autocomplete="off"></div><div class="field"><label class="label" for="mcpDescription">Description</label><input class="input" id="mcpDescription" name="description" value="${link.description ?? ""}" autocomplete="off"></div><div class="field"><label class="label" for="mcpElicitation">Approvals</label><select class="select" id="mcpElicitation" name="elicitation">${option("chat", "In this chat", link.elicitation === "chat" || !link.elicitation)}${option("browser", "Browser", link.elicitation === "browser")}${option("agent", "Agent", link.elicitation === "agent")}${option("off", "Off", link.elicitation === "off")}</select></div><label class="check"><input type="hidden" name="enabled" value="off"><input type="checkbox" name="enabled" value="on"${link.enabled !== false ? raw(" checked") : ""}> Enabled for the agent</label><div class="form-actions"><button class="btn btn-primary" type="submit">Save changes</button></div></form></div></section>`;
}

function connectionPanel(link: PublicLink, host: McpStatusEntry | undefined): Markup {
	return h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Connection</h2><div class="panel-desc">Stable identifiers for this server.</div></div></div><div class="rows"><div class="row"><span class="mark">${icon("globe")}</span><div class="row-main"><div class="row-title">URL</div><div class="row-sub"><span class="mono">${link.url}</span></div></div></div><div class="row"><span class="mark">${icon("code")}</span><div class="row-main"><div class="row-title">Tool prefix</div><div class="row-sub"><span class="mono">${link.name}_</span></div></div></div><div class="row"><span class="mark">${icon("shield")}</span><div class="row-main"><div class="row-title">Scope</div><div class="row-sub">${link.scope === "personal" ? "Personal: each member connects their own account." : "Shared: one sign-in is used for everyone."}</div></div></div>${link.oauthScope ? h`<div class="row"><span class="mark">${icon("key")}</span><div class="row-main"><div class="row-title">OAuth scopes</div><div class="row-sub"><span class="mono">${link.oauthScope}</span></div></div></div>` : ""}<div class="row"><span class="mark">${icon("clock")}</span><div class="row-main"><div class="row-title">Last checked</div><div class="row-sub">${link.checkedAt ? new Date(link.checkedAt).toISOString() : "Never"}</div></div></div>${host ? h`<div class="row"><span class="mark">${icon("plug")}</span><div class="row-main"><div class="row-title">Agent</div><div class="row-sub">${host.error ?? "Loaded by the embedded host."}</div></div>${mcpStatusBadge(host.status)}</div>` : ""}</div></section>`;
}

function mcpDetail(data: ServerPageData): Markup {
	const detail = data.mcpDetail;

	if (!detail) {
		return h`${emptyState({ icon: "plug", title: "Server not found", description: "It may have been removed." })}`;
	}

	const link = detail.link;
	const probe = detail.probe;
	const admin = data.viewer.admin;
	const personal = link.scope === "personal";
	const enabled = link.enabled !== false;
	const host = enabled ? data.mcp.find((entry) => entry.name === link.name) : undefined;
	const tools = probe.ok ? probe.tools : link.tools;
	const test =
		admin && !personal
			? h`<form class="inline" method="post" action="${base(data)}/mcp/test"><input type="hidden" name="id" value="${link.id}"><button class="btn btn-outline" type="submit">${icon("refresh")} Test server</button></form>`
			: h``;
	const signIn = personal
		? personalAccountPanel(data, link)
		: admin
			? sharedSignInPanel(data, link)
			: h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Sign-in</h2><div class="panel-desc">This server is shared: an admin signs in once for everyone.</div></div><span class="badge">${mcpAuthLabel(link)}</span></div><div class="panel-body"><p class="hint">${link.credential === "none" ? "It is not signed in yet. An admin can connect it from this page." : "It is connected, and calls use the shared sign-in."}</p></div></section>`;
	const server = admin
		? serverSettingsPanel(data, link)
		: h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Server</h2><div class="panel-desc">How this server appears in the console.</div></div></div><div class="rows"><div class="row"><div class="row-main"><div class="row-title">Name</div><div class="row-sub">${link.title ?? humanize(link.name)}</div></div></div><div class="row"><div class="row-main"><div class="row-title">Description</div><div class="row-sub">${link.description ?? "No description."}</div></div></div><div class="row"><div class="row-main"><div class="row-title">Approvals</div><div class="row-sub">${humanize(link.elicitation ?? "chat")}</div></div></div></div></section>`;
	const remove = admin
		? h`<section class="panel card-danger"><div class="panel-head"><div><h2 class="panel-title">Danger zone</h2><div class="panel-desc">Deleting revokes the credentials and removes the tools immediately.</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/mcp/remove"><input type="hidden" name="id" value="${link.id}"><button class="btn btn-danger" type="submit">${icon("trash")} Delete server</button></form></div></section>`
		: "";

	return detailShell(
		data,
		{
			section: "mcp",
			title: link.title ?? humanize(link.name),
			description: link.description ?? link.url,
			meta: h`${enabled ? badge("Enabled", "success") : badge("Disabled")}${scopeBadge(link)}${badge(mcpAuthLabel(link), "outline")}${host ? mcpStatusBadge(host.status) : ""}`,
			actions: test,
		},
		h`${probe.ok ? "" : alert("destructive", probe.error ?? "The server did not answer. Showing the last tools it listed.")}${signIn}<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Tools</h2><div class="panel-desc">What this server exposes to the agent.</div></div><span class="badge">${tools?.length ?? 0}</span></div>${toolRows(link, tools, personal ? "Tools appear once a member connects an account." : admin ? "Run Test server to ask it what it offers." : "No tools are listed yet.")}</section><div class="split">${server}${connectionPanel(link, host)}</div>${remove}`,
	);
}

/** The MCP sub-pages: connect, the custom-server form, and one server's detail page. */
export function mcp(data: ServerPageData): Markup {
	const view: McpView = data.mcpView ?? "detail";

	if (view === "connect") return mcpConnect(data);
	if (view === "custom") return mcpCustom(data);

	return mcpDetail(data);
}

/** A loader runs before the page is built, so the viewer arrives on the scope. */
function viewerIdOf(scope: SectionScope): string | undefined {
	const viewer = (scope as SectionScope & { readonly viewer?: { readonly userId?: string } }).viewer;

	return typeof viewer?.userId === "string" ? viewer.userId : undefined;
}

export async function prepare({ target, options }: SectionRequest): Promise<void> {
	if (!options.mcpView) await target.wake().catch(() => undefined);
}

export async function load(scope: SectionScope): Promise<SectionData> {
	const { target, url, options } = scope;
	const links = await target.links(viewerIdOf(scope));

	if (!options.mcpId) return { links };
	const link = links.find((entry) => entry.id === options.mcpId || publicId(entry.id) === options.mcpId);

	if (!link) return { links, missing: true };

	// A personal link has no shared credential to probe with: show the tools a
	// member's account has already taught it.
	if (link.scope === "personal") {
		return { links, mcpDetail: { link, probe: { ok: true, tools: link.tools ?? [] } } };
	}

	if (url.searchParams.get("tested") === "1") {
		return { links, mcpDetail: { link, probe: { ok: true, tools: link.tools ?? [] } } };
	}

	const probed = await target.linkProbe(options.mcpId).catch(() => undefined);

	if (!probed) return { links, missing: true };

	return { links, mcpDetail: { link: { ...probed.link, credential: link.credential }, probe: probed.probe } };
}

export function mcpDetailPath(id: string, linkId: string): string {
	// The detail page keeps its /mcp/<id> URL; the list lives on the MCP tab.
	return "/console/servers/" + encodeURIComponent(publicId(id)) + "/mcp/" + encodeURIComponent(publicId(linkId));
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

async function addMcpLink({ env, id, origin, user, fields }: ActionInput): Promise<Done> {
	const entry = catalogueEntry(field(fields, "catalogueId") || undefined);
	const authentication = field(fields, "authentication");
	const token = field(fields, "token").trim();
	const sendAs = field(fields, "sendAs");
	const url = (entry?.url ?? field(fields, "url")).trim();

	if (!url) throw botError("Enter the address of the MCP server.");
	const scope = field(fields, "linkScope") === "personal" ? "personal" : "shared";
	const auth = authentication ? mcpAuthOf(authentication) : entry?.auth;

	if (scope === "personal" && auth === "none") {
		throw botError("A server that needs no sign-in should be shared, because a personal server still needs a credential from each member.");
	}

	const input: Mutable<LinkInput> = {
		url,
		scope,
		ownerUserId: user.id,
		token: token || undefined,
		auth,
		header: field(fields, "header").trim() || undefined,
		prefix: token ? (sendAs === "raw" ? "" : "Bearer ") : undefined,
		oauthScope: field(fields, "oauthScope").trim() || entry?.scope,
		enabled: true,
		catalogueId: entry?.id,
		source: entry ? "catalogue" : "manual",
		elicitation: elicitationOf(field(fields, "elicitation")),
	};
	const slug = field(fields, "slug").trim() || entry?.id || "";
	const title = field(fields, "name").trim() || entry?.name;
	const description = field(fields, "description").trim() || entry?.description;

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

	if (!token) throw botError("Enter the API key this server asks for.");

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

export const actions: ActionMap = {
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
	"mcp/personal/connect": async ({ env, id, origin, user, fields }) => {
		const linkId = field(fields, "id");

		if (!linkId) throw botError("Choose an MCP server to connect.");
		const token = field(fields, "token").trim();
		const { signIn } = await fromWorker(env, origin).server(id).connectPersonal(linkId, user.id, token || undefined);

		if (signIn) return { external: signIn };

		return { ok: "Your account is connected.", redirect: mcpDetailPath(id, linkId) };
	},
	"mcp/personal/disconnect": async ({ env, id, origin, user, fields }) => {
		const linkId = field(fields, "id");

		if (!linkId) throw botError("Choose an MCP server to disconnect.");

		await fromWorker(env, origin).server(id).disconnectPersonal(linkId, user.id);

		return { ok: "Your account was disconnected.", redirect: mcpDetailPath(id, linkId) };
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
};

/** Personal actions a non-admin member may run. Each handler checks the poster owns what it changes. */
export const memberActions: ReadonlySet<string> = new Set<string>(["mcp/personal/connect", "mcp/personal/disconnect"]);
