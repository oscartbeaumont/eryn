/** The model section: the model that answers, and the providers the host may use. */

import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { providerLogoPath } from "../../provider-logos.ts";
import type { ModelView, ProviderFormFieldView, ProviderMethodView, ProviderView, RawAnswer } from "../../server/do.ts";
import { alert, badge, card, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h, raw } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option } from "../pages.ts";
import { base, detailShell, masthead } from "./shared.ts";
import type { ActionInput, ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

function oauthCard(data: ServerPageData): Markup {
	if (!data.oauth) return h``;

	const oauth = data.oauth;
	const checkUrl =
		base(data) +
		"/inference/oauth/check?integrationID=" +
		encodeURIComponent(oauth.integrationID) +
		"&attemptID=" +
		encodeURIComponent(oauth.attemptID);

	return h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Finish provider sign-in</h2><div class="panel-desc">${oauth.instructions}</div></div>${badge("Waiting", "warning", true)}</div><div class="panel-body"><div class="stack-sm"><div class="form-actions"><a class="btn btn-primary" href="${oauth.url}" target="_blank" rel="noreferrer">${icon("external")} Open sign-in page</a><a class="btn btn-outline" href="${checkUrl}">Check now</a></div>${oauth.mode === "auto" ? h`<p class="hint">This page checks automatically.</p>` : ""}<details class="disclosure"><summary>${icon("chevron-right")} Have a code?</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/oauth/complete" class="form-grid"><input type="hidden" name="integrationID" value="${oauth.integrationID}"><input type="hidden" name="attemptID" value="${oauth.attemptID}"><div class="field"><label class="label" for="oauthCode">Code</label><input class="input" id="oauthCode" name="code" autocomplete="one-time-code"></div><button class="btn btn-outline btn-sm" type="submit">Finish sign-in</button></form></div></details><form method="post" action="${base(data)}/inference/oauth/cancel"><input type="hidden" name="integrationID" value="${oauth.integrationID}"><input type="hidden" name="attemptID" value="${oauth.attemptID}"><button class="btn-link danger" type="submit">Cancel sign-in</button></form></div></div></section>`;
}

/** Provider ids shown as quick picks before the rest of the instance's list. */
const SUGGESTED_IDS = ["opencode", "openrouter"] as const;

/**
 * A device-code (or headless) sign-in shows a code and polls, so it finishes
 * from the console. A browser redirect lands on the host's localhost, which
 * the console cannot receive.
 */
function isDeviceSignIn(method: ProviderMethodView): boolean {
	return method.type === "oauth" && /device|headless/i.test((method.id ?? "") + " " + method.label);
}

function methodNeedsForm(method: ProviderMethodView): boolean {
	return (method.fields ?? []).some((field) => !field.hidden);
}

function hasUsableSignIn(provider: ProviderView): boolean {
	return provider.methods.some((method) => method.type === "key" || isDeviceSignIn(method));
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

function connectHref(data: ServerPageData, id: string): string {
	return base(data) + "/inference?provider=" + encodeURIComponent(id);
}

function providerLogo(id: string): Markup {
	return h`<span class="mark" aria-hidden="true"><span class="provider-logo" style="--provider-logo:url('${providerLogoPath(id)}')"></span></span>`;
}

function fieldDefault(field: ProviderFormFieldView): string {
	if (field.default === undefined) return "";
	if (Array.isArray(field.default)) return field.default.join(",");

	return String(field.default);
}

function hiddenFieldInputs(fields: readonly ProviderFormFieldView[] | undefined): Markup {
	return h`${(fields ?? [])
		.filter((entry) => entry.hidden && entry.default !== undefined)
		.map((entry) => h`<input type="hidden" name="answer.${entry.key}" value="${fieldDefault(entry)}">`)}`;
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

function providerAction(data: ServerPageData, provider: ProviderView): Markup {
	if (!data.viewer.admin) return badge("Not connected");

	const inline = provider.methods.find((method) => isDeviceSignIn(method) && !methodNeedsForm(method));

	if (inline) {
		return h`<form method="post" action="${base(data)}/inference/oauth/start"><input type="hidden" name="integrationID" value="${provider.id}"><input type="hidden" name="methodID" value="${inline.id ?? "device"}">${hiddenFieldInputs(inline.fields)}<button class="btn btn-primary btn-sm" type="submit" aria-label="Connect ${provider.name}">Connect</button></form>`;
	}

	if (hasUsableSignIn(provider)) {
		return h`<a class="btn btn-outline btn-sm" href="${connectHref(data, provider.id)}" aria-label="Connect ${provider.name}">Connect</a>`;
	}

	return badge("Unavailable");
}

function providerRow(data: ServerPageData, provider: ProviderView): Markup {
	const href = data.viewer.admin && hasUsableSignIn(provider) ? connectHref(data, provider.id) : undefined;
	const title = href
		? h`<a class="row-stretch-link truncate" href="${href}">${provider.name}</a>`
		: h`<span class="truncate">${provider.name}</span>`;

	return h`<div class="row${href ? " row-link row-stretch" : ""}">${providerLogo(provider.id)}<div class="row-main"><div class="row-title">${title}</div><div class="row-sub">${methodSummary(provider)}</div></div><div class="row-actions">${providerAction(data, provider)}</div></div>`;
}

function connectedProvider(data: ServerPageData, provider: ProviderView, models: readonly ModelView[]): Markup {
	const domId = "provider-" + provider.id.replaceAll(/[^A-Za-z0-9_-]/g, "-");
	const active = provider.active === true;
	const connection = data.providers.find((entry) => entry.integrationID === provider.id);
	const connectionLabel =
		connection?.method === "key"
			? "Connected with an API key."
			: connection?.method === "oauth"
				? "Signed in with an OAuth flow."
				: "Connected provider.";
	const activeControl = data.viewer.admin
		? h`<form method="post" action="${base(data)}/inference/active"><input type="hidden" name="integrationID" value="${provider.id}"><button class="active-choice${active ? " is-active" : ""}" type="submit" aria-pressed="${active ? "true" : "false"}"${active ? raw(" disabled") : ""}><span class="active-box" aria-hidden="true">${active ? icon("check") : ""}</span><span>${active ? "Active" : "Set active"}</span></button></form>`
		: active
			? badge("Active", "success", true)
			: badge("Inactive");
	const disconnect = data.viewer.admin
		? h`<form method="post" action="${base(data)}/inference/disconnect"><input type="hidden" name="integrationID" value="${provider.id}"><button class="btn-link danger" type="submit" aria-label="Disconnect ${provider.name}">Disconnect</button></form>`
		: "";
	const hasModels = models.length > 0;
	const modelControl = data.viewer.admin
		? h`<form class="provider-model-form" method="post" action="${base(data)}/inference/model"><input type="hidden" name="integrationID" value="${provider.id}"><div class="field"><label class="label" for="${domId}-model">Model</label><div class="provider-model-row"><input class="input mono" id="${domId}-model" name="model" list="${domId}-models" value="${provider.model ?? ""}" placeholder="${hasModels ? `Search ${models.length} models` : "No chat models available"}" required autocomplete="off" spellcheck="false"${hasModels ? "" : raw(" disabled")}><datalist id="${domId}-models">${models.map((model) => h`<option value="${model.id}">${model.name}</option>`)}</datalist><button class="btn btn-outline btn-sm" type="submit"${hasModels ? "" : raw(" disabled")}>Save model</button></div>${active ? h`<p class="hint">This model answers in the agent's conversations.</p>` : ""}</div></form>`
		: h`<div class="provider-model-readonly"><span class="label">Model</span><span class="mono">${provider.model || "No model chosen"}</span></div>`;

	return h`<section class="provider-connection"><div class="row">${providerLogo(provider.id)}<div class="row-main"><div class="row-title"><span class="truncate">${provider.name}</span>${badge("Connected", "success", true)}</div><div class="row-sub">${connectionLabel}</div></div><div class="row-actions">${activeControl}${disconnect}</div></div><div class="provider-model">${modelControl}</div></section>`;
}

function providersCard(data: ServerPageData): Markup {
	const catalogue = data.providerCatalogue;
	const connected = catalogue.filter((provider) => provider.connected);
	const unconnected = catalogue.filter((provider) => !provider.connected);
	const query = (data.providerQuery ?? "").trim();
	const lower = query.toLowerCase();
	const matches = (provider: ProviderView): boolean =>
		!lower || [provider.id, provider.name, methodSummary(provider)].some((value) => value.toLowerCase().includes(lower));
	const modelsByIntegration = new Map<string, ModelView[]>();

	for (const model of data.models) {
		const list = modelsByIntegration.get(model.integrationID);

		if (list) list.push(model);
		else modelsByIntegration.set(model.integrationID, [model]);
	}

	const suggestedIds = new Set<string>(SUGGESTED_IDS);
	const suggested = SUGGESTED_IDS.flatMap((id) => {
		const provider = unconnected.find((entry) => entry.id === id);

		return provider ? [provider] : [];
	});
	const suggestedRows = query
		? ""
		: h`${suggested.map((provider) => providerRow(data, provider))}`;
	const others = query ? unconnected : unconnected.filter((provider) => !suggestedIds.has(provider.id));
	const visible = others.filter(matches);
	const browser = others.length
		? h`<details class="provider-browser"${query ? raw(" open") : ""}><summary>${icon("chevron-right")}<span>${query ? "Search results" : "Browse other providers"}</span><span class="provider-browser-count">${others.length}</span></summary><div class="provider-browser-body"><form class="provider-browser-search" method="get" action="${base(data)}/inference" role="search"><span class="search-icon">${icon("search")}</span><input class="input" type="search" name="q" value="${query}" placeholder="Search providers" aria-label="Search providers"></form>${
				visible.length
					? h`<div class="rows">${visible.map((provider) => providerRow(data, provider))}</div>`
					: h`<div class="panel-body">${emptyState({ icon: "search", title: "No providers match", description: `Nothing matches "${query}". Try another name or id.` })}</div>`
			}</div></details>`
		: "";
	const connectedBody = connected.length
		? h`<div class="provider-connections">${connected.map((provider) => connectedProvider(data, provider, modelsByIntegration.get(provider.id) ?? []))}</div>`
		: "";
	const hasAddOptions = suggestedRows !== "" || browser !== "";
	const subhead = connected.length > 0 && hasAddOptions ? h`<div class="provider-subhead">Add a provider</div>` : "";
	const addRows = suggestedRows !== "" ? h`<div class="rows">${suggestedRows}</div>` : "";
	const empty =
		catalogue.length === 0
			? emptyState({
					icon: "key",
					title: "No providers reported",
					description: "The agent has not reported its inference providers yet. Check that it is running, then try again.",
				})
			: h`${connectedBody}${subhead}${addRows}${browser}${unconnected.length === 0 ? h`<div class="panel-foot"><span class="hint">All providers reported by the agent are connected.</span></div>` : ""}`;

	return card({
		title: "Providers",
		description: "Where the agent's models come from. The active provider's model answers in its conversations.",
		flush: true,
		body: catalogue.length === 0 ? h`<div class="panel-body">${empty}</div>` : empty,
	});
}

function oauthMethodForm(data: ServerPageData, providerID: string, method: ProviderMethodView, primary: boolean): Markup {
	const prefix = "oauth-" + (method.id ?? "method").replaceAll(/[^A-Za-z0-9_-]/g, "-");

	return h`<form method="post" action="${base(data)}/inference/oauth/start" class="form-grid"><input type="hidden" name="integrationID" value="${providerID}"><input type="hidden" name="methodID" value="${method.id ?? ""}">${(method.fields ?? []).map((entry) => renderFormField(entry, prefix))}<div class="form-actions"><button class="btn ${primary ? "btn-primary" : "btn-outline"}" type="submit">${method.label}</button></div></form>`;
}

function keyMethodForm(data: ServerPageData, providerID: string, method: ProviderMethodView, primary: boolean): Markup {
	const id = "key-" + providerID.replaceAll(/[^A-Za-z0-9_-]/g, "-");

	return h`<form method="post" action="${base(data)}/inference/connect" class="form-grid"><input type="hidden" name="integrationID" value="${providerID}"><div class="field"><label class="label" for="${id}">${method.label}</label><input class="input" id="${id}" name="key" type="password" required autocomplete="off"></div>${(method.fields ?? []).map((entry) => renderFormField(entry, id))}<div class="form-actions"><button class="btn ${primary ? "btn-primary" : "btn-outline"}" type="submit">Connect with a key</button></div></form>`;
}

/** The page for one provider's sign-in methods. */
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

	const device = methods.filter(isDeviceSignIn);
	const browser = methods.filter((method) => method.type === "oauth" && !isDeviceSignIn(method));
	const key = methods.find((method) => method.type === "key");
	const blocks: Markup[] = [];

	for (const method of device) {
		blocks.push(
			h`<div class="stack-sm">${oauthMethodForm(data, id, method, blocks.length === 0)}<p class="hint">You get a link and a code to approve on the provider's site, then this page picks up the sign-in. If the provider shows you a code instead, paste it back here.</p></div>`,
		);
	}

	if (key) blocks.push(h`<div class="stack-sm">${keyMethodForm(data, id, key, blocks.length === 0)}</div>`);

	const usable = blocks.reduce<Markup>((combined, block, index) => (index === 0 ? block : h`${combined}<div class="divider"></div>${block}`), h``);
	const browserNote = browser.length
		? h`<p class="hint">${browser.map((method) => method.label).join(", ")} opens a browser sign-in that redirects to localhost, which a hosted agent cannot receive, so it is not offered here.</p>`
		: "";
	const body = blocks.length > 0
		? h`${usable}${browserNote ? h`<div class="divider"></div>${browserNote}` : ""}`
		: emptyState({
				icon: "key",
				title: browser.length > 0 ? "Sign-in needs a local browser" : "No sign-in available",
				description:
					browser.length > 0
						? "This provider only offers a browser sign-in that redirects to localhost, which a hosted agent cannot receive. Use an API key if it offers one."
						: "This provider only connects through a local command or an environment variable, which a hosted agent cannot use.",
			});

	return detailShell(
		data,
		{
			section: "inference",
			title: "Connect " + name,
			description: provider
				? "Sign in, then choose one of its models on the Inference page."
				: "Eryn does not know this provider. Check the id, or connect it with a key.",
		},
		h`${oauthCard(data)}${card({ body })}`,
	);
}

export function model(data: ServerPageData): Markup {
	if (data.inferenceProvider) return connectPage(data, data.inferenceProvider);

	return h`<div class="page-enter stack">${masthead({
		title: "Inference",
		description: "The providers the agent can use, and the model each one answers with.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${oauthCard(data)}${providersCard(data)}</div>`;
}

export async function load({ target, url }: SectionScope): Promise<SectionData> {
	const inference = await target.inference().catch(() => ({ providers: [], models: [] }));
	const provider = url.searchParams.get("provider")?.trim() || undefined;

	return { models: inference.models, providerCatalogue: inference.providers, inferenceProvider: provider };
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

export const actions: ActionMap = {
	"inference/connect": async ({ env, id, origin, fields, multiple }) => {
		await fromWorker(env, origin)
			.server(id)
			.connectProvider(field(fields, "integrationID"), field(fields, "key"), answersOf({ fields, multiple }));

		return { ok: "Provider connected." };
	},
	"inference/disconnect": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).disconnect(field(fields, "integrationID"));

		return { ok: "Provider removed." };
	},
	"inference/model": async ({ env, id, origin, fields, track }) => {
		const integrationID = field(fields, "integrationID");
		const model = field(fields, "model");

		await fromWorker(env, origin).server(id).setProviderModel(integrationID, model);
		track("eryn_model_selected", { provider: integrationID, model });

		return { ok: "Model saved." };
	},
	"inference/active": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).setActiveProvider(field(fields, "integrationID"));

		return { ok: "Active provider updated." };
	},
	"inference/oauth/start": async ({ env, id, origin, fields, multiple, track }) => {
		const integrationID = field(fields, "integrationID");
		const attempt = await fromWorker(env, origin)
			.server(id)
			.oauthStart(integrationID, field(fields, "methodID") || undefined, answersOf({ fields, multiple }));

		track("eryn_provider_oauth_started", { provider: integrationID });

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
		if (status.status === "failed") throw botError(status.message ?? "The provider sign-in failed.");

		return { ok: "Still waiting for the provider.", query: { oauth: attemptID } };
	},
	"inference/oauth/cancel": async ({ env, id, origin, fields, track }) => {
		const integrationID = field(fields, "integrationID");

		await fromWorker(env, origin).server(id).oauthCancel(integrationID, field(fields, "attemptID"));
		track("eryn_provider_oauth_cancelled", { provider: integrationID });

		return { ok: "Provider sign-in cancelled." };
	},
};
