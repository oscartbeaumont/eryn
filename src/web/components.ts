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

/**
 * A searchable picker primitive. It renders as a native select without
 * scripts, and enhances into a combobox whose popup lists every option and
 * filters as you search. The popup is portalled to the body and positioned
 * fixed so panels with overflow hidden never clip it.
 */
const COMBOBOX_SCRIPT = raw(
	String.raw`<script>(function(){
function enhance(root){
	if(!root||root.getAttribute("data-enhanced")==="true")return;
	var select=root.querySelector("select.combobox-fallback");
	var control=root.querySelector(".combobox-control");
	var trigger=root.querySelector("[data-combobox-trigger]");
	var value=root.querySelector("[data-combobox-value]");
	var label=root.querySelector("[data-combobox-label]");
	var popup=root.querySelector("[data-combobox-popup]");
	if(!select||!control||!trigger||!value||!label||!popup)return;
	root.setAttribute("data-enhanced","true");
	var selectId=select.id;
	select.disabled=true;
	if(selectId){select.removeAttribute("id");trigger.id=selectId;}
	control.removeAttribute("hidden");
	var options=Array.prototype.slice.call(popup.querySelectorAll(".combobox-option"));
	var search=popup.querySelector(".combobox-search-input");
	var empty=popup.querySelector(".combobox-empty");
	var disabled=trigger.disabled;
	var required=root.getAttribute("data-required")==="true";
	value.disabled=disabled;
	if(search&&disabled)search.disabled=true;
	var isOpen=false;
	var active=null;
	document.body.appendChild(popup);
	function visibleOptions(){return options.filter(function(option){return !option.hidden;});}
	function setActive(option,scroll){
		Array.prototype.forEach.call(options,function(item){item.removeAttribute("data-active");});
		active=option||null;
		if(active){
			active.setAttribute("data-active","true");
			if(search)search.setAttribute("aria-activedescendant",active.id);
			if(scroll)active.scrollIntoView({block:"nearest"});
		}else if(search){search.removeAttribute("aria-activedescendant");}
	}
	function filter(){
		var query=search?search.value.trim().toLowerCase():"";
		var shown=0;
		Array.prototype.forEach.call(options,function(option){
			var haystack=((option.getAttribute("data-label")||"")+" "+(option.getAttribute("data-value")||"")).toLowerCase();
			var match=!query||haystack.indexOf(query)!==-1;
			option.hidden=!match;
			if(match)shown+=1;
		});
		if(empty)empty.hidden=shown!==0;
		var visible=visibleOptions();
		var selected=options.filter(function(option){return option.getAttribute("aria-selected")==="true"&&!option.hidden;})[0];
		if(query&&visible.length){setActive(visible[0],false);}
		else if(selected&&!selected.hidden){setActive(selected,false);}
		else{setActive(visible[0]||null,false);}
	}
	function place(){
		var rect=trigger.getBoundingClientRect();
		var gutter=8;
		var width=Math.min(Math.max(rect.width,248),window.innerWidth-gutter*2);
		popup.style.width=width+"px";
		popup.style.left=Math.max(gutter,Math.min(rect.left,window.innerWidth-width-gutter))+"px";
		popup.style.maxHeight="none";
		var natural=popup.offsetHeight;
		var below=window.innerHeight-rect.bottom-gutter-6;
		var above=rect.top-gutter-6;
		var openUp=below<Math.min(natural,280)&&above>below;
		var room=Math.max(120,openUp?above:below);
		var maxHeight=Math.min(360,room);
		popup.style.maxHeight=maxHeight+"px";
		var height=Math.min(natural,maxHeight);
		var top=openUp?Math.max(gutter,rect.top-height-6):rect.bottom+6;
		popup.style.top=Math.max(gutter,Math.min(top,window.innerHeight-height-gutter))+"px";
	}
	function reposition(){if(isOpen)place();}
	function onScroll(event){
		if(!isOpen)return;
		if(event.target&&popup.contains(event.target))return;
		place();
	}
	function onPointerDown(event){
		if(!isOpen)return;
		if(popup.contains(event.target)||trigger.contains(event.target))return;
		close(false);
	}
	function openPopup(){
		if(isOpen||trigger.disabled)return;
		isOpen=true;
		trigger.setAttribute("aria-expanded","true");
		popup.hidden=false;
		if(search){search.value="";filter();}
		place();
		document.addEventListener("pointerdown",onPointerDown,true);
		window.addEventListener("resize",reposition);
		window.addEventListener("scroll",onScroll,true);
		if(search){search.focus({preventScroll:true});try{search.select();}catch(error){}}
		var visible=visibleOptions();
		var selected=visible.filter(function(option){return option.getAttribute("aria-selected")==="true";})[0];
		setActive(selected||visible[0]||null,true);
		place();
	}
	function close(returnFocus){
		if(!isOpen)return;
		isOpen=false;
		trigger.setAttribute("aria-expanded","false");
		popup.hidden=true;
		setActive(null,false);
		document.removeEventListener("pointerdown",onPointerDown,true);
		window.removeEventListener("resize",reposition);
		window.removeEventListener("scroll",onScroll,true);
		if(returnFocus&&!trigger.disabled){try{trigger.focus({preventScroll:true});}catch(error){trigger.focus();}}
	}
	function selectOption(option,returnFocus){
		if(!option)return;
		Array.prototype.forEach.call(options,function(item){item.setAttribute("aria-selected",item===option?"true":"false");});
		value.value=option.getAttribute("data-value")||"";
		label.textContent=option.getAttribute("data-label")||"";
		label.classList.remove("combobox-placeholder");
		trigger.removeAttribute("aria-invalid");
		value.dispatchEvent(new Event("change",{bubbles:true}));
		close(returnFocus);
	}
	trigger.addEventListener("click",function(){
		if(trigger.disabled)return;
		if(isOpen)close(false);
		else openPopup();
	});
	trigger.addEventListener("keydown",function(event){
		if(event.key==="ArrowDown"||event.key==="ArrowUp"){event.preventDefault();openPopup();}
	});
	if(search){
		search.addEventListener("input",filter);
		search.addEventListener("keydown",function(event){
			var visible=visibleOptions();
			var index=active?visible.indexOf(active):-1;
			if(event.key==="ArrowDown"){
				event.preventDefault();
				if(!visible.length)return;
				setActive(visible[index<0?0:Math.min(visible.length-1,index+1)],true);
			}else if(event.key==="ArrowUp"){
				event.preventDefault();
				if(!visible.length)return;
				setActive(visible[index<=0?visible.length-1:index-1],true);
			}else if(event.key==="Enter"){
				event.preventDefault();
				if(active&&visible.indexOf(active)!==-1)selectOption(active,true);
				else if(visible.length)selectOption(visible[0],true);
			}else if(event.key==="Escape"){
				event.preventDefault();
				close(true);
			}else if(event.key==="Tab"){
				close(false);
			}
		});
	}
	options.forEach(function(option){
		option.addEventListener("click",function(){selectOption(option,true);});
		option.addEventListener("pointermove",function(){if(active!==option&&!option.hidden)setActive(option,false);});
	});
	if(required&&!disabled&&trigger.form){
		trigger.form.addEventListener("submit",function(event){
			if(value.value)return;
			event.preventDefault();
			close(false);
			trigger.setAttribute("aria-invalid","true");
			trigger.focus();
		});
	}
}
var script=document.currentScript;
if(script){enhance(script.closest("[data-combobox]"));}
})();</script>`,
);

export interface ComboboxOption {
	readonly value: string;
	readonly label: string;
}

export function combobox(input: {
	readonly id: string;
	readonly name: string;
	readonly options: readonly ComboboxOption[];
	readonly value?: string;
	readonly placeholder?: string;
	readonly searchPlaceholder?: string;
	readonly searchLabel?: string;
	readonly emptyText?: string;
	readonly required?: boolean;
	readonly disabled?: boolean;
}): Markup {
	const matched = input.options.findIndex((option) => option.value === input.value);
	const selectedIndex = matched === -1 ? (input.options.length > 0 ? 0 : -1) : matched;
	const selected = selectedIndex === -1 ? undefined : input.options[selectedIndex];
	const placeholder = input.placeholder ?? "Select an option";
	const searchPlaceholder = input.searchPlaceholder ?? "Search…";
	const searchLabel = input.searchLabel ?? searchPlaceholder;
	const emptyText = input.emptyText ?? "No matches";
	const required = input.required === true;
	const disabled = input.disabled === true;
	const triggerLabel = selected ? selected.label : placeholder;

	const fallback = h`<select class="select combobox-fallback" id="${input.id}" name="${input.name}"${required ? raw(" required") : ""}${disabled ? raw(" disabled") : ""}>${input.options.map((entry, index) => h`<option value="${entry.value}"${index === selectedIndex ? raw(" selected") : ""}>${entry.label}</option>`)}</select>`;

	return h`<div class="combobox" data-combobox data-required="${required ? "true" : "false"}">${fallback}<div class="combobox-control" hidden><button class="combobox-trigger" type="button" role="combobox" data-combobox-trigger aria-expanded="false" aria-haspopup="listbox" aria-controls="${input.id}-listbox" aria-required="${required ? "true" : "false"}"${disabled ? raw(" disabled") : ""}><span class="combobox-trigger-label${selected ? "" : " combobox-placeholder"} truncate" data-combobox-label>${triggerLabel}</span><span class="combobox-chevron">${icon("chevron-down")}</span></button><input type="hidden" data-combobox-value name="${input.name}" value="${selected?.value ?? ""}" disabled></div><div class="combobox-popup" data-combobox-popup hidden><div class="combobox-search"><span class="search-icon">${icon("search")}</span><input class="input combobox-search-input" type="search" placeholder="${searchPlaceholder}" aria-label="${searchLabel}" aria-controls="${input.id}-listbox" aria-autocomplete="list" autocomplete="off" spellcheck="false"${disabled ? raw(" disabled") : ""}></div><div class="combobox-list" id="${input.id}-listbox" role="listbox" aria-label="${searchLabel}">${input.options.map((entry, index) => h`<div class="combobox-option" role="option" id="${input.id}-option-${index}" data-value="${entry.value}" data-label="${entry.label}" aria-selected="${index === selectedIndex ? "true" : "false"}"><span class="combobox-option-label">${entry.label}</span><span class="combobox-option-check">${icon("check")}</span></div>`)}</div><div class="combobox-empty" hidden>${emptyText}</div></div>${COMBOBOX_SCRIPT}</div>`;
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

/**
 * A server-rendered search form. A real clear link returns to the unfiltered
 * list, because the browser's native cancel button only clears the field.
 */
export function searchForm(input: {
	readonly action: string;
	readonly value?: string;
	readonly placeholder: string;
	readonly label?: string;
	readonly wide?: boolean;
}): Markup {
	const value = input.value ?? "";
	const cls = input.wide ? "search-form search-form-wide" : "search-form";

	return h`<form class="${cls}" method="get" action="${input.action}" role="search"><span class="search-icon">${icon("search")}</span><input class="input" type="search" name="q" value="${value}" placeholder="${input.placeholder}" aria-label="${input.label ?? input.placeholder}">${value ? h`<a class="search-clear" href="${input.action}" aria-label="Clear search" title="Clear search">${icon("x")}</a>` : ""}</form>`;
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
