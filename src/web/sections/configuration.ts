/** The configuration section: the OpenCode config and its plugin entries. */

import { field, fromWorker } from "../../platform/clients.ts";
import { alert, badge, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { base, masthead } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

export function configuration(data: ServerPageData): Markup {
	const plugins = data.configuration.plugins;
	const rows = plugins.length
		? h`<div class="rows">${plugins.map(
				(plugin) =>
					h`<div class="row"><span class="mark">${icon(plugin.spec.startsWith("https://") ? "link" : "puzzle")}</span><div class="row-main"><div class="row-title"><span class="truncate">${plugin.spec}</span>${plugin.hasOptions ? badge("Options") : ""}</div><div class="row-sub">${plugin.spec.startsWith("https://") ? "Loaded from a URL" : "Installed from npm"}</div></div><div class="row-actions"><form method="post" action="${base(data)}/configuration/plugin/remove"><input type="hidden" name="key" value="${plugin.key}"><button class="btn-link danger" type="submit">Remove</button></form></div></div>`,
			)}</div>`
		: h`<div class="panel-body">${emptyState({
				icon: "puzzle",
				title: "No plugins",
				description: "Add an npm package or an HTTPS URL. The source is listed in the config and loaded when the agent restarts.",
			})}</div>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Configuration",
		description: "The OpenCode config behind this agent, validated before it is saved.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${alert(
		"info",
		"Eryn manages inference credentials, MCP links, permissions, and workspace files from their own sections. Everything else belongs in this document.",
	)}<section class="panel"><div class="panel-head"><div><div class="panel-title">OpenCode config</div><div class="panel-desc">JSONC is accepted. The document is checked against OpenCode's schema, then the agent restarts.</div></div><span class="code-chip">.eryn/opencode.jsonc</span></div><div class="panel-body"><form method="post" action="${base(data)}/configuration/save" class="form-grid"><div class="field"><label class="sr-only" for="config">OpenCode config</label><textarea class="textarea code config-editor" id="config" name="config" spellcheck="false" required>${data.configuration.raw}</textarea><p class="hint">Saving rebuilds the host. A turn in flight is interrupted.</p></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("check")} Save config</button></div></form></div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Plugins</div><div class="panel-desc">Entries in the config's <code>plugins</code> array. Use an npm package name or an HTTPS URL.</div></div><span class="badge">${plugins.length}</span></div>${rows}<div class="panel-body"><form method="post" action="${base(data)}/configuration/plugin/add" class="form-grid"><div class="field"><label class="label" for="pluginSpec">Plugin source</label><input class="input" id="pluginSpec" name="spec" placeholder="@acme/opencode-plugin or https://example.com/plugin.js" required autocomplete="off" spellcheck="false"><p class="hint">The source is added to the config and the agent restarts.</p></div><div class="form-actions"><button class="btn btn-outline" type="submit">${icon("plus")} Add plugin</button></div></form></div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Reload</div><div class="panel-desc">Rebuild the host from the files currently on disk without changing the config.</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/configuration/reload"><button class="btn btn-outline" type="submit">${icon("refresh")} Reload agent</button></form></div></section></div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	return { configuration: await target.configuration() };
}

export const actions: ActionMap = {
	"configuration/save": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).saveConfiguration(field(fields, "config"));

		return { ok: "Configuration saved. The agent restarted." };
	},
	"configuration/reload": async ({ env, id, origin }) => {
		await fromWorker(env, origin).server(id).reloadConfiguration();

		return { ok: "Agent reloaded." };
	},
	"configuration/plugin/add": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).addConfigurationPlugin(field(fields, "spec"));

		return { ok: "Plugin added. The agent restarted." };
	},
	"configuration/plugin/remove": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).removeConfigurationPlugin(field(fields, "key"));

		return { ok: "Plugin removed. The agent restarted." };
	},
};
