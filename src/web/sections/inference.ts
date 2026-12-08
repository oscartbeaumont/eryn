/** The models section: the model that answers, and the providers the host may use. */

import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { alert, badge, codeChip, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option } from "../pages.ts";
import { base, masthead } from "./shared.ts";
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

	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">${opencode ? "Connect OpenCode Console" : "Finish provider sign-in"}</div><div class="panel-desc">${oauth.instructions}</div></div>${badge("Waiting", "warning", true)}</div><div class="panel-body"><div class="stack-sm"><div class="form-actions"><a class="btn btn-primary" href="${oauth.url}" target="_blank" rel="noreferrer">${icon("external")} ${opencode ? "Open OpenCode Console" : "Open sign-in page"}</a><a class="btn btn-outline" href="${checkUrl}">Check now</a></div>${oauth.mode === "auto" ? h`<p class="hint">This page checks automatically.</p>` : ""}<details class="disclosure"><summary>${icon("chevron-right")} Have a code?</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/oauth/complete" class="form-grid"><input type="hidden" name="integrationID" value="${oauth.integrationID}"><input type="hidden" name="attemptID" value="${oauth.attemptID}"><div class="field"><label class="label" for="oauthCode">Code</label><input class="input" id="oauthCode" name="code" autocomplete="one-time-code"></div><button class="btn btn-outline btn-sm" type="submit">Finish sign-in</button></form></div></details><form method="post" action="${base(data)}/inference/oauth/cancel"><input type="hidden" name="integrationID" value="${oauth.integrationID}"><input type="hidden" name="attemptID" value="${oauth.attemptID}"><button class="btn-link danger" type="submit">Cancel sign-in</button></form></div></div></section>`;
}

function consolePanel(data: ServerPageData): Markup {
	const opencode = data.providers.find((provider) => provider.integrationID === "opencode");
	const action = opencode
		? data.viewer.admin
			? h`<form method="post" action="${base(data)}/inference/disconnect"><input type="hidden" name="integrationID" value="opencode"><button class="btn btn-outline btn-sm" type="submit">Disconnect</button></form>`
			: h`<p class="hint">An admin can disconnect it.</p>`
		: data.viewer.admin
			? h`<form method="post" action="${base(data)}/inference/oauth/start"><input type="hidden" name="integrationID" value="opencode"><input type="hidden" name="methodID" value="device"><button class="btn btn-primary" type="submit">Connect with OpenCode Console</button></form><p class="hint">You sign in on OpenCode Console, then come back here.</p>`
			: h`<p class="hint">An admin can connect OpenCode Console for this server.</p>`;

	return h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-model">${icon("sparkles")}</span><div><div class="provider-name">OpenCode Console</div><div class="provider-meta">${opencode ? "Connected · models and remote MCP servers" : "One sign-in for models and remote MCP servers"}</div></div></div>${opencode ? badge("Connected", "success", true) : badge("Not connected")}</div><div class="panel-body stack-sm"><p class="hint">OpenCode Console is one account for inference providers and remote MCP servers, so the agent does not need a key per provider.</p>${action}</div></section>`;
}

function modelPanel(data: ServerPageData): Markup {
	const head = data.model ? codeChip(data.model) : badge("Not chosen", "warning");
	const body = data.viewer.admin
		? h`<form method="post" action="${base(data)}/inference/model" class="form-grid"><div class="field"><label class="label" for="model">Model</label>${data.models.length ? h`<select class="select" id="model" name="model">${data.models.map((model) => option(model.id, model.name + " (" + model.id + ")", data.model === model.id))}</select>` : h`<input class="input" id="model" name="model" value="${data.model}" required placeholder="provider/model">`}<p class="hint">${data.models.length ? "The list comes from the providers connected below." : "The list fills in once a provider is connected."}</p></div><button class="btn btn-primary" type="submit">Save model</button></form>`
		: h`<p class="hint">An admin chooses the model for this server. It is passed to the embedded host.</p>`;

	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Model</div><div class="panel-desc">What answers in this server's conversations.</div></div>${head}</div><div class="panel-body">${body}</div></section>`;
}

function providerRows(
	data: ServerPageData,
	others: ReadonlyArray<{ readonly integrationID: string; readonly method: string }>,
	consoleConnected: boolean,
): Markup {
	if (others.length === 0) {
		return h`<div class="panel-body">${emptyState({
			icon: "key",
			title: "No other providers",
			description: data.viewer.admin
				? consoleConnected
					? "Console supplies the models. Add a key below for a provider Console does not manage."
					: "Connect OpenCode Console above, or add a provider key below."
				: "Console is the only way providers are added here.",
			action: data.viewer.admin ? h`<a class="btn btn-outline btn-sm" href="#another-provider">Add a provider</a>` : undefined,
		})}</div>`;
	}

	return h`<div class="rows">${others.map(
		(provider) =>
			h`<div class="row"><span class="mark">${icon("key")}</span><div class="row-main"><div class="row-title"><span class="mono">${provider.integrationID}</span><span class="badge">${provider.method}</span></div><div class="row-sub">Credential sealed with the deployment key.</div></div>${data.viewer.admin ? h`<div class="row-actions"><form method="post" action="${base(data)}/inference/disconnect"><input type="hidden" name="integrationID" value="${provider.integrationID}"><button class="btn-link danger" type="submit">Remove</button></form></div>` : ""}</div>`,
	)}</div>`;
}

export function inference(data: ServerPageData): Markup {
	const others = data.providers.filter((provider) => provider.integrationID !== "opencode");
	const consoleConnected = data.providers.some((provider) => provider.integrationID === "opencode");

	const providers = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Providers</div><div class="panel-desc">Keys the agent may use for inference, beyond the Console account.</div></div><span class="badge">${others.length}</span></div>${providerRows(data, others, consoleConnected)}</section>`;

	const another = data.viewer.admin
		? h`<section class="panel" id="another-provider"><div class="panel-head"><div><div class="panel-title">Connect another provider</div><div class="panel-desc">OAuth or a key, for providers Console does not manage.</div></div></div><div class="panel-body"><details class="disclosure"><summary>${icon("chevron-right")} Connect with OAuth</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/oauth/start" class="form-grid"><div class="form-grid two"><div class="field"><label class="label" for="oauthIntegration">Provider id</label><input class="input" id="oauthIntegration" name="integrationID" placeholder="opencode" required></div><div class="field"><label class="label" for="oauthMethod">Method</label><input class="input" id="oauthMethod" name="methodID" placeholder="oauth"><p class="hint">Optional. The sign-in method the provider publishes.</p></div></div><button class="btn btn-outline btn-sm" type="submit">Connect with OAuth</button></form></div></details><details class="disclosure"><summary>${icon("chevron-right")} Connect with an API key</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/connect" class="form-grid"><div class="field"><label class="label" for="integrationID">Provider id</label><input class="input" id="integrationID" name="integrationID" placeholder="opencode" required></div><div class="field"><label class="label" for="key">API key</label><input class="input" id="key" name="key" type="password" required autocomplete="off"></div><button class="btn btn-outline btn-sm" type="submit">Connect with a key</button></form></div></details></div></section>`
		: "";

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Models",
		description: "The model that answers, and the sign-ins the agent uses to reach it.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${oauthCard(data)}<div class="grid-2">${consolePanel(data)}${modelPanel(data)}</div>${providers}${another}</div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	return { models: await target.models().catch(() => []) };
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
	"inference/model": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).setModel(field(fields, "model"));

		return { ok: "Model saved." };
	},
	"inference/oauth/start": async ({ env, id, origin, fields }) => {
		const attempt = await fromWorker(env, origin).server(id).oauthStart(field(fields, "integrationID"), field(fields, "methodID") || undefined);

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
	"inference/oauth/cancel": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).oauthCancel(field(fields, "integrationID"), field(fields, "attemptID"));

		return { ok: "Provider sign-in cancelled." };
	},
};
