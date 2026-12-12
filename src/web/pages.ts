/**
 * The browser console's document, shell and shared pieces.
 *
 * Server-rendered HTML with ordinary form posts. There is no client bundle to
 * keep in sync and no state to hydrate: an action is a POST, and the answer is
 * a redirect to the page that shows the result.
 */

import { alert, backLink, badge, card, emptyState, pageHeader, statTile } from "./components.ts";
import { icon } from "./icons.ts";
import type { IconName } from "./icons.ts";
import { escapeHtml, h, raw } from "./markup.ts";
import type { Markup } from "./markup.ts";
import { CONSOLE_CSS } from "./styles.ts";

export { alert, badge, emptyState, escapeHtml };

/** The settings sections, in sidebar order, with the group each sits under. */
export const SERVER_SECTIONS = [
	{ id: "overview", label: "Overview", icon: "servers", group: undefined },
	{ id: "model", label: "Model", icon: "sparkles", group: "Agent" },
	{ id: "mcp", label: "MCP servers", icon: "plug", group: "Agent" },
	{ id: "plugins", label: "Plugins", icon: "puzzle", group: "Agent" },
	{ id: "channels", label: "Channels", icon: "link", group: "Conversations" },
	{ id: "automations", label: "Automations", icon: "clock", group: "Conversations" },
	{ id: "members", label: "Members", icon: "users", group: "People" },
	{ id: "roles", label: "Roles", icon: "shield", group: "People" },
	{ id: "settings", label: "Settings", icon: "settings", group: "Server" },
] as const satisfies ReadonlyArray<{
	id: string;
	label: string;
	icon: IconName;
	group: string | undefined;
}>;

export type ServerSection = (typeof SERVER_SECTIONS)[number]["id"];

/** The sections a non-admin member still sees; the rest stay reachable by URL. */
const MEMBER_SECTIONS: ReadonlySet<ServerSection> = new Set(["overview", "mcp", "channels", "roles"]);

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
		'<meta name="theme-color" content="#10100f">',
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

export function option(value: string, label: string, selected = false): Markup {
	return h`<option value="${value}"${selected ? raw(' selected') : ""}>${label}</option>`;
}

function brand(href = "/"): Markup {
	return h`<a class="brand" href="${href}" aria-label="Eryn home"><img src="/brand/icon-64.png" alt="" width="28" height="28"><span class="brand-word">eryn</span></a>`;
}

function initial(value: string): string {
	return value.trim().charAt(0).toUpperCase() || "?";
}

/** One entry in a sidebar navigation group. */
interface NavItem {
	readonly id: ServerSection;
	readonly label: string;
	readonly icon: IconName;
	readonly group?: string;
}

/** The server switcher: the open server, and every server the person can open. */
function serverSwitcher(servers: readonly ShellServer[], server?: ShellServer): Markup {
	const rows = servers.map(
		(entry) =>
			h`<a class="switcher-item" href="${serverHref(entry.id)}"${entry.id === server?.id ? raw(' aria-current="page"') : ""}><span class="switcher-avatar" aria-hidden="true">${initial(entry.name)}</span><span class="truncate">${entry.name}</span></a>`,
	);

	return h`<details class="switcher"><summary class="switcher-trigger"><span class="switcher-avatar" aria-hidden="true">${server ? initial(server.name) : icon("servers")}</span><span class="switcher-name truncate">${server?.name ?? "All servers"}</span>${icon("chevron-down", "switcher-chevron")}</summary><div class="switcher-popover">${rows.length ? h`${rows}<div class="switcher-divider"></div>` : ""}<a class="switcher-item" href="/console"${server ? "" : raw(' aria-current="page"')}>${icon("servers")}<span class="truncate">All servers</span></a><a class="switcher-item" href="/console/new">${icon("plus")}<span class="truncate">New server</span></a></div></details>`;
}

/** A server's nav, in labelled groups. Non-admins see the short list. */
function serverNav(server: ShellServer & { readonly admin: boolean }, current: ServerSection): Markup {
	const items: NavItem[] = SERVER_SECTIONS.flatMap((entry) =>
		server.admin || MEMBER_SECTIONS.has(entry.id)
			? [
					{
						id: entry.id,
						label: !server.admin && entry.id === "roles" ? "Your role" : entry.label,
						icon: entry.icon,
						group: entry.group,
					},
				]
			: [],
	);
	const groups: Array<{ readonly label?: string; readonly items: NavItem[] }> = [];

	for (const item of items) {
		const last = groups.at(-1);

		if (last && last.label === item.group) last.items.push(item);
		else groups.push({ label: item.group, items: [item] });
	}

	return h`<nav class="nav" aria-label="Server">${groups.map(
		(group) =>
			h`<div class="nav-group">${group.label ? h`<div class="nav-group-label">${group.label}</div>` : ""}${group.items.map(
				(item) =>
					h`<a class="nav-item" href="${serverHref(server.id, item.id)}"${item.id === current ? raw(' aria-current="page"') : ""}>${icon(item.icon)}<span class="truncate">${item.label}</span></a>`,
			)}</div>`,
	)}</nav>`;
}

function accountItem(href: string, label: string, name: IconName, active: boolean): Markup {
	return h`<a class="nav-item" href="${href}"${active ? raw(' aria-current="page"') : ""}>${icon(name)}<span class="truncate">${label}</span></a>`;
}

/** The account pages, which sit outside any one server. */
function accountNav(current?: AppShellInput["account"]): Markup {
	return h`<nav class="nav" aria-label="Account"><div class="nav-group"><div class="nav-group-label">Account</div>${accountItem("/console/account", "Profile", "users", current === "profile")}${accountItem("/console/account/machines", "Machines", "terminal", current === "machines")}</div></nav>`;
}

/** The bottom of the sidebar: who is signed in, and the ways out. */
function sidebarFoot(email: string): Markup {
	return h`<div class="sidebar-foot"><span class="sidebar-email truncate" title="${email}">${email}</span><div class="sidebar-foot-row"><form method="post" action="/logout"><button class="btn-link" type="submit">${icon("log-out")} Log out</button></form><div class="sidebar-links"><a class="sidebar-link" href="/" aria-label="Website" title="Website">${icon("globe")}</a><a class="sidebar-link" href="https://github.com/oscartbeaumont/eryn" aria-label="GitHub" title="GitHub" rel="noreferrer">${icon("github")}</a></div></div></div>`;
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
	/** Every server the person can open, for the switcher. */
	readonly servers: readonly ShellServer[];
	/** The server whose console is open; absent on the server list and account pages. */
	readonly server?: ShellServer & { readonly admin: boolean };
	readonly section?: ServerSection;
	/** Which account page is open, when one is. */
	readonly account?: "profile" | "machines";
	/** Use the wider content column (the server list and Overview). */
	readonly wide?: boolean;
}

/** The console frame: a persistent sidebar beside the content column. */
export function appShell(input: AppShellInput): Response {
	const { server } = input;
	const current = input.section ?? "overview";
	const sidebar = h`<aside class="sidebar"><input type="checkbox" id="nav-toggle" class="nav-toggle" hidden><div class="sidebar-head">${brand("/console")}${serverSwitcher(input.servers, server)}<label class="menu-toggle" for="nav-toggle">${icon("menu")} Menu</label></div><div class="sidebar-body">${server ? serverNav(server, current) : ""}${accountNav(input.account)}${sidebarFoot(input.email)}</div></aside>`;
	const body = h`<div class="shell"><a class="skip-link" href="#main">Skip to content</a>${sidebar}<main id="main" class="content${input.wide ? " content-wide" : ""}">${input.content}</main></div>`;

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

	const content = h`<section class="auth-card"><img class="auth-mark" src="/brand/icon-64.png" alt="" width="50" height="50"><h1>${input.sent ? "Check your email" : "Sign in to Eryn"}</h1><p class="lede">${input.sent ? "Enter the code we sent to finish signing in." : "Your personal agent, its workspace, and the conversations it can reach."}</p>${input.error ? alert("destructive", input.error) : ""}${input.sent && !input.error ? alert("success", "A code is on its way.") : ""}<div class="auth-form">${form}</div></section>`;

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

				return h`<a class="row row-link" href="${serverHref(server.id)}"><span class="mark" aria-hidden="true">${initial(server.name)}</span><span class="row-main"><span class="row-title"><span class="truncate" title="${server.name}">${server.name}</span>${server.ready ? badge("Running", "success", true) : badge("Idle")}</span><span class="row-sub">${summary || "No conversations or connections yet"}${kinds.length ? " · " + kinds.join(", ") : ""}</span></span><span class="row-actions"><span class="code-chip">${server.model ?? "No model"}</span></span>${icon("arrow-right", "row-arrow")}</a>`;
			})
		: h`<div class="panel-body">${emptyState({
				icon: "servers",
				title: "No servers yet",
				description: "A server is one agent, its files, and the connections it can reach. Create the first one to get started.",
				action: h`<a class="btn btn-primary btn-sm" href="/console/new">${icon("plus")} Create server</a>`,
			})}</div>`;

	const content = h`<div class="page-enter stack">${pageHeader({
		title: "Servers",
		description: "Each server is one agent with its own workspace, inference, and connections.",
		actions: h`<a class="btn btn-primary" href="/console/new">${icon("plus")} New server</a>`,
	})}${input.error ? alert("destructive", input.error) : ""}${count ? h`<div class="stats">${statTile({ label: "Servers", value: count, hint: count === 1 ? "One agent" : "Across your account" })}${statTile({ label: "Running", value: running, hint: running ? "Hosts warm" : "All idle" })}${statTile({ label: "Conversations", value: conversations, hint: "Where the agent can talk" })}${statTile({ label: "Connections", value: connections, hint: "Discord, iMessage, MCP" })}</div>` : ""}${card({
		title: "Your servers",
		description: count === 0 ? "Nothing here yet." : count === 1 ? "One agent ready for work." : count + " agents ready for work.",
		action: badge(String(count), "outline"),
		flush: true,
		body: h`<div class="rows">${serverRows}</div>`,
	})}</div>`;

	return appShell({
		title: "Servers",
		email: input.email,
		servers: input.servers.map((server) => ({ id: server.id, name: server.name })),
		content,
		wide: true,
	});
}

/** The create-server form, away from the dashboard list. */
export function newServerPage(input: {
	readonly email: string;
	readonly servers: readonly ShellServer[];
	readonly error?: string;
}): Response {
	const content = h`<div class="page-enter stack">${pageHeader({
		title: "New server",
		description: "A server is one agent, its workspace, and every connection it can reach. Name it now; configure the rest from its console.",
		back: backLink("/console", "All servers"),
	})}${input.error ? alert("destructive", input.error) : ""}${card({
		title: "Server details",
		description: "You can rename it later.",
		body: h`<form method="post" action="/console/servers" class="form-grid"><div class="field"><label class="label" for="name">Name</label><input class="input" id="name" name="name" placeholder="Work" required maxlength="80" autocomplete="off" autofocus><p class="hint">Used throughout the console. You can change it later.</p></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Create server</button><a class="btn btn-ghost" href="/console">Cancel</a></div></form>`,
	})}</div>`;

	return appShell({ title: "New server", email: input.email, servers: input.servers, content });
}
