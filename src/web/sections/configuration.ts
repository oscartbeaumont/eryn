/** The config section: the raw OpenCode config document and the keys Eryn reads from it. */

import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { alert } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { serverHref } from "../pages.ts";
import { base, masthead } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

/** The keys in the document that Eryn also reads, and where to change them. */
function fieldsPanel(data: ServerPageData): Markup {
	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">What Eryn reads from this file</div><div class="panel-desc">OpenCode uses the whole document. A few keys also drive Eryn's own screens.</div></div></div><div class="rows"><div class="row"><span class="mark">${icon("shield")}</span><div class="row-main"><div class="row-title">Permissions</div><div class="row-sub">The <code>permissions</code> array is the server-wide baseline. Access roles and per-conversation rules are layered on top.</div></div><div class="row-actions"><a class="btn btn-ghost btn-sm" href="${serverHref(data.id, "access")}">Access</a></div></div><div class="row"><span class="mark">${icon("puzzle")}</span><div class="row-main"><div class="row-title">Plugins</div><div class="row-sub">Entries in <code>plugins</code> are installed and run in a sandbox.</div></div><div class="row-actions"><a class="btn btn-ghost btn-sm" href="${serverHref(data.id, "plugins")}">Plugins</a></div></div><div class="row"><span class="mark">${icon("plug")}</span><div class="row-main"><div class="row-title">MCP servers and providers</div><div class="row-sub">Both are configured in their own sections, not here.</div></div><div class="row-actions"><a class="btn btn-ghost btn-sm" href="${serverHref(data.id, "mcp")}">MCP servers</a><a class="btn btn-ghost btn-sm" href="${serverHref(data.id, "inference")}">Models</a></div></div></div></section>`;
}

/** The config page: the JSONC document, the keys Eryn honours, and a reload. */
export function configuration(data: ServerPageData): Markup {
	const header = masthead({
		eyebrow: "Server",
		title: "Config",
		description: "The OpenCode config behind this agent, written as JSONC and checked before it is saved.",
	});
	const notices = h`${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}`;

	if (!data.viewer.admin) {
		return h`<div class="page-enter stack">${header}${notices}${alert("info", "Only server admins can view or change the raw config. The keys that matter to Eryn each have their own section below.")}${fieldsPanel(data)}</div>`;
	}

	const editor = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">OpenCode config</div><div class="panel-desc">JSONC is accepted. The document is checked against OpenCode's schema, then the agent restarts.</div></div><span class="code-chip">.eryn/opencode.jsonc</span></div><div class="panel-body"><form method="post" action="${base(data)}/configuration/save" class="form-grid"><div class="field"><label class="sr-only" for="config">OpenCode config</label><textarea class="textarea code config-editor" id="config" name="config" spellcheck="false" required>${data.configuration.raw}</textarea><p class="hint">Saving rebuilds the host. A turn in flight is interrupted.</p></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("check")} Save config</button></div></form></div></section>`;
	const reload = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Reload</div><div class="panel-desc">Rebuild the host from the files currently on disk without changing the config.</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/configuration/reload"><button class="btn btn-outline" type="submit">${icon("refresh")} Reload agent</button></form></div></section>`;

	return h`<div class="page-enter stack">${header}${notices}${fieldsPanel(data)}${editor}${reload}</div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	return { configuration: await target.configuration() };
}

export const actions: ActionMap = {
	"configuration/save": async ({ env, id, origin, fields }) => {
		const raw = field(fields, "config");

		if (!raw.trim()) throw botError("The config cannot be empty.");
		await fromWorker(env, origin).server(id).saveConfiguration(raw);

		return { ok: "Configuration saved. The agent restarted." };
	},
	"configuration/reload": async ({ env, id, origin }) => {
		await fromWorker(env, origin).server(id).reloadConfiguration();

		return { ok: "Agent reloaded." };
	},
};
