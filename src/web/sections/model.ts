/** The inference section: connected providers, their models, and connecting new ones. */

import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { providerLogoPath } from "../../provider-logos.ts";
import type {
	ModelView,
	ProviderConnectionView,
	ProviderFormFieldView,
	ProviderMethodView,
	ProviderView,
	RawAnswer,
} from "../../server/do.ts";
import type { PendingOAuth } from "../../server/models.ts";
import { alert, badge, card, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h, raw } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option, serverHref } from "../pages.ts";
import { base, detailShell } from "./shared.ts";
import type { ActionInput, ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

/** Provider ids shown first when picking a provider to connect. */
const SUGGESTED_IDS = ["opencode", "openrouter"] as const;

/**
 * A device-code (or headless) sign-in shows a code and polls, so it finishes
 * from the console. A browser redirect lands on the host's localhost, which
 * the console cannot receive.
 */
function isDeviceSignIn(method: ProviderMethodView): boolean {
	return method.type === "oauth" && /device|headless/i.test((method.id ?? "") + " " + method.label);
}

/** A short description of how a provider signs in. */
function methodSummary(provider: ProviderView): string {
	const parts = provider.methods.flatMap((method) => {
		if (isDeviceSignIn(method)) return [method.label];
		if (method.type === "key") return [method.label || "API key"];
		if (method.type === "oauth") return [method.label + " (browser only)"];

		return [];
	});
	const unique = [...new Set(parts)];

	if (unique.length === 0) return provider.connected ? "Connected provider." : "No sign-in available.";

	return unique.join(" · ");
}

function connectionHref(data: ServerPageData, id: string): string {
	return base(data) + "/inference/" + encodeURIComponent(id);
}

function connectHref(data: ServerPageData, id?: string): string {
	if (!id) return base(data) + "/inference/connect";

	return base(data) + "/inference/connect?provider=" + encodeURIComponent(id);
}

function providerLogo(id: string, className = "mark"): Markup {
	return h`<span class="${className}" aria-hidden="true"><span class="provider-logo" style="--provider-logo:url('${providerLogoPath(id)}')"></span></span>`;
}

function fieldDefault(field: ProviderFormFieldView): string {
	if (field.default === undefined) return "";
	if (Array.isArray(field.default)) return field.default.join(",");

	return String(field.default);
}

function renderFormField(field: ProviderFormFieldView, idPrefix: string): Markup {
	const name = "answer." + field.key;
	const id = idPrefix + "-" + field.key.replaceAll(/[^A-Za-z0-9_-]/g, "-");
	const title = field.title ?? field.key;
	const hint = field.description ? h`<p class="hint">${field.description}</p>` : "";
	const required = field.required === true && field.conditional !== true;

	if (field.hidden) {
		return field.default === undefined ? h`` : h`<input type="hidden" name="${name}" value="${fieldDefault(field)}">`;
	}

	if (field.type === "boolean") {
		return h`<div class="field"><label class="check" for="${id}"><input type="hidden" name="${name}" value="false"><input type="checkbox" id="${id}" name="${name}" value="true"${field.default === true ? raw(" checked") : ""}> ${title}</label>${hint}</div>`;
	}

	if (field.type === "external") {
		return h`<div class="field"><label class="check" for="${id}"><input type="hidden" name="${name}" value="false"><input type="checkbox" id="${id}" name="${name}" value="true"${required ? raw(" required") : ""}> ${title}</label>${field.url ? h`<p class="hint"><a class="btn-link" href="${field.url}" target="_blank" rel="noreferrer">Open ${icon("external")}</a></p>` : ""}${hint}</div>`;
	}

	if (field.type === "multiselect") {
		const selected = new Set(Array.isArray(field.default) ? field.default : []);

		return h`<div class="field"><label class="label" for="${id}">${title}</label><select class="select select-multi" id="${id}" name="${name}" multiple${required ? raw(" required") : ""}>${(field.options ?? []).map((entry) => option(entry.value, entry.label, selected.has(entry.value)))}</select>${hint}</div>`;
	}

	if (field.options && field.custom !== true) {
		const current = field.default === undefined ? "" : String(field.default);

		return h`<div class="field"><label class="label" for="${id}">${title}</label><select class="select" id="${id}" name="${name}"${required ? raw(" required") : ""}>${field.options.map((entry) => option(entry.value, entry.label, current === entry.value))}</select>${hint}</div>`;
	}

	const type = field.type === "number" || field.type === "integer" ? "number" : "text";

	return h`<div class="field"><label class="label" for="${id}">${title}</label><input class="input" id="${id}" name="${name}" type="${type}" value="${fieldDefault(field)}"${field.placeholder ? h` placeholder="${field.placeholder}"` : ""}${required ? raw(" required") : ""}${field.type === "integer" ? raw(' step="1"') : ""} autocomplete="off"></div>${hint}`;
}

function modelOptionLabel(model: ModelView): string {
	return model.name && model.name !== model.id ? model.name + " · " + model.id : model.id;
}

/** A connection's model picker. */
function modelPicker(data: ServerPageData, connection: ProviderConnectionView, models: readonly ModelView[]): Markup {
	if (!data.viewer.admin) {
		return h`<div class="field"><span class="label">Model</span><span class="mono">${connection.model || "No model chosen"}</span></div>`;
	}

	const domId = "connection-" + connection.id.replaceAll(/[^A-Za-z0-9_-]/g, "-");
	const hasModels = models.length > 0;
	const current = connection.model ?? "";
	const known = models.some((model) => model.id === current);
	const fallback = current && !known ? h`<option value="${current}" selected>${current}</option>` : "";

	return h`<form class="provider-model-form" method="post" action="${base(data)}/inference/model"><input type="hidden" name="connectionID" value="${connection.id}"><div class="field"><label class="label" for="${domId}-model">Model</label><div class="provider-model-row"><select class="select" id="${domId}-model" name="model" required${hasModels ? "" : raw(" disabled")}>${fallback}${models.map((model) => option(model.id, modelOptionLabel(model), current === model.id))}</select><button class="btn btn-outline btn-sm" type="submit"${hasModels ? "" : raw(" disabled")}>Save model</button></div><p class="hint">${connection.active ? "This model answers in the agent's conversations." : hasModels ? "Used when this connection is active." : "No chat models are available for this provider yet."}</p></div></form>`;
}

/** The code inside a provider's sign-in instructions, when it names one. */
function instructionsCode(instructions: string): string | undefined {
	const nearby = instructions.match(/code[^A-Za-z0-9]*([A-Za-z0-9]+(?:-[A-Za-z0-9]+)+)/i)?.[1];
	if (nearby) return nearby;

	return instructions.match(/\b[A-Z0-9]{4,}(?:-[A-Z0-9]{4,})+\b/)?.[0];
}

const OAUTH_SCRIPT = raw(
	String.raw`<script>(function(){Array.prototype.forEach.call(document.querySelectorAll("[data-copy-code]"),function(button){button.addEventListener("click",function(){var text=button.getAttribute("data-copy-code")||"";if(!navigator.clipboard||!navigator.clipboard.writeText)return;navigator.clipboard.writeText(text).then(function(){var old=button.textContent;button.textContent="Copied";window.setTimeout(function(){button.textContent=old;},1400);},function(){});});});var root=document.querySelector("[data-oauth-poll]");if(!root)return;var url=root.getAttribute("data-oauth-check");var status=root.querySelector("[data-oauth-status]");var message=root.querySelector("[data-oauth-message]");var recheck=root.querySelector("[data-oauth-recheck]");var finished=false;var checking=false;var timer=null;var copy=status?status.textContent:"";function setStatus(text,tone){if(!status)return;status.textContent="";var dot=document.createElement("span");dot.className="dot dot-"+tone;status.appendChild(dot);status.appendChild(document.createTextNode(text));status.className="badge badge-"+tone;}function say(text){if(message)message.textContent=text;}function schedule(){window.clearTimeout(timer);if(finished)return;timer=window.setTimeout(function(){check(false);},3000);}function check(manual){if(finished||checking)return;checking=true;if(manual){say("Checking sign-in…");if(recheck)recheck.setAttribute("aria-disabled","true");}window.fetch(url,{headers:{accept:"application/json"},cache:"no-store",credentials:"same-origin"}).then(function(response){if(!response.ok)throw new Error("status");return response.json();}).then(function(data){if(data.status==="complete"){finished=true;say("Connected. Loading your providers…");window.location.href=data.redirect||root.getAttribute("data-oauth-done")||window.location.href;return;}if(data.status==="failed"||data.status==="expired"){finished=true;setStatus(data.status==="expired"?"Expired":"Failed","destructive");say(data.message||"The sign-in did not finish. Start again or try another method.");return;}if(manual)say("Still waiting for you to finish on the provider's site.");}).catch(function(){if(manual)say("Could not check right now. Trying again shortly.");}).then(function(){checking=false;if(recheck)recheck.removeAttribute("aria-disabled");if(!finished)schedule();});}if(recheck){recheck.addEventListener("click",function(event){event.preventDefault();check(true);});}document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible")check(false);});check(false);})();</script>`,
);

/** The second step of a provider sign-in: open the portal, enter the code, recheck. */
function oauthStep(data: ServerPageData, oauth: PendingOAuth, providerName: string): Markup {
	const checkUrl =
		base(data) +
		"/inference/oauth/check?integrationID=" +
		encodeURIComponent(oauth.integrationID) +
		"&attemptID=" +
		encodeURIComponent(oauth.attemptID);
	const pollUrl = checkUrl + "&format=json";
	const doneUrl = base(data) + "/inference?ok=" + encodeURIComponent("Provider connected.");
	const code = instructionsCode(oauth.instructions);
	const leftover = code ? oauth.instructions.replace(code, "").replace(/[:\-–—]\s*$/, "").trim() : "";
	const instructions = /^enter (the |this )?code$/i.test(leftover) ? "" : leftover;
	const codeBlock = code
		? h`<div class="oauth-code"><div class="oauth-code-label">Enter this code on ${providerName}</div><div class="oauth-code-row"><span class="oauth-code-value" data-oauth-code>${code}</span><button class="btn btn-outline btn-sm" type="button" data-copy-code="${code}">Copy</button></div></div>`
		: h`<div class="oauth-code"><div class="oauth-code-label">Continue on ${providerName}</div><div class="oauth-instructions">${oauth.instructions}</div></div>`;

	return h`<section class="panel connect-flow" data-oauth-poll data-oauth-check="${pollUrl}" data-oauth-done="${doneUrl}"><div class="panel-head"><div class="provider-head">${providerLogo(oauth.integrationID, "mark connect-mark")}<div><h2 class="provider-name">Finish connecting ${providerName}</h2><div class="provider-meta">Step 2 of 2 · Enter the code, then recheck</div></div></div><span class="badge badge-warning" data-oauth-status><span class="dot dot-warning"></span>Waiting</span></div><div class="panel-body stack"><div class="connect-steps"><span class="connect-step is-done"><span class="connect-step-num">${icon("check")}</span>Open ${providerName}</span><span class="connect-step-arrow" aria-hidden="true">→</span><span class="connect-step is-current"><span class="connect-step-num">2</span>Enter the code</span><span class="connect-step-arrow" aria-hidden="true">→</span><span class="connect-step"><span class="connect-step-num">3</span>Recheck</span></div>${codeBlock}${instructions ? h`<p class="hint oauth-instructions-text">${instructions}</p>` : ""}<div class="connect-actions"><a class="btn btn-primary btn-lg" href="${oauth.url}" target="_blank" rel="noreferrer">${icon("external")} Open ${providerName}</a><a class="btn btn-outline btn-lg" href="${checkUrl}" data-oauth-recheck>${icon("refresh")} Recheck</a></div><p class="hint" data-oauth-message>This page checks in the background and moves on when the sign-in finishes.</p><details class="disclosure"><summary>${icon("chevron-right")} Have a code to paste back?</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/oauth/complete" class="form-grid"><input type="hidden" name="integrationID" value="${oauth.integrationID}"><input type="hidden" name="attemptID" value="${oauth.attemptID}"><div class="field"><label class="label" for="oauthCode">Code</label><input class="input" id="oauthCode" name="code" autocomplete="one-time-code"></div><div class="form-actions"><button class="btn btn-outline btn-sm" type="submit">Finish sign-in</button></div></form></div></details><form method="post" action="${base(data)}/inference/oauth/cancel"><input type="hidden" name="integrationID" value="${oauth.integrationID}"><input type="hidden" name="attemptID" value="${oauth.attemptID}"><button class="btn-link danger" type="submit">Cancel sign-in</button></form></div></section>${OAUTH_SCRIPT}`;
}

function connectionRow(connection: ProviderConnectionView, href: string): Markup {
	const subtitle = [
		connection.providerName,
		connection.model ?? "No model chosen",
	].join(" · ");

	return h`<a class="row row-link provider-connection-row" href="${href}">${providerLogo(connection.integrationID)}<div class="row-main"><div class="row-title"><span class="truncate">${connection.label}</span>${connection.active ? badge("Active", "success", true) : badge("Connected")}</div><div class="row-sub">${subtitle}</div></div><div class="row-actions">${icon("arrow-right", "row-arrow")}</div></a>`;
}

function providerPickerPage(data: ServerPageData): Markup {
	const catalogue = data.providerCatalogue;
	const query = (data.providerQuery ?? "").trim();
	const lower = query.toLowerCase();
	const matches = (provider: ProviderView): boolean =>
		!lower || [provider.id, provider.name, methodSummary(provider)].some((value) => value.toLowerCase().includes(lower));
	const suggestedIds = new Set<string>(SUGGESTED_IDS);
	const ordered = [
		...SUGGESTED_IDS.flatMap((id) => catalogue.filter((provider) => provider.id === id)),
		...catalogue.filter((provider) => !suggestedIds.has(provider.id)),
	];
	const visible = ordered.filter(matches);
	const rows = visible.length
		? h`<div class="rows">${visible.map(
				(provider) =>
					h`<a class="row row-link provider-picker-row" href="${connectHref(data, provider.id)}">${providerLogo(provider.id)}<div class="row-main"><div class="row-title"><span class="truncate">${provider.name}</span>${provider.connectionCount ? badge(provider.connectionCount === 1 ? "1 connected" : provider.connectionCount + " connected", "success") : ""}</div><div class="row-sub">${methodSummary(provider)}</div></div><div class="row-actions"><span class="btn btn-outline btn-sm">${icon("plus")} Connect</span></div></a>`,
			)}</div>`
		: h`<div class="panel-body">${emptyState({
				icon: "search",
				title: "No providers match",
				description: query ? `Nothing matches "${query}". Try another name or id.` : "The agent has not reported any inference providers yet.",
				action: query ? h`<a class="btn btn-outline btn-sm" href="${connectHref(data)}">Clear search</a>` : undefined,
			})}</div>`;

	const body = emptyState({
		icon: "sparkles",
		title: "No providers reported",
		description: "The agent has not reported its inference providers yet. Check that it is running, then try again.",
	});

	return detailShell(
		data,
		{
			section: "inference",
			title: "Connect a provider",
			description: "Choose a provider to connect to this server. You can connect more than one account for the same provider.",
		},
		catalogue.length === 0
			? card({ body })
			: card({
					flush: true,
					body: h`<div class="provider-picker-search"><form class="search-form search-form-wide" method="get" action="${connectHref(data)}" role="search"><span class="search-icon">${icon("search")}</span><input class="input" type="search" name="q" value="${query}" placeholder="Search providers" aria-label="Search providers"></form></div>${rows}`,
				}),
	);
}

function connectMethodForm(data: ServerPageData, provider: ProviderView, method: ProviderMethodView, primary: boolean): Markup {
	const providerID = provider.id;
	const prefix = "oauth-" + (method.id ?? "method").replaceAll(/[^A-Za-z0-9_-]/g, "-");
	const isDevice = isDeviceSignIn(method);

	if (isDevice) {
		return h`<form method="post" action="${base(data)}/inference/oauth/start" class="form-grid"><input type="hidden" name="integrationID" value="${providerID}"><input type="hidden" name="methodID" value="${method.id ?? ""}">${(method.fields ?? []).map((entry) => renderFormField(entry, prefix))}<div class="field"><label class="label" for="${prefix}-label">Connection name <span class="muted">Optional</span></label><input class="input" id="${prefix}-label" name="label" placeholder="${provider.name}" autocomplete="off"></div><div class="connect-actions"><button class="btn btn-primary btn-lg btn-block" type="submit">${icon("external")} Connect with ${provider.name}</button></div><p class="hint">You will get a code to enter on ${provider.name} after this step.</p></form>`;
	}

	return h`<form method="post" action="${base(data)}/inference/oauth/start" class="form-grid"><input type="hidden" name="integrationID" value="${providerID}"><input type="hidden" name="methodID" value="${method.id ?? ""}">${(method.fields ?? []).map((entry) => renderFormField(entry, prefix))}<div class="field"><label class="label" for="${prefix}-label">Connection name <span class="muted">Optional</span></label><input class="input" id="${prefix}-label" name="label" placeholder="${provider.name}" autocomplete="off"></div><div class="connect-actions"><button class="btn ${primary ? "btn-primary btn-lg" : "btn-outline"} btn-block" type="submit">${icon("external")} ${method.label}</button></div></form>`;
}

function keyMethodForm(data: ServerPageData, provider: ProviderView, method: ProviderMethodView, primary: boolean): Markup {
	const id = "key-" + provider.id.replaceAll(/[^A-Za-z0-9_-]/g, "-");

	return h`<form method="post" action="${base(data)}/inference/connect" class="form-grid"><input type="hidden" name="integrationID" value="${provider.id}"><div class="field"><label class="label" for="${id}">${method.label || "API key"}</label><input class="input" id="${id}" name="key" type="password" required autocomplete="off"></div><div class="field"><label class="label" for="${id}-label">Connection name <span class="muted">Optional</span></label><input class="input" id="${id}-label" name="label" placeholder="${provider.name}" autocomplete="off"></div>${(method.fields ?? []).map((entry) => renderFormField(entry, id))}<div class="connect-actions"><button class="btn ${primary ? "btn-primary btn-lg" : "btn-outline"} btn-block" type="submit">${icon("key")} Connect with a key</button></div></form>`;
}

/** The dedicated page for one provider: start a sign-in, or finish one with its code. */
function connectPage(data: ServerPageData, id: string): Markup {
	const provider = data.providerCatalogue.find((entry) => entry.id === id);
	const name = provider?.name ?? id;
	const methods = provider?.methods ?? [];

	if (!data.viewer.admin) {
		return detailShell(
			data,
			{ section: "inference", title: "Connect " + name },
			alert("info", "Only an admin can connect a provider."),
		);
	}

	if (data.oauth && data.oauth.integrationID === id) {
		return detailShell(
			data,
			{
				section: "inference",
				title: "Connect " + name,
				description: "Finish signing in to add this connection.",
			},
			oauthStep(data, data.oauth, name),
		);
	}

	const device = methods.filter(isDeviceSignIn);
	const browser = methods.filter((method) => method.type === "oauth" && !isDeviceSignIn(method));
	const key = methods.find((method) => method.type === "key");
	const blocks: Markup[] = [];
	const hasDevice = device.length > 0;

	for (const method of device) {
		blocks.push(connectMethodForm(data, provider ?? { id, name, connected: false, methods: [] }, method, blocks.length === 0));
	}

	if (key) {
		const primary = !hasDevice;
		if (blocks.length > 0) blocks.push(h`<div class="connect-or"><span>or use an API key</span></div>`);
		blocks.push(keyMethodForm(data, provider ?? { id, name, connected: false, methods: [] }, key, primary));
	}

	const usable = blocks.length > 0 ? h`${blocks}` : emptyState({
		icon: "key",
		title: browser.length > 0 ? "Sign-in needs a local browser" : "No sign-in available",
		description:
			browser.length > 0
				? "This provider only offers a browser sign-in that redirects to localhost, which a hosted agent cannot receive. Use an API key if it offers one."
				: "This provider only connects through a local command or an environment variable, which a hosted agent cannot use.",
	});
	const browserNote = browser.length
		? h`<p class="hint">${browser.map((method) => method.label).join(", ")} opens a browser sign-in that redirects to localhost, which a hosted agent cannot receive, so it is not offered here.</p>`
		: "";
	const description = hasDevice
		? `Sign in to ${name} to let this agent answer with its models. You can add more than one connection.`
		: provider
			? `Connect ${name} to let this agent answer with its models. You can add more than one connection.`
			: "Eryn does not know this provider. Check the id, or connect it with a key.";

	return detailShell(
		data,
		{
			section: "inference",
			title: "Connect " + name,
			description,
		},
		h`<section class="panel connect-card"><div class="connect-hero">${providerLogo(id, "connect-logo")}<h2 class="connect-name">Connect with ${name}</h2><p class="connect-desc">${hasDevice ? `You will open ${name}'s sign-in page and enter a short code to finish linking.` : description}</p></div><div class="connect-body">${usable}${browserNote ? h`<div class="connect-note">${browserNote}</div>` : ""}</div></section>`,
	);
}

function providersCard(data: ServerPageData): Markup {
	const connections = data.providerConnections;
	const body = connections.length
		? h`<div class="rows">${connections.map((connection) => connectionRow(connection, connectionHref(data, connection.id)))}</div><div class="panel-foot"><span class="hint">The active connection's model answers in the agent's conversations.</span></div>`
		: h`<div class="panel-body">${emptyState({
				icon: "sparkles",
				title: "No providers connected",
				description: "Connect a provider so the agent has a model to answer with. You can sign in to more than one account for the same provider.",
				action: data.viewer.admin ? h`<a class="btn btn-primary btn-sm" href="${connectHref(data)}">${icon("plus")} Add provider</a>` : undefined,
			})}</div>`;

	return card({
		title: "Providers",
		description: "The credentials the agent can answer with.",
		action: data.viewer.admin && connections.length > 0 ? h`<a class="btn btn-primary btn-sm" href="${connectHref(data)}">${icon("plus")} Add provider</a>` : undefined,
		flush: true,
		body,
	});
}

/** The dedicated page for one connected provider credential. */
function connectionPage(data: ServerPageData, connectionId: string): Markup {
	const connection = data.providerConnections.find((entry) => entry.id === connectionId);

	if (!connection) {
		return detailShell(
			data,
			{ section: "inference", title: "Provider connection" },
			alert("destructive", "That provider connection is not here anymore."),
		);
	}

	const models = data.models.filter((model) => model.integrationID === connection.integrationID);
	const methodLabel =
		connection.method === "key" ? "Connected with an API key." : connection.method === "oauth" ? "Signed in with an OAuth flow." : "Connected provider.";
	const activeControl = data.viewer.admin
		? h`<form method="post" action="${base(data)}/inference/active"><input type="hidden" name="connectionID" value="${connection.id}"><button class="active-choice${connection.active ? " is-active" : ""}" type="submit" aria-pressed="${connection.active ? "true" : "false"}"${connection.active ? raw(" disabled") : ""}><span class="active-box" aria-hidden="true">${connection.active ? icon("check") : ""}</span><span>${connection.active ? "Active" : "Set active"}</span></button></form>`
		: connection.active
			? badge("Active", "success", true)
			: badge("Inactive");
	const disconnect = data.viewer.admin
		? h`<form method="post" action="${base(data)}/inference/disconnect"><input type="hidden" name="connectionID" value="${connection.id}"><button class="btn-link danger" type="submit" aria-label="Disconnect ${connection.label}">Disconnect</button></form>`
		: "";

	const head = h`<section class="panel"><div class="panel-head"><div class="provider-head">${providerLogo(connection.integrationID, "mark connect-mark")}<div><h2 class="provider-name">${connection.label}</h2><div class="provider-meta">${connection.providerName} · ${methodLabel}</div></div></div><div class="panel-action">${activeControl}${disconnect}</div></div><div class="panel-body">${modelPicker(data, connection, models)}</div></section>`;

	const details = card({
		title: "Connection details",
		description: "This credential is one of the providers the agent may use.",
		flush: true,
		body: h`<div class="rows"><div class="row"><span class="mark">${icon("sparkles")}</span><div class="row-main"><div class="row-title">Provider</div><div class="row-sub">${connection.providerName}</div></div></div><div class="row"><span class="mark">${icon("key")}</span><div class="row-main"><div class="row-title">Sign-in method</div><div class="row-sub">${methodLabel}</div></div></div><div class="row"><span class="mark">${icon("bolt")}</span><div class="row-main"><div class="row-title">Model</div><div class="row-sub mono">${connection.model ?? "No model chosen"}</div></div></div></div>`,
	});

	return detailShell(
		data,
		{
			section: "inference",
			title: connection.label,
			description: "Manage this provider connection and the model it answers with.",
			meta: h`${connection.active ? badge("Active", "success", true) : badge("Connected")}${badge(connection.providerName)}`,
		},
		h`<div class="stack">${head}${details}</div>`,
	);
}

export function model(data: ServerPageData): Markup {
	if (data.inferenceView === "connect" || data.inferenceProvider) {
		return data.inferenceProvider ? connectPage(data, data.inferenceProvider) : providerPickerPage(data);
	}

	if (data.inferenceView === "detail" && data.inferenceConnectionId) {
		return connectionPage(data, data.inferenceConnectionId);
	}

	return h`<div class="page-enter stack"><header data-slot="page-header" class="page-header"><div class="page-header-body"><h1 data-slot="page-title">Inference</h1><p data-slot="page-description" class="lede">The providers the agent can use, and the model each connection answers with.</p></div>${data.viewer.admin ? h`<div data-slot="page-actions" class="page-actions"><a class="btn btn-primary" href="${connectHref(data)}">${icon("plus")} Add provider</a></div>` : ""}</header>${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${providersCard(data)}</div>`;
}

export async function load({ target, url, options }: SectionScope): Promise<SectionData> {
	const inference = await target.inference().catch(() => ({ providers: [], models: [], connections: [] }));
	const provider = (url.searchParams.get("provider") ?? "").trim() || undefined;
	const connectionId = options.inferenceConnectionId;
	const connection = connectionId ? inference.connections.find((entry) => entry.id === connectionId) : undefined;

	const result: SectionData = {
		models: inference.models,
		providerCatalogue: inference.providers,
		providerConnections: inference.connections,
		inferenceProvider: provider,
		inferenceConnectionId: connectionId,
	};

	if (options.inferenceView === "detail" && !connection) {
		return { ...result, missing: true };
	}

	return result;
}

function answersOf(input: Pick<ActionInput, "fields" | "multiple">): RawAnswer {
	const raw: RawAnswer = {};

	for (const [name, value] of Object.entries(input.fields)) {
		if (name.startsWith("answer.")) raw[name.slice("answer.".length)] = value;
	}

	for (const [name, values] of Object.entries(input.multiple)) {
		if (name.startsWith("answer.") && values.length > 1) raw[name.slice("answer.".length)] = values;
	}

	return raw;
}

function connectionRedirect(id: string, connectionID: string): string {
	return serverHref(id, "inference") + "/" + encodeURIComponent(connectionID);
}

export const actions: ActionMap = {
	"inference/connect": async ({ env, id, origin, fields, multiple }) => {
		const integrationID = field(fields, "integrationID");
		const label = field(fields, "label").trim() || undefined;

		await fromWorker(env, origin)
			.server(id)
			.connectProvider(integrationID, field(fields, "key"), answersOf({ fields, multiple }), label);

		return { ok: "Provider connected.", redirect: serverHref(id, "inference") };
	},
	"inference/disconnect": async ({ env, id, origin, fields }) => {
		const connectionID = field(fields, "connectionID") || field(fields, "integrationID");

		await fromWorker(env, origin).server(id).disconnect(connectionID);

		return { ok: "Provider removed." };
	},
	"inference/model": async ({ env, id, origin, fields, track }) => {
		const connectionID = field(fields, "connectionID") || field(fields, "integrationID");
		const model = field(fields, "model");

		await fromWorker(env, origin).server(id).setProviderModel(connectionID, model);
		track("eryn_model_selected", { provider: connectionID, model });

		return { ok: "Model saved.", redirect: connectionRedirect(id, connectionID) };
	},
	"inference/active": async ({ env, id, origin, fields }) => {
		const connectionID = field(fields, "connectionID") || field(fields, "integrationID");

		await fromWorker(env, origin).server(id).setActiveProvider(connectionID);

		return { ok: "Active provider updated.", redirect: connectionRedirect(id, connectionID) };
	},
	"inference/oauth/start": async ({ env, id, origin, fields, multiple, track }) => {
		const integrationID = field(fields, "integrationID");
		const label = field(fields, "label").trim() || undefined;
		const attempt = await fromWorker(env, origin)
			.server(id)
			.oauthStart(integrationID, field(fields, "methodID") || undefined, answersOf({ fields, multiple }), label);

		track("eryn_provider_oauth_started", { provider: integrationID });

		return {
			redirect:
				serverHref(id, "inference") +
				"/connect?provider=" +
				encodeURIComponent(integrationID) +
				"&attempt=" +
				encodeURIComponent(attempt.attemptID),
		};
	},
	"inference/oauth/complete": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).oauthComplete(field(fields, "integrationID"), field(fields, "attemptID"), field(fields, "code") || undefined);

		return { ok: "Provider connected.", redirect: serverHref(id, "inference") };
	},
	"inference/oauth/check": async ({ env, id, origin, fields }) => {
		const attemptID = field(fields, "attemptID");
		const status = await fromWorker(env, origin).server(id).oauthStatus(field(fields, "integrationID"), attemptID);

		if (status.status === "complete") return { ok: "Provider connected.", redirect: serverHref(id, "inference") };
		if (status.status === "failed") throw botError(status.message ?? "The provider sign-in failed.");
		if (status.status === "expired") throw botError("That sign-in expired. Start again or try another method.");

		return { ok: "Still waiting for the provider." };
	},
	"inference/oauth/cancel": async ({ env, id, origin, fields, track }) => {
		const integrationID = field(fields, "integrationID");

		await fromWorker(env, origin).server(id).oauthCancel(integrationID, field(fields, "attemptID"));
		track("eryn_provider_oauth_cancelled", { provider: integrationID });

		return { ok: "Provider sign-in cancelled.", redirect: serverHref(id, "inference") };
	},
};
