/**
 * The browser console's document, shell and shared pieces.
 *
 * Server-rendered HTML with ordinary form posts. There is no client bundle to
 * keep in sync and no state to hydrate: an action is a POST, and the answer is
 * a redirect to the page that shows the result.
 */

import { alert, backLink, badge, emptyState, pageHeader, tabs, timezoneField } from "./components.ts";
import { brandIcon, icon } from "./icons.ts";
import type { IconName } from "./icons.ts";
import { escapeHtml, h, raw } from "./markup.ts";
import type { Markup } from "./markup.ts";
import { publicId } from "./slug.ts";
import { CONSOLE_CSS } from "./styles.ts";

export { alert, badge, emptyState, escapeHtml };

/** The settings sections, and where each one lives under a server. */
export const SERVER_SECTIONS = [
	{ id: "overview", label: "Overview", icon: "servers" },
	{ id: "connections", label: "Connections", icon: "link" },
	{ id: "access", label: "Access", icon: "users" },
	{ id: "inference", label: "Inference", icon: "sparkles" },
	{ id: "mcp", label: "MCP", icon: "plug" },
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
	const base = "/console/servers/" + encodeURIComponent(publicId(id));

	return section === "overview" ? base : base + "/" + section;
}

export interface PageOptions {
	readonly title: string;
	readonly body: Markup;
	readonly description?: string;
	/** Ask crawlers to leave this response out of their index. */
	readonly noindex?: boolean;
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
		...(options.noindex ? ['<meta name="robots" content="noindex">'] : []),
		'<link rel="icon" href="/favicon.ico">',
		'<link rel="icon" type="image/png" href="/brand/icon-64.png" sizes="64x64">',
		'<link rel="apple-touch-icon" href="/brand/apple-touch-icon.png" sizes="180x180">',
		'<link rel="manifest" href="/manifest.webmanifest">',
		'<meta name="application-name" content="Eryn">',
		'<meta name="mobile-web-app-capable" content="yes">',
		'<meta name="apple-mobile-web-app-capable" content="yes">',
		'<meta name="apple-mobile-web-app-title" content="Eryn">',
		'<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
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
	return h`<a class="brand" href="${href}" aria-label="Eryn home"><img src="/brand/icon-64.png" alt="" width="28" height="28"><span class="brand-word">Eryn</span></a>`;
}

function initial(value: string): string {
	return value.trim().charAt(0).toUpperCase() || "?";
}

function siteUser(email: string): Markup {
	return h`<details class="user-menu"><summary class="user-trigger" aria-label="Account"><span class="account-avatar" aria-hidden="true">${initial(email)}</span>${icon("chevron-down", "user-chevron")}</summary><div class="user-popover"><div class="user-popover-email truncate" title="${email}">${email}</div><a class="user-menu-item menu-narrow" href="/">${icon("globe")} Website</a><a class="user-menu-item menu-narrow" href="https://github.com/oscartbeaumont/eryn" rel="noreferrer">${icon("github")} GitHub</a><form method="post" action="/logout"><button class="user-menu-item" type="submit">${icon("log-out")} Log out</button></form></div></details>`;
}

function headLink(input: { href: string; label: string; icon: IconName }): Markup {
	return h`<a class="head-link" href="${input.href}" aria-label="${input.label}" title="${input.label}" rel="noreferrer">${icon(input.icon)}</a>`;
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
	readonly server?: ShellServer & { readonly admin: boolean };
	readonly section?: ServerSection;
	/** The nested page open below the section, shown after the server in the topbar. */
	readonly detail?: string;
}

/**
 * On a narrow screen the tabs scroll sideways; bring the current one into
 * view so a later section such as Settings is not left off-screen.
 */
const TAB_SCROLL =
	'<script>document.querySelector(".site-tabs [aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "center" });</script>';

/**
 * A redirect lands back on a page with its result in the URL, often above the
 * viewport. Bring a failed action into view and put focus on it so it is
 * announced once, rather than leaving the reader at the old scroll position.
 */
const FLASH_SCRIPT =
	'<script>(function(){var target=document.querySelector("[data-alert=destructive][data-flash]");if(!target)return;target.scrollIntoView({ block: "center" });try{target.focus({ preventScroll: true });}catch(error){target.focus();}})();</script>';

/**
 * Server posts are ordinary navigations. Mark the submitting form busy and
 * ignore a second submit so a slow action is not posted twice; the browser's
 * own loading indicator remains the primary feedback.
 */
const SUBMIT_BUSY_SCRIPT =
	'<script>(function(){function buttons(form){var list=[];Array.prototype.forEach.call(form.querySelectorAll("button[type=submit],button:not([type])"),function(button){list.push(button);});if(form.id){Array.prototype.forEach.call(document.querySelectorAll("button[form]"),function(button){if(button.getAttribute("form")===form.id)list.push(button);});}return list;}function reset(){Array.prototype.forEach.call(document.querySelectorAll("form[aria-busy=true]"),function(form){form.removeAttribute("aria-busy");});Array.prototype.forEach.call(document.querySelectorAll("[data-busy-button]"),function(button){button.removeAttribute("data-busy-button");button.removeAttribute("aria-disabled");});}Array.prototype.forEach.call(document.querySelectorAll("form[method=post]"),function(form){if(form.hasAttribute("data-busy-label"))return;form.addEventListener("submit",function(event){if(event.defaultPrevented)return;if(form.getAttribute("aria-busy")==="true"){event.preventDefault();return;}form.setAttribute("aria-busy","true");Array.prototype.forEach.call(buttons(form),function(button){button.setAttribute("aria-disabled","true");button.setAttribute("data-busy-button","");});window.setTimeout(function(){if(event.defaultPrevented)reset();},0);},true);});window.addEventListener("pageshow",reset);})();</script>';

/** The console frame: primary navigation, server tabs and content column. */
export function appShell(input: AppShellInput): Response {
	const { server } = input;
	const current = input.section ?? "overview";
	// Inside a server the header carries the breadcrumb, logo, server and the
	// nested page, with the section tabs as a second row, so both stay in reach
	// while scrolling. A nested page gets its own back button in the content.
	const detail = input.detail
		? h`<span class="crumb-sep" aria-hidden="true">/</span><span class="crumb-current truncate" title="${input.detail}">${input.detail}</span>`
		: "";
	const crumb = server
		? h`<nav class="site-crumbs" aria-label="Breadcrumb"><span class="crumb-sep" aria-hidden="true">/</span><a class="crumb-server" href="${serverHref(server.id)}" title="${server.name}"><span class="server-avatar" aria-hidden="true">${initial(server.name)}</span><span class="server-name truncate">${server.name}</span></a><span class="server-meta mono truncate">${publicId(server.id)}</span>${detail}</nav>`
		: "";
	const sectionTabs = server
		? h`<div class="site-tabs">${tabs({
				label: "Server sections",
				items: SERVER_SECTIONS.map((entry) => ({
					href: serverHref(server.id, entry.id),
					label: entry.label,
					active: entry.id === current,
				})),
			})}</div>${raw(TAB_SCROLL)}`
		: "";
	const siteHeader = h`<header class="site-head${server ? " has-tabs" : ""}"><div class="site-head-inner">${brand("/console")}${crumb}<div class="site-head-end"><div class="head-links">${headLink({ href: "/", label: "Website", icon: "globe" })}${headLink({ href: "https://github.com/oscartbeaumont/eryn", label: "GitHub", icon: "github" })}</div>${siteUser(input.email)}</div></div>${sectionTabs}</header>`;
	const body = h`<div class="app"><a class="skip-link" href="#main">Skip to content</a>${siteHeader}<main id="main" class="content" tabindex="-1">${input.content}</main></div>${raw(FLASH_SCRIPT)}${raw(SUBMIT_BUSY_SCRIPT)}`;

	return html(
		page({
			title: input.title,
			body,
			refresh: input.refresh,
			refreshUrl: input.refreshUrl,
		}),
	);
}

/**
 * Sets `html.js` before the auth surface paints, so the OTP slots only replace
 * the plain code input when the script that drives them will run.
 */
const AUTH_JS_FLAG = '<script>document.documentElement.classList.add("js");</script>';

function authShell(input: {
	content: Markup;
	title: string;
	description?: string;
	/** The code step gets one entrance for the whole card, not a stagger. */
	state?: "email" | "code";
}): Response {
	const body = h`${raw(AUTH_JS_FLAG)}<div class="auth-body" data-state="${input.state ?? "email"}"><div class="auth-backdrop" aria-hidden="true"></div><header class="auth-head"><div class="auth-head-inner">${brand()}</div></header><main class="auth-main" id="main">${input.content}</main><footer class="auth-foot"><nav aria-label="Legal"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="mailto:oscar@otbeaumont.me">Contact</a></nav></footer></div>`;

	return html(
		page({
			title: input.title,
			description: input.description,
			body,
			noindex: true,
		}),
	);
}

/** A public page with the landing header and footer: legal text, MCP status. */
export function publicShell(input: {
	readonly title: string;
	readonly description?: string;
	readonly content: Markup;
	/** Centre a single card instead of showing a reading column. */
	readonly narrow?: boolean;
	readonly cacheControl?: string;
	readonly status?: number;
}): Response {
	const content = h`<div class="public-body"><a class="skip-link" href="#main">Skip to content</a><header class="public-head"><div class="public-head-inner">${brand()}<a class="btn btn-outline" href="/console">Sign in</a></div></header><main class="public-main${input.narrow ? " narrow" : ""}" id="main" tabindex="-1">${input.content}</main><footer class="public-foot"><div class="public-foot-inner"><p>Created by <a href="https://otbeaumont.me" rel="noreferrer">Oscar Beaumont</a></p><nav aria-label="Footer"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="mailto:oscar@otbeaumont.me">Contact</a><a href="https://github.com/oscartbeaumont/eryn" rel="noreferrer">GitHub</a></nav></div></footer></div>`;

	return new Response(
		page({
			title: input.title,
			description: input.description,
			noindex: (input.status ?? 200) >= 400,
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

/**
 * The sign-in forms' behaviour, layered over plain posts that work without it.
 *
 * - A submitting form shows a spinner and a busy label, ignores a second
 *   submit, and announces the change once through `#auth-live`. `pageshow`
 *   puts it back when the browser restores the page from the back/forward cache.
 * - The code field stays one real `<input name="code">` so one-time-code
 *   autofill and password managers fill it; the six slots behind it only draw
 *   its value and caret. A paste keeps the digits, and a whole code arriving at
 *   once (paste or autofill) submits.
 */
const AUTH_SCRIPT = raw(
	String.raw`<script>(function(){var live=document.getElementById("auth-live");function say(text){if(!live)return;live.textContent="";window.setTimeout(function(){live.textContent=text;},50);}function digits(value){return value.replace(/\D/g,"").slice(0,6);}var otp=document.querySelector("[data-otp]");var code=otp&&otp.querySelector("input");var hint=document.getElementById("code-hint");var hintText=hint?hint.textContent:"";var slots=otp?otp.querySelectorAll(".otp-slot"):[];function draw(){if(!code)return;var value=code.value;var focused=document.activeElement===code;var start=code.selectionStart==null?value.length:code.selectionStart;var end=code.selectionEnd==null?start:code.selectionEnd;var collapsed=start===end;Array.prototype.forEach.call(slots,function(slot,index){var char=value.charAt(index);var glyph=slot.querySelector(".otp-char");if(glyph.textContent!==char){var next=document.createElement("span");next.className="otp-char";next.textContent=char;slot.replaceChild(next,glyph);}var active=focused&&(collapsed?index===Math.min(start,5):index>=start&&index<end);slot.toggleAttribute("data-filled",char!=="");slot.toggleAttribute("data-active",active);slot.toggleAttribute("data-caret",active&&collapsed&&char==="");});}function clearInvalid(){if(!code||!otp.hasAttribute("data-invalid"))return;otp.removeAttribute("data-invalid");code.removeAttribute("aria-invalid");if(hint){hint.textContent=hintText;hint.classList.remove("is-error");}}function invalid(message){otp.setAttribute("data-invalid","");code.setAttribute("aria-invalid","true");if(hint){hint.textContent=message;hint.classList.add("is-error");}say(message);code.focus();}if(code){code.form.noValidate=true;var previous=code.value.length;code.addEventListener("input",function(){var clean=digits(code.value);if(clean!==code.value){code.value=clean;code.setSelectionRange(clean.length,clean.length);}clearInvalid();draw();var jumped=clean.length===6&&clean.length-previous>1;previous=clean.length;if(jumped&&code.form.requestSubmit)code.form.requestSubmit();});code.addEventListener("paste",function(event){var clipboard=event.clipboardData||window.clipboardData;var text=clipboard?digits(clipboard.getData("text")||""):"";event.preventDefault();if(!text)return;code.value=text;code.setSelectionRange(text.length,text.length);code.dispatchEvent(new Event("input",{bubbles:true}));});code.addEventListener("click",function(){if(code.selectionStart===code.selectionEnd)code.setSelectionRange(code.value.length,code.value.length);draw();});["focus","blur","keyup","select"].forEach(function(name){code.addEventListener(name,draw);});document.addEventListener("selectionchange",function(){if(document.activeElement===code)draw();});code.focus();draw();}Array.prototype.forEach.call(document.querySelectorAll("form[data-busy-label]"),function(form){var button=form.querySelector("button[type=submit]");var label=button&&button.querySelector(".btn-text");var idle=label?label.textContent:"";var fields=form.querySelectorAll("input:not([type=hidden])");function reset(){form.removeAttribute("aria-busy");if(button)button.removeAttribute("aria-disabled");if(label)label.textContent=idle;Array.prototype.forEach.call(fields,function(field){field.readOnly=false;});}form.addEventListener("submit",function(event){if(form.getAttribute("aria-busy")==="true"){event.preventDefault();return;}if(code&&code.form===form&&digits(code.value).length!==6){event.preventDefault();invalid("Enter all six digits.");return;}var busy=form.getAttribute("data-busy-label");form.setAttribute("aria-busy","true");if(button)button.setAttribute("aria-disabled","true");if(label)label.textContent=busy;Array.prototype.forEach.call(fields,function(field){field.readOnly=true;});say(busy);});window.addEventListener("pageshow",function(){reset();if(live)live.textContent="";draw();});});})();</script>`,
);

/** A sign-in submit button with room for the spinner `AUTH_SCRIPT` reveals. */
function authSubmit(label: string): Markup {
	return h`<button class="btn btn-primary btn-block auth-submit" type="submit"><span class="btn-spinner" aria-hidden="true"></span><span class="btn-text">${label}</span></button>`;
}

export function loginPage(input: {
	error?: string;
	sent?: boolean;
	email?: string;
	/** The hosted deployment is shutting down: say so above the form. */
	deprecated?: boolean;
}): Response {
	const email = input.email ?? "";
	const notice = input.deprecated
		? h`<div class="auth-alert">${alert(
				"warn",
				"Eryn is deprecated and no longer takes new accounts. If you already have one, you can still sign in.",
				"Eryn is shutting down",
			)}</div>`
		: "";
	const error = input.error ? h`<div class="auth-alert" id="auth-error">${alert("destructive", input.error)}</div>` : "";
	const invalid = input.error ? raw(' aria-invalid="true"') : "";
	const describedBy = (ids: string): string => (input.error ? "auth-error " + ids : ids);
	const slot = raw('<span class="otp-slot"><span class="otp-char"></span></span>');
	const slots = h`<span class="otp-slots" aria-hidden="true">${slot}${slot}${slot}<span class="otp-sep"></span>${slot}${slot}${slot}</span>`;

	const form = input.sent
		? h`<form method="post" action="/verify" class="auth-form" data-busy-label="Signing in…"><input type="hidden" name="email" value="${email}"><div class="auth-sent"><span class="auth-sent-text" id="code-sent-text">Sent to <strong class="auth-sent-email">${email || "your email"}</strong></span><a class="auth-change" href="/login">Use a different email</a></div><div class="field"><label class="label" for="code">Six-digit code</label><div class="otp"${input.error ? raw(" data-invalid") : ""} data-otp><input class="otp-input" id="code" name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required autocomplete="one-time-code" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" title="Enter the six-digit code" aria-describedby="${describedBy("code-sent-text code-hint")}"${invalid} autofocus>${slots}</div><p class="hint" id="code-hint">Paste it or type it in. Check spam if it has not arrived.</p></div>${authSubmit("Sign in")}</form>`
		: h`<form method="post" action="/login" class="auth-form" data-busy-label="Sending code…"><div class="field"><label class="label" for="email">Email</label><input class="input" id="email" name="email" type="email" value="${email}" required autocomplete="email" autocapitalize="off" spellcheck="false" enterkeyhint="send" placeholder="you@example.com"${input.error ? raw(' aria-describedby="auth-error"') : ""}${invalid} autofocus></div>${authSubmit("Send code")}</form>`;

	const content = h`<div class="auth-stack"><header class="auth-intro"><h1 id="auth-title">${input.sent ? h`Check your <span class="auth-accent">email</span>` : h`Sign in to <span class="auth-accent">Eryn</span>`}</h1><p class="auth-lede">${input.sent ? "Enter the code we sent to finish signing in." : "Login to manage your Eryn agents."}</p></header><section class="auth-card" aria-labelledby="auth-title">${notice}${error}${form}<p class="sr-only" id="auth-live" role="status" aria-live="polite"></p></section></div>${AUTH_SCRIPT}`;

	return authShell({
		title: input.sent ? "Check your email" : "Sign in",
		description: "Sign in to your Eryn console.",
		content,
		state: input.sent ? "code" : "email",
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
	readonly webhook?: number;
}

/** The row's subtitle. Connections are shown as marks on the right, not counted here. */
function serverSummary(server: ServerSummary): string {
	const count = server.conversations ?? 0;

	return count === 0 ? "No conversations yet" : count + " conversation" + (count === 1 ? "" : "s");
}

/** The connection kinds a server has, as small brand marks. */
function connectionMarks(server: ServerSummary): Markup {
	const kinds = [
		["discord", server.discord, "Discord"],
		["imessage", server.imessage, "iMessage"],
		["mcp", server.mcp, "MCP trigger"],
		["webhook", server.webhook, "Webhook"],
	] as const;
	const present = kinds.filter(([, count]) => (count ?? 0) > 0);

	if (present.length === 0) return h`<span class="row-note">No connections</span>`;

	return h`<span class="marks">${present.map(([kind, count, label]) => {
		const title = (count ?? 0) + " " + label + ((count ?? 0) === 1 ? "" : "s");

		return h`<span class="mark mark-sm mark-${kind}" title="${title}"><span class="sr-only">${title}</span>${brandIcon(kind)}</span>`;
	})}</span>`;
}

export function dashboardPage(input: {
	readonly email: string;
	readonly servers: readonly ServerSummary[];
	readonly error?: string;
}): Response {
	const count = input.servers.length;
	const serverRows = count
		? input.servers.map(
				(server) =>
					h`<a class="row row-link" href="${serverHref(server.id)}"><span class="mark" aria-hidden="true">${initial(server.name)}</span><span class="row-main"><span class="row-title"><span class="truncate" title="${server.name}">${server.name}</span></span><span class="row-sub">${serverSummary(server)}</span></span><span class="row-actions">${connectionMarks(server)}</span>${icon("arrow-right", "row-arrow")}</a>`,
			)
		: emptyState({
				icon: "servers",
				title: "No servers yet",
				description: "A server is one agent, its files, and the connections it can reach. Create one to get started.",
			});

	const content = h`<div class="page-enter stack">${pageHeader({
		title: "Servers",
		description: "Each server is it's own agent with shared state, configuration and tools.",
		actions: h`<a class="btn btn-primary" href="/console/new">${icon("plus")} New server</a>`,
	})}${input.error ? alert("destructive", input.error) : ""}${count ? h`<section class="panel"><div class="rows">${serverRows}</div></section>` : serverRows}</div>`;

	return appShell({ title: "Servers", email: input.email, content });
}

/** The create-server form, away from the dashboard list. */
export function newServerPage(input: {
	readonly email: string;
	readonly timeZone?: string;
	readonly error?: string;
}): Response {
	const content = h`<div class="page-enter stack page-narrow">${backLink("/console", "Servers")}<header class="page-header"><div class="page-header-body"><h1>New server</h1><p class="lede">Create a new server running OpenCode. Name it now and configure everything else later.</p></div></header>${input.error ? alert("destructive", input.error) : ""}<form method="post" action="/console/servers" class="form-grid"><div class="field"><label class="label" for="name">Name</label><input class="input" id="name" name="name" placeholder="Work" required maxlength="80" autocomplete="off" autofocus></div>${timezoneField({ value: input.timeZone ?? "UTC", defaultToBrowser: true })}<div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Create server</button><a class="btn btn-ghost" href="/console">Cancel</a></div></form></div>`;

	return appShell({ title: "New server", email: input.email, content });
}
