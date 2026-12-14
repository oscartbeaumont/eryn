/** The model section: the model that answers, and the providers the host may use. */

import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { alert, badge, card, codeChip, emptyState } from "../components.ts";
import { brandIcon, icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { base, detailShell, masthead } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

function oauthCard(data: ServerPageData): Markup {
	if (!data.oauth) return h``;

	const oauth = data.oauth;
	const opencode = oauth.integrationID === "opencode";
	const checkUrl =
		base(data) +
		"/inference/oauth/check?integrationID=" +
		encodeURIComponent(oauth.integrationID) +
		"&attemptID=" +
		encodeURIComponent(oauth.attemptID);

	return h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">${opencode ? "Connect OpenCode Console" : "Finish provider sign-in"}</h2><div class="panel-desc">${oauth.instructions}</div></div>${badge("Waiting", "warning", true)}</div><div class="panel-body"><div class="stack-sm"><div class="form-actions"><a class="btn btn-primary" href="${oauth.url}" target="_blank" rel="noreferrer">${icon("external")} ${opencode ? "Open OpenCode Console" : "Open sign-in page"}</a><a class="btn btn-outline" href="${checkUrl}">Check now</a></div>${oauth.mode === "auto" ? h`<p class="hint">This page checks automatically.</p>` : ""}<details class="disclosure"><summary>${icon("chevron-right")} Have a code?</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/oauth/complete" class="form-grid"><input type="hidden" name="integrationID" value="${oauth.integrationID}"><input type="hidden" name="attemptID" value="${oauth.attemptID}"><div class="field"><label class="label" for="oauthCode">Code</label><input class="input" id="oauthCode" name="code" autocomplete="one-time-code"></div><button class="btn btn-outline btn-sm" type="submit">Finish sign-in</button></form></div></details><form method="post" action="${base(data)}/inference/oauth/cancel"><input type="hidden" name="integrationID" value="${oauth.integrationID}"><input type="hidden" name="attemptID" value="${oauth.attemptID}"><button class="btn-link danger" type="submit">Cancel sign-in</button></form></div></div></section>`;
}

/** Providers shown first, before the search for any other. */
const FEATURED = [
	{ id: "opencode", name: "OpenCode Console", description: "One sign-in for many models, plus your remote MCP servers." },
	{ id: "openrouter", name: "OpenRouter", description: "One API key for hundreds of models from every major lab." },
] as const;

function providerName(data: ServerPageData, id: string): string {
	return FEATURED.find((entry) => entry.id === id)?.name ?? data.providerCatalogue.find((entry) => entry.id === id)?.name ?? id;
}

/** Whether a provider has a credential, from the host or from Eryn's own record. */
function isConnected(data: ServerPageData, id: string): boolean {
	return data.providers.some((provider) => provider.integrationID === id) || data.providerCatalogue.some((provider) => provider.id === id && provider.connected);
}

function connectHref(data: ServerPageData, id: string): string {
	return base(data) + "/inference?provider=" + encodeURIComponent(id);
}

/** The right-hand side of a provider row: its state and the one action that fits. */
function providerAction(data: ServerPageData, id: string): Markup {
	if (isConnected(data, id)) {
		const stored = data.providers.some((provider) => provider.integrationID === id);
		const disconnect = data.viewer.admin && stored
			? h`<form method="post" action="${base(data)}/inference/disconnect"><input type="hidden" name="integrationID" value="${id}"><button class="btn-link danger" type="submit" aria-label="Disconnect ${providerName(data, id)}">Disconnect</button></form>`
			: "";

		return h`${badge("Connected", "success", true)}${disconnect}`;
	}

	if (!data.viewer.admin) return badge("Not connected");
	if (id === "opencode") {
		return h`<form method="post" action="${base(data)}/inference/oauth/start"><input type="hidden" name="integrationID" value="opencode"><input type="hidden" name="methodID" value="device"><button class="btn btn-primary btn-sm" type="submit" aria-label="Connect ${providerName(data, id)}">Connect</button></form>`;
	}

	return h`<a class="btn btn-outline btn-sm" href="${connectHref(data, id)}" aria-label="Connect ${providerName(data, id)}">Connect</a>`;
}

function providerRow(data: ServerPageData, id: string, name: string, description: string, featured: boolean): Markup {
	const mark = featured ? h`<span class="mark">${brandIcon(id === "opencode" ? "opencode" : "openrouter")}</span>` : h`<span class="mark">${icon("key")}</span>`;
	const href = data.viewer.admin && !isConnected(data, id) ? connectHref(data, id) : undefined;
	const title = href
		? h`<a class="row-stretch-link truncate" href="${href}">${name}</a>`
		: h`<span class="truncate">${name}</span>`;

	return h`<div class="row${href ? " row-link row-stretch" : ""}">${mark}<div class="row-main"><div class="row-title">${title}</div><div class="row-sub">${description}</div></div><div class="row-actions">${providerAction(data, id)}</div></div>`;
}

function providersCard(data: ServerPageData): Markup {
	const featured = new Set<string>(FEATURED.map((entry) => entry.id));
	const others = [
		...new Set([
			...data.providers.map((provider) => provider.integrationID),
			...data.providerCatalogue.filter((provider) => provider.connected).map((provider) => provider.id),
		]),
	].filter((id) => !featured.has(id));
	const rows = h`${FEATURED.map((entry) => providerRow(data, entry.id, entry.name, entry.description, true))}${others.map((id) => providerRow(data, id, providerName(data, id), "Connected provider.", false))}`;
	const search = data.viewer.admin
		? h`<div class="panel-foot"><form method="get" action="${base(data)}/inference" class="inline-form"><label class="sr-only" for="providerSearch">Another provider</label><input class="input" id="providerSearch" name="provider" list="provider-options" placeholder="Search for another provider" autocomplete="off" required><datalist id="provider-options">${data.providerCatalogue.filter((provider) => !featured.has(provider.id) && !provider.connected).map((provider) => h`<option value="${provider.id}">${provider.name}</option>`)}</datalist><button class="btn btn-outline" type="submit">Continue</button></form></div>`
		: "";

	return card({
		title: "Providers",
		description: "Where the agent's models come from.",
		flush: true,
		body: h`<div class="rows">${rows}</div>${search}`,
	});
}

/** The model picker: a text field with the connected providers' models as suggestions. */
function modelCard(data: ServerPageData): Markup {
	const current = data.model ? codeChip(data.model) : badge("Not chosen", "warning");

	if (!data.viewer.admin) {
		return card({ title: "Model", description: "What answers in this server's conversations.", action: current, body: h`<p class="hint">An admin chooses the model.</p>` });
	}

	if (data.models.length === 0) {
		return card({
			title: "Model",
			description: "What answers in this server's conversations.",
			action: current,
			body: h`<p class="hint">Connect a provider above, then pick one of its models here.</p>`,
		});
	}

	const options = data.models.map((model) => h`<option value="${model.id}">${model.name} · ${model.providerName}</option>`);

	return card({
		title: "Model",
		description: "What answers in this server's conversations. Type to search the connected providers' models.",
		action: current,
		body: h`<form id="model-form" method="post" action="${base(data)}/inference/model" class="form-grid"><div class="field"><label class="label" for="model">Model</label><input class="input mono" id="model" name="model" list="model-options" value="${data.model}" placeholder="Search ${data.models.length} models" required autocomplete="off" spellcheck="false"><datalist id="model-options">${options}</datalist></div></form>`,
		footer: h`<button class="btn btn-primary" type="submit" form="model-form">Save model</button>`,
	});
}

/** The page for one provider's sign-in methods. */
function connectPage(data: ServerPageData, id: string): Markup {
	const provider = data.providerCatalogue.find((entry) => entry.id === id);
	const name = providerName(data, id);
	const methods = provider?.methods ?? (id === "openrouter" ? [{ type: "key" as const, label: "API key" }] : []);
	// Device-code sign-ins finish here; a browser redirect would land on localhost.
	const oauth = methods
		.filter((method) => method.type === "oauth")
		.sort((left, right) => Number(/device|headless|code/i.test(right.label)) - Number(/device|headless|code/i.test(left.label)));
	const key = methods.find((method) => method.type === "key");
	if (!data.viewer.admin) {
		return detailShell(
			data,
			{ section: "inference", title: "Connect " + name },
			alert("info", "Only an admin can connect a provider."),
		);
	}

	const oauthBody = oauth.length
		? h`<div class="stack-sm">${oauth.map((method) => h`<form method="post" action="${base(data)}/inference/oauth/start"><input type="hidden" name="integrationID" value="${id}"><input type="hidden" name="methodID" value="${method.id ?? ""}"><button class="btn btn-primary" type="submit">${method.label}</button></form>`)}<p class="hint">You get a link and a code to approve on the provider's site, then this page picks up the sign-in. If the provider shows you a code instead, paste it back here.</p></div>`
		: "";
	const keyBody = key
		? h`<form method="post" action="${base(data)}/inference/connect" class="form-grid"><input type="hidden" name="integrationID" value="${id}"><div class="field"><label class="label" for="key">${key.label}</label><input class="input" id="key" name="key" type="password" required autocomplete="off"></div><div class="form-actions"><button class="btn ${oauth.length ? "btn-outline" : "btn-primary"}" type="submit">Connect with a key</button></div></form>`
		: "";
	const body = oauthBody || keyBody
		? h`${oauthBody}${oauthBody && keyBody ? h`<div class="divider"></div>` : ""}${keyBody}`
		: emptyState({ icon: "key", title: "No sign-in available", description: "This provider only connects through a local command or an environment variable, which a hosted agent cannot use." });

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
		description: "The provider the agent signs in to, and the model it answers with.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${oauthCard(data)}${providersCard(data)}${modelCard(data)}</div>`;
}

export async function load({ target, url }: SectionScope): Promise<SectionData> {
	const inference = await target.inference().catch(() => ({ providers: [], models: [] }));
	const provider = url.searchParams.get("provider")?.trim() || undefined;

	return { models: inference.models, providerCatalogue: inference.providers, inferenceProvider: provider };
}

export const actions: ActionMap = {
	"inference/connect": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).connectProvider(field(fields, "integrationID"), field(fields, "key"));

		return { ok: "Provider connected." };
	},
	"inference/disconnect": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).disconnect(field(fields, "integrationID"));

		return { ok: "Provider removed." };
	},
	"inference/model": async ({ env, id, origin, fields, track }) => {
		const model = field(fields, "model");
		const slash = model.indexOf("/");

		await fromWorker(env, origin).server(id).setModel(model);
		track("eryn_model_selected", { provider: slash > 0 ? model.slice(0, slash) : undefined, model });

		return { ok: "Model saved." };
	},
	"inference/oauth/start": async ({ env, id, origin, fields, track }) => {
		const integrationID = field(fields, "integrationID");
		const attempt = await fromWorker(env, origin).server(id).oauthStart(integrationID, field(fields, "methodID") || undefined);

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
