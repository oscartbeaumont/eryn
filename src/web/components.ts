/**
 * The console's server-rendered component set.
 *
 * These mirror the Vercel UI SDK primitives Mattrax's dashboard is built from:
 * a page header, card, badge, button surface, field, alert and empty state.
 * Behaviour is plain HTML because the console has no client bundle; the
 * shapes, tone tokens and spacing are the shared language.
 */

import { icon } from "./icons.ts";
import type { IconName } from "./icons.ts";
import { h, raw } from "./markup.ts";
import type { Markup } from "./markup.ts";

export type Tone =
	| "default"
	| "secondary"
	| "outline"
	| "subtle"
	| "success"
	| "warning"
	| "destructive"
	| "info"
	| "brand"
	| "discord";

export type AlertTone = "info" | "success" | "warning" | "destructive" | "neutral";

/** Older call sites used shorter names; map them to the shared tones. */
function toneName(tone: Tone | "ok" | "warn" | "danger" | "solid"): Tone {
	if (tone === "ok") return "success";
	if (tone === "warn") return "warning";
	if (tone === "danger") return "destructive";
	if (tone === "solid") return "default";

	return tone;
}

/** A small status label. The tone carries the meaning, not the decoration. */
export function badge(
	label: string,
	tone: Tone | "ok" | "warn" | "danger" | "solid" = "outline",
	dot: boolean | "neutral" | "success" | "warning" | "destructive" | "info" | "discord" = false,
): Markup {
	const name = toneName(tone);
	const cls = name === "outline" ? "badge" : "badge badge-" + name;
	const dotName = dot === true ? name : dot;
	const dotTone =
		dotName === false
			? ""
			: dotName === "neutral" || dotName === "outline" || dotName === "default"
				? "neutral"
				: toneName(dotName);

	return h`<span class="${cls}">${dot ? raw('<span class="dot dot-' + dotTone + '"></span>') : ""}${label}</span>`;
}

export function alert(
	tone: AlertTone | "ok" | "error" | "warn",
	message: string,
	title?: string,
	action?: Markup,
): Markup {
	const name = tone === "ok" ? "success" : tone === "error" ? "destructive" : tone === "warn" ? "warning" : tone;
	const iconName: IconName =
		name === "destructive" || name === "warning" ? "alert" : name === "success" ? "check" : "info";
	const cls = name === "neutral" ? "alert" : "alert alert-" + name;

	return h`<div class="${cls}" data-alert="${name}" role="${name === "destructive" ? "alert" : "status"}"${name === "destructive" ? raw(' data-flash tabindex="-1"') : ""}>${icon(iconName)}<div class="alert-body">${title ? h`<strong>${title}</strong> ` : ""}${message}</div>${action ? h`<div class="alert-action">${action}</div>` : ""}</div>`;
}

export function emptyState(input: {
	icon: IconName;
	title: string;
	description: Markup | string;
	action?: Markup;
}): Markup {
	return h`<div data-slot="empty-state" class="empty"><div class="empty-icon">${icon(input.icon)}</div><div class="empty-title">${input.title}</div><div class="empty-desc">${input.description}</div>${input.action ? h`<div class="empty-action">${input.action}</div>` : ""}</div>`;
}

export function codeChip(value: string): Markup {
	return h`<span class="code-chip">${value}</span>`;
}

/** A back link that sits above a page title, never among the page actions. */
export function backLink(href: string, label: string): Markup {
	return h`<a class="page-back" href="${href}">${icon("arrow-right", "flip")} ${label}</a>`;
}

/** The standard page masthead: title, supporting copy, and actions on the right. */
export function pageHeader(input: {
	eyebrow?: string;
	title: string;
	description?: string;
	back?: Markup;
	actions?: Markup;
	meta?: Markup;
}): Markup {
	return h`<header data-slot="page-header" class="page-header"><div class="page-header-body">${input.back ?? ""}${input.eyebrow ? h`<div class="eyebrow">${input.eyebrow}</div>` : ""}<h1 data-slot="page-title">${input.title}</h1>${input.description ? h`<p data-slot="page-description" class="lede">${input.description}</p>` : ""}${input.meta ? h`<div class="meta">${input.meta}</div>` : ""}</div>${input.actions ? h`<div data-slot="page-actions" class="page-actions">${input.actions}</div>` : ""}</header>`;
}

/**
 * The timezone picker. Browsers know the IANA names, so the options are built
 * on the page; the create flow starts at the person's own timezone.
 */
const TIMEZONE_SCRIPT = raw(
	String.raw`<script>(function(){const input=document.getElementById("timeZone");const list=document.getElementById("timeZone-options");if(list&&Intl.supportedValuesOf){list.innerHTML=Intl.supportedValuesOf("timeZone").map(function(zone){return "<option value=\"" + zone + "\">";}).join("");}if(input&&input.dataset.defaultTimezone==="true"){try{input.value=Intl.DateTimeFormat().resolvedOptions().timeZone||input.value;}catch(error){}}})();</script>`,
);

export function timezoneField(input: {
	readonly value: string;
	readonly editable?: boolean;
	readonly defaultToBrowser?: boolean;
}): Markup {
	if (input.editable === false) {
		return h`<div class="field"><div class="label">Timezone</div><div>${input.value}</div></div>`;
	}

	return h`<div class="field"><label class="label" for="timeZone">Timezone</label><input class="input" id="timeZone" name="timeZone" value="${input.value}" list="timeZone-options" autocomplete="off" spellcheck="false" required aria-describedby="timeZone-hint"${input.defaultToBrowser ? raw(' data-default-timezone="true"') : ""}><datalist id="timeZone-options"></datalist><p class="hint" id="timeZone-hint">Used for dates, schedules, and what the agent treats as local time.</p></div>${TIMEZONE_SCRIPT}`;
}

/** A card: optional header/action, a body, and an optional footer. */
export function card(input: {
	title?: string;
	/** Card titles are headings; use 3 when the card sits inside a titled group. */
	headingLevel?: 2 | 3;
	description?: Markup | string;
	action?: Markup;
	body: Markup;
	footer?: Markup;
	flush?: boolean;
	id?: string;
	/** Red-tinted, for the destructive actions at the end of a page. */
	danger?: boolean;
}): Markup {
	const title = input.title
		? input.headingLevel === 3
			? h`<h3 data-slot="card-title" class="card-title">${input.title}</h3>`
			: h`<h2 data-slot="card-title" class="card-title">${input.title}</h2>`
		: "";
	const head = input.title || input.description || input.action
		? h`<div data-slot="card-header" class="card-header"><div>${title}${input.description ? h`<div data-slot="card-description" class="card-desc">${input.description}</div>` : ""}</div>${input.action ? h`<div class="card-action">${input.action}</div>` : ""}</div>`
		: "";
	const cls = input.danger ? "card card-danger" : "card";

	return h`<section data-slot="card" class="${cls}"${input.id ? raw(' id="' + input.id + '"') : ""}>${head}${input.flush ? input.body : h`<div data-slot="card-content" class="card-content">${input.body}</div>`}${input.footer ? h`<div data-slot="card-footer" class="card-footer">${input.footer}</div>` : ""}</section>`;
}

export function statTile(input: { label: string; value: string | number; hint?: string }): Markup {
	return h`<div data-slot="stat" class="stat"><h2 class="stat-label">${input.label}</h2><div data-numeric class="stat-value">${input.value}</div>${input.hint ? h`<div class="stat-hint truncate">${input.hint}</div>` : ""}</div>`;
}

export function tabs(input: {
	label: string;
	items: ReadonlyArray<{ href: string; label: string; active: boolean }>;
}): Markup {
	return h`<nav class="tabs" aria-label="${input.label}"><div class="tabs-list">${input.items.map((item) => h`<a class="tabs-tab" href="${item.href}"${item.active ? raw(' aria-current="page"') : ""}>${item.label}</a>`)}</div></nav>`;
}
