/** The inference section: the model, the providers, and pending sign-ins. */

import { field, fromWorker } from "../../platform/clients.ts";
import { alert, badge, codeChip, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option } from "../pages.ts";
import { base, masthead, panel } from "./shared.ts";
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

	return panel({
		title: opencode ? "Connect OpenCode Console" : "Finish provider sign-in",
		description: oauth.instructions,
		body: h`<div class="stack-sm"><div class="form-actions"><a class="btn btn-primary" href="${oauth.url}" target="_blank" rel="noreferrer">${icon("external")} ${opencode ? "Open OpenCode Console" : "Open sign-in page"}</a><a class="btn btn-outline" href="${checkUrl}">Check now</a></div>${oauth.mode === "auto" ? h`<p class="hint">This page checks automatically.</p>` : ""}<details class="disclosure"><summary>${icon("chevron-right")} Have a code?</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/oauth/complete" class="form-grid"><input type="hidden" name="integrationID" value="${oauth.integrationID}"><input type="hidden" name="attemptID" value="${oauth.attemptID}"><div class="field"><label class="label" for="oauthCode">Code</label><input class="input" id="oauthCode" name="code" autocomplete="one-time-code"></div><button class="btn btn-outline btn-sm" type="submit">Finish sign-in</button></form></div></details><form method="post" action="${base(data)}/inference/oauth/cancel"><input type="hidden" name="integrationID" value="${oauth.integrationID}"><input type="hidden" name="attemptID" value="${oauth.attemptID}"><button class="btn-link danger" type="submit">Cancel sign-in</button></form></div>`,
	});
}

export function inference(data: ServerPageData): Markup {
	const opencode = data.providers.find((provider) => provider.integrationID === "opencode");
	const others = data.providers.filter((provider) => provider.integrationID !== "opencode");

	const consolePanel = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-model">${icon("sparkles")}</span><div><div class="provider-name">OpenCode Console</div><div class="provider-meta">${opencode ? "Connected · inference and remote MCP servers" : "One sign-in for providers and remote MCP"}</div></div></div>${opencode ? badge("Connected", "success", true) : badge("Not connected")}</div><div class="panel-body stack-sm">${opencode ? h`<form method="post" action="${base(data)}/inference/disconnect"><input type="hidden" name="integrationID" value="opencode"><button class="btn btn-outline btn-sm" type="submit">Disconnect</button></form>` : h`<form method="post" action="${base(data)}/inference/oauth/start"><input type="hidden" name="integrationID" value="opencode"><input type="hidden" name="methodID" value="device"><button class="btn btn-primary" type="submit">Connect with OpenCode Console</button></form><p class="hint">Signs in with Console, then loads its inference providers and remote MCP servers.</p>`}</div></section>`;

	const providersPanel = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Providers</div><div class="panel-desc">Everything the agent may use for inference.</div></div><span class="badge">${data.providers.length}</span></div>${others.length ? h`<div class="rows">${others.map((provider) =>
		h`<div class="row"><span class="mark">${icon("key")}</span><div class="row-main"><div class="row-title"><span class="mono">${provider.integrationID}</span><span class="badge">${provider.method}</span></div><div class="row-sub">Credential sealed with the deployment key.</div></div><div class="row-actions"><form method="post" action="${base(data)}/inference/disconnect"><input type="hidden" name="integrationID" value="${provider.integrationID}"><button class="btn-link danger" type="submit">Remove</button></form></div></div>`,
	)}</div>` : h`<div class="panel-body">${emptyState({ icon: "key", title: "No other providers", description: "Connect Console above, or add a provider key below.", action: h`<a class="btn btn-outline btn-sm" href="#another-provider">Add a provider</a>` })}</div>`}</section>`;

	const modelPanel = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Model</div><div class="panel-desc">Chosen per server and passed to the embedded host.</div></div>${data.model ? codeChip(data.model) : badge("Not chosen", "warning")}</div><div class="panel-body"><form method="post" action="${base(data)}/inference/model" class="form-grid"><div class="field"><label class="label" for="model">Model</label>${data.models.length ? h`<select class="select" id="model" name="model">${data.models.map((model) => option(model.id, model.name + " (" + model.id + ")", data.model === model.id))}</select>` : h`<input class="input" id="model" name="model" value="${data.model}" required placeholder="provider/model">`}<p class="hint">The catalogue is populated once a provider is connected.</p></div><button class="btn btn-primary" type="submit">Save model</button></form></div></section>`;

	const another = h`<section class="panel" id="another-provider"><div class="panel-head"><div><div class="panel-title">Connect another provider</div><div class="panel-desc">OAuth or a key, for providers Console does not manage.</div></div></div><div class="panel-body"><details class="disclosure"><summary>${icon("chevron-right")} Connect with OAuth</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/oauth/start" class="form-grid"><div class="form-grid two"><div class="field"><label class="label" for="oauthIntegration">Integration id</label><input class="input" id="oauthIntegration" name="integrationID" placeholder="opencode" required></div><div class="field"><label class="label" for="oauthMethod">Method id</label><input class="input" id="oauthMethod" name="methodID" placeholder="oauth"></div></div><button class="btn btn-outline btn-sm" type="submit">Connect with OAuth</button></form></div></details><details class="disclosure"><summary>${icon("chevron-right")} Connect with an API key</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/connect" class="form-grid"><div class="field"><label class="label" for="integrationID">Integration id</label><input class="input" id="integrationID" name="integrationID" placeholder="opencode" required></div><div class="field"><label class="label" for="key">API key</label><input class="input" id="key" name="key" type="password" required autocomplete="off"></div><button class="btn btn-outline btn-sm" type="submit">Connect with a key</button></form></div></details></div></section>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Inference",
		description: "The model that answers, and the credentials the host may use to reach it.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${oauthCard(data)}<div class="grid-2">${consolePanel}${modelPanel}</div>${providersPanel}${another}</div>`;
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

		return { ok: "Saved." };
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
		if (status.status === "failed") throw new Error(status.message ?? "The provider sign-in failed.");

		return { ok: "Still waiting for the provider.", query: { oauth: attemptID } };
	},
	"inference/oauth/cancel": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).oauthCancel(field(fields, "integrationID"), field(fields, "attemptID"));

		return { ok: "Provider sign-in cancelled." };
	},
};
