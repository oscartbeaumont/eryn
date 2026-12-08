/**
 * The browser console's document, shell and shared pieces.
 *
 * Server-rendered HTML with ordinary form posts. There is no client bundle to
 * keep in sync and no state to hydrate: an action is a POST, and the answer is
 * a redirect to the page that shows the result.
 */

import { icon } from "./icons.ts";
import type { IconName } from "./icons.ts";
import { escapeHtml, h, raw } from "./markup.ts";
import type { Markup } from "./markup.ts";
import { CONSOLE_CSS } from "./styles.ts";

export { escapeHtml };

/** The settings sections, and where each one lives under a server. */
export const SERVER_SECTIONS = [
	{ id: "overview", label: "Overview", icon: "servers" },
	{ id: "connections", label: "Connections", icon: "link" },
	{ id: "access", label: "Access", icon: "shield" },
	{ id: "automations", label: "Automations", icon: "clock" },
	{ id: "inference", label: "Inference", icon: "sparkles" },
	{ id: "mcp", label: "MCP servers", icon: "plug" },
	{ id: "configuration", label: "Configuration", icon: "code" },
	{ id: "settings", label: "Settings", icon: "settings" },
] as const satisfies ReadonlyArray<{ id: string; label: string; icon: IconName }>;

export type ServerSection = (typeof SERVER_SECTIONS)[number]["id"];

export function isServerSection(value: string): value is ServerSection {
	return SERVER_SECTIONS.some((section) => section.id === value);
}

export function sectionLabel(section: ServerSection): string {
	return SERVER_SECTIONS.find((entry) => entry.id === section)?.label ?? "Overview";
}

export function serverHref(id: string, section: ServerSection = "overview"): string {
	const base = "/console/servers/" + encodeURIComponent(id);

	return section === "overview" ? base : base + "/" + section;
}

export interface PageOptions {
	readonly title: string;
	readonly body: Markup;
	readonly description?: string;
	readonly bodyClass?: string;
	/** Re-request the page after this many seconds. */
	readonly refresh?: number;
	/** Where the refresh goes; the current URL when omitted. */
	readonly refreshUrl?: string;
}

export function page(options: PageOptions): string {
	const description = options.description
		? '<meta name="description" content="' + escapeHtml(options.description) + '">'
		: "";

	return [
		"<!doctype html>",
		'<html lang="en">',
		"<head>",
		'<meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
		'<meta name="color-scheme" content="dark">',
		'<meta name="theme-color" content="#08080a">',
		'<link rel="icon" href="/favicon.ico">',
		'<link rel="icon" type="image/png" href="/brand/icon-64.png" sizes="64x64">',
		'<link rel="apple-touch-icon" href="/brand/apple-touch-icon.png">',
		description,
		"<title>" + escapeHtml(options.title) + " · Eryn</title>",
		...(options.refresh
			? [
					'<meta http-equiv="refresh" content="' +
						options.refresh +
						(options.refreshUrl ? ";url=" + escapeHtml(options.refreshUrl) : "") +
						'">',
				]
			: []),
		"<style>" + CONSOLE_CSS + "</style>",
		"</head>",
		'<body class="' + escapeHtml(options.bodyClass ?? "") + '">',
		options.body.value,
		"</body>",
		"</html>",
	].join("\n");
}

export function html(value: Markup | string, status = 200): Response {
	return new Response(typeof value === "string" ? value : value.value, {
		status,
		headers: {
			"content-type": "text/html; charset=utf-8",
			"cache-control": "no-store",
			"x-content-type-options": "nosniff",
			"referrer-policy": "same-origin",
		},
	});
}

/** A small tracked label. */
export function badge(label: string, tone: "default" | "ok" | "warn" | "danger" | "info" | "solid" = "default", dot = false): Markup {
	const cls = tone === "default" ? "badge" : "badge badge-" + tone;

	return h`<span class="${cls}">${dot ? raw('<span class="dot"></span>') : ""}${label}</span>`;
}

/** An inline message with an icon; the tone carries the meaning. */
export function alert(
	tone: "ok" | "error" | "warn" | "info" | "neutral",
	message: string,
	title?: string,
): Markup {
	const cls = tone === "neutral" ? "alert" : "alert alert-" + tone;
	const iconName: IconName = tone === "error" || tone === "warn" ? "alert" : tone === "ok" ? "check" : "info";

	return h`<div class="${cls}" role="${tone === "error" ? "alert" : "status"}">${icon(iconName)}<div class="alert-body">${title ? h`<strong>${title}</strong> ` : ""}${message}</div></div>`;
}

export function emptyState(input: {
	icon: IconName;
	title: string;
	description: Markup | string;
	action?: Markup;
}): Markup {
	return h`<div class="empty"><div class="empty-icon">${icon(input.icon)}</div><div class="empty-title">${input.title}</div><div class="empty-desc">${input.description}</div>${input.action ? h`<div class="empty-action">${input.action}</div>` : ""}</div>`;
}

export function option(value: string, label: string, selected = false): Markup {
	return h`<option value="${value}"${selected ? raw(' selected') : ""}>${label}</option>`;
}

function brand(href = "/"): Markup {
	return h`<a class="brand" href="${href}" aria-label="Eryn home"><img src="/brand/icon-64.png" alt="" width="28" height="28"><span class="brand-word">eryn</span></a>`;
}

function initial(value: string): string {
	return value.trim().charAt(0).toUpperCase() || "?";
}

function siteUser(email: string): Markup {
	return h`<details class="user-menu"><summary class="user-trigger" aria-label="Account"><span class="account-avatar" aria-hidden="true">${initial(email)}</span>${icon("chevron-down", "user-chevron")}</summary><div class="user-popover"><div class="user-popover-email truncate" title="${email}">${email}</div><form method="post" action="/logout"><button class="user-menu-item" type="submit">${icon("log-out")} Log out</button></form></div></details>`;
}

function headLink(input: { href: string; label: string; icon: IconName }): Markup {
	return h`<a class="head-link" href="${input.href}" aria-label="${input.label}" title="${input.label}" rel="noreferrer">${icon(input.icon)}</a>`;
}

function serverTab(input: { href: string; label: string; active: boolean }): Markup {
	return h`<a class="server-tab" href="${input.href}"${input.active ? raw(' aria-current="page"') : ""}>${input.label}</a>`;
}

export interface ShellServer {
	readonly id: string;
	readonly name: string;
}

export interface AppShellInput {
	readonly title: string;
	readonly email: string;
	readonly content: Markup;
	/** Redraw the whole document after this many seconds (pending OAuth). */
	readonly refresh?: number;
	readonly refreshUrl?: string;
	/** The server whose console is open; absent on the server list. */
	readonly server?: ShellServer;
	readonly section?: ServerSection;
}

/** The console frame: primary navigation, server tabs and content column. */
export function appShell(input: AppShellInput): Response {
	const { server } = input;
	const current = input.section ?? "overview";
	const siteHeader = h`<header class="site-head"><div class="site-head-inner">${brand("/console")}<div class="site-head-end"><div class="head-links">${headLink({ href: "https://github.com/oscartbeaumont/eryn", label: "GitHub", icon: "github" })}${headLink({ href: "/", label: "Website", icon: "globe" })}</div>${siteUser(input.email)}</div></div></header>`;
	const serverHeader = server
		? h`<div class="server-head"><div class="server-head-inner"><a class="server-back" href="/console">${icon("arrow-right", "flip")} All servers</a><div class="server-title-row"><span class="server-avatar" aria-hidden="true">${initial(server.name)}</span><div class="server-identity"><a class="server-name truncate" href="${serverHref(server.id)}" title="${server.name}">${server.name}</a><div class="server-meta"><span class="mono">${server.id}</span></div></div></div><nav class="server-tabs" aria-label="Server sections">${SERVER_SECTIONS.map((entry) =>
				serverTab({ href: serverHref(server.id, entry.id), label: entry.label, active: entry.id === current }),
			)}</nav></div></div>`
		: "";
	const body = h`<div class="app"><a class="skip-link" href="#main">Skip to content</a>${siteHeader}${serverHeader}<main id="main" class="content">${input.content}</main></div>`;

	return html(
		page({
			title: input.title,
			body,
			refresh: input.refresh,
			refreshUrl: input.refreshUrl,
		}),
	);
}

function authShell(input: { content: Markup; title: string; description?: string }): Response {
	const body = h`<div class="auth-body"><header class="auth-head">${brand()}<nav class="auth-links" aria-label="Site"><a href="/">Website</a><a class="hide-sm" href="https://github.com/oscartbeaumont/eryn" rel="noreferrer">GitHub</a></nav></header><main class="auth-main">${input.content}</main><footer class="auth-foot"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="mailto:oscar@otbeaumont.me">Contact</a></footer></div>`;

	return html(
		page({
			title: input.title,
			description: input.description,
			body,
		}),
	);
}

/** A public page with the console header and footer: legal text, MCP status. */
export function publicShell(input: {
	readonly title: string;
	readonly description?: string;
	readonly content: Markup;
	/** Centre a single card instead of showing a reading column. */
	readonly narrow?: boolean;
	readonly cacheControl?: string;
	readonly status?: number;
}): Response {
	const content = h`<div class="public-body"><header class="public-head">${brand()}<nav class="public-nav" aria-label="Site"><a href="/">Home</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="mailto:oscar@otbeaumont.me">Contact</a></nav></header><main class="public-main${input.narrow ? " narrow" : ""}">${input.content}</main><footer class="public-foot"><span>Eryn</span><span>Created by <a href="https://otbeaumont.me" rel="noreferrer">Oscar Beaumont</a></span></footer></div>`;

	return new Response(
		page({
			title: input.title,
			description: input.description,
			body: content,
		}),
		{
			status: input.status ?? 200,
			headers: {
				"content-type": "text/html; charset=utf-8",
				"cache-control": input.cacheControl ?? "no-store",
				"x-content-type-options": "nosniff",
				"referrer-policy": "same-origin",
			},
		},
	);
}

export function loginPage(input: {
	error?: string;
	sent?: boolean;
	email?: string;
}): Response {
	const email = input.email ?? "";
	const form = input.sent
		? h`<form method="post" action="/verify" class="form-grid"><input type="hidden" name="email" value="${email}"><div class="field"><label class="label" for="code">Six-digit code</label><input class="input" id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autocomplete="one-time-code" autofocus><p class="hint">Sent to ${email || "your email"}.</p></div><button class="btn btn-primary btn-block" type="submit">Sign in</button><a class="btn-link" href="/login">Use a different email</a></form>`
		: h`<form method="post" action="/login" class="form-grid"><div class="field"><label class="label" for="email">Email</label><input class="input" id="email" name="email" type="email" required autocomplete="email" placeholder="you@example.com" autofocus><p class="hint">We send a six-digit code. No password.</p></div><button class="btn btn-primary btn-block" type="submit">Send code</button></form>`;

	const content = h`<section class="auth-card"><img class="auth-mark" src="/brand/icon-64.png" alt="" width="50" height="50"><h1>${input.sent ? "Check your email" : "Sign in to Eryn"}</h1><p class="lede">${input.sent ? "Enter the code we sent to finish signing in." : "Your personal agent, its workspace, and the conversations it can reach."}</p>${input.error ? alert("error", input.error) : ""}${input.sent && !input.error ? alert("ok", "A code is on its way.") : ""}<div class="auth-form">${form}</div></section>`;

	return authShell({
		title: input.sent ? "Check your email" : "Sign in",
		description: "Sign in to your Eryn console.",
		content,
	});
}

export interface ServerSummary {
	readonly id: string;
	readonly name: string;
	readonly model?: string;
	readonly ready?: boolean;
	readonly conversations?: number;
	readonly connections?: number;
	readonly discord?: number;
	readonly imessage?: number;
	readonly mcp?: number;
}

function dashboardStat(label: string, value: string | number, hint?: string): Markup {
	return h`<div class="stat"><div class="stat-label">${label}</div><div class="stat-value">${value}</div>${hint ? h`<div class="stat-hint truncate">${hint}</div>` : ""}</div>`;
}

function serverSummary(server: ServerSummary): string {
	const parts = [
		server.conversations === undefined ? undefined : server.conversations + " conversation" + (server.conversations === 1 ? "" : "s"),
		server.connections === undefined ? undefined : server.connections + " connection" + (server.connections === 1 ? "" : "s"),
	].filter((part): part is string => part !== undefined);

	return parts.join(" · ");
}

export function dashboardPage(input: {
	readonly email: string;
	readonly servers: readonly ServerSummary[];
	readonly error?: string;
}): Response {
	const count = input.servers.length;
	const running = input.servers.filter((server) => server.ready).length;
	const conversations = input.servers.reduce((total, server) => total + (server.conversations ?? 0), 0);
	const connections = input.servers.reduce((total, server) => total + (server.connections ?? 0), 0);
	const serverRows = count
		? input.servers.map((server) => {
				const summary = serverSummary(server);
				const kinds = [
					server.discord ? server.discord + " Discord" : undefined,
					server.imessage ? server.imessage + " iMessage" : undefined,
					server.mcp ? server.mcp + " MCP" : undefined,
				].filter((part): part is string => part !== undefined);

				return h`<a class="row row-link" href="${serverHref(server.id)}"><span class="mark" aria-hidden="true">${initial(server.name)}</span><span class="row-main"><span class="row-title"><span class="truncate" title="${server.name}">${server.name}</span>${server.ready ? badge("Running", "ok", true) : badge("Idle")}</span><span class="row-sub">${summary || "No conversations or connections yet"}${kinds.length ? " · " + kinds.join(", ") : ""}</span></span><span class="row-actions"><span class="code-chip">${server.model ?? "No model"}</span></span>${icon("arrow-right", "row-arrow")}</a>`;
			})
		: h`<div class="panel-body">${emptyState({
				icon: "servers",
				title: "No servers yet",
				description: "A server is one agent, its files, and the connections it can reach. Create the first one to get started.",
				action: h`<a class="btn btn-primary btn-sm" href="/console/new">${icon("plus")} Create server</a>`,
			})}</div>`;

	const content = h`<div class="page-enter stack"><header class="masthead"><div class="masthead-main"><div class="eyebrow">Console</div><h1>Servers</h1><p class="lede">Each server is one agent with its own workspace, inference, and connections.</p></div><div class="masthead-actions"><a class="btn btn-primary" href="/console/new">${icon("plus")} New server</a></div></header>${input.error ? alert("error", input.error) : ""}${count ? h`<div class="stats">${dashboardStat("Servers", count, count === 1 ? "One agent" : "Across your account")}${dashboardStat("Running", running, running ? "Hosts warm" : "All idle")}${dashboardStat("Conversations", conversations, "Where the agent can talk")}${dashboardStat("Connections", connections, "Discord, iMessage, MCP")}</div>` : ""}<section class="panel"><div class="panel-head"><div><div class="panel-title">Your servers</div><div class="panel-desc">${count === 0 ? "Nothing here yet." : count === 1 ? "One agent ready for work." : count + " agents ready for work."}</div></div><span class="badge">${count}</span></div><div class="rows">${serverRows}</div></section></div>`;

	return appShell({ title: "Servers", email: input.email, content });
}

/** The create-server form, away from the dashboard list. */
export function newServerPage(input: { readonly email: string; readonly error?: string }): Response {
	const content = h`<div class="page-enter stack"><header class="masthead"><div class="masthead-main"><div class="eyebrow">Console</div><h1>New server</h1><p class="lede">A server is one agent, its workspace, and every connection it can reach. Name it now; configure the rest from its console.</p></div><div class="masthead-actions"><a class="btn btn-ghost" href="/console">${icon("arrow-right", "flip")} All servers</a></div></header>${input.error ? alert("error", input.error) : ""}<section class="panel"><div class="panel-head"><div><div class="panel-title">Server details</div><div class="panel-desc">You can rename it later.</div></div></div><div class="panel-body"><form method="post" action="/console/servers" class="form-grid"><div class="field"><label class="label" for="name">Name</label><input class="input" id="name" name="name" placeholder="Work" required maxlength="80" autocomplete="off" autofocus></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Create server</button><a class="btn btn-ghost" href="/console">Cancel</a></div></form></div></section></div>`;

	return appShell({ title: "New server", email: input.email, content });
}
