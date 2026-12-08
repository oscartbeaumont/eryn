/** The plugins section: the config's `plugins` entries, how they resolved, and whether they loaded. */

import type { PluginStatus } from "../../plugins/remote/index.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { alert, badge, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { serverHref } from "../pages.ts";
import { base, masthead } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

/** The colour and wording for one plugin's install and runtime state. */
function pluginBadge(state: PluginStatus["state"]): Markup {
	switch (state) {
		case "loaded":
			return badge("Loaded", "success", true);
		case "failed":
			return badge("Failed", "destructive", true);
		case "installed":
			return badge("Installed", "info", true);
		default:
			return badge("Not installed", "warning", true);
	}
}

/** The day a bundle was fetched, or undefined when it never was. */
function fetchedLabel(fetchedAt: number | undefined): string | undefined {
	if (fetchedAt === undefined) return undefined;
	const date = new Date(fetchedAt);

	return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10);
}

/** One configured plugin, with its resolved version, lock and this run's state. */
function pluginRow(data: ServerPageData, plugin: PluginStatus, admin: boolean): Markup {
	const fetched = fetchedLabel(plugin.fetchedAt);
	const options = plugin.hasOptions ? badge("Options") : "";
	const remove = admin
		? h`<form method="post" action="${base(data)}/plugins/remove"><input type="hidden" name="spec" value="${plugin.spec}"><button class="btn-link danger" type="submit">Remove</button></form>`
		: "";

	return h`<div class="row"><span class="mark">${icon(plugin.spec.startsWith("https://") ? "link" : "puzzle")}</span><div class="row-main"><div class="row-title"><span class="truncate" title="${plugin.spec}">${plugin.spec}</span>${pluginBadge(plugin.state)}${options}</div><div class="row-sub">${plugin.resolved ? h`Resolved <span class="mono">${plugin.resolved}</span>` : "Not resolved yet"}${plugin.integrity ? h` · integrity <span class="mono" title="${plugin.integrity}">${plugin.integrity.slice(0, 8)}</span>` : ""}${fetched ? " · fetched " + fetched : ""}</div>${plugin.error ? alert("destructive", plugin.error) : ""}</div><div class="row-actions">${remove}</div></div>`;
}

/** The plugins page: what the config asks for, what was installed, and what loaded. */
export function plugins(data: ServerPageData): Markup {
	const admin = data.viewer.admin;
	const count = data.plugins.length;
	const rows = count
		? h`<div class="rows">${data.plugins.map((plugin) => pluginRow(data, plugin, admin))}</div>`
		: h`<div class="panel-body">${emptyState({
				icon: "puzzle",
				title: "No plugins yet",
				description: admin
					? "Add an npm package name or an HTTPS URL. Eryn installs it and the agent loads it on the next restart."
					: "An admin can add an npm package name or an HTTPS URL. Installed plugins load when the agent restarts.",
			})}</div>`;

	const update = admin
		? h`<form method="post" action="${base(data)}/plugins/update"><button class="btn btn-outline" type="submit">${icon("refresh")} Update plugins</button></form>`
		: undefined;

	const add = admin
		? h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Add plugin</div><div class="panel-desc">An npm package name, <code>name@version</code>, or an <code>https://</code> URL.</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/plugins/add" class="form-grid"><div class="field"><label class="label" for="pluginSpec">Plugin source</label><input class="input" id="pluginSpec" name="spec" placeholder="@acme/opencode-plugin or https://example.com/plugin.js" required autocomplete="off" spellcheck="false"><p class="hint">Eryn fetches it, pins the version it resolved, and appends it to the config's plugins array.</p></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Add plugin</button></div></form></div></section>`
		: "";

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Plugins",
		description: "Packages and URLs from the OpenCode config that add behaviour to this agent.",
		actions: update,
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${admin ? "" : alert("info", "Only server admins can add, update, or remove plugins. This is the set this server runs.")}<section class="panel"><div class="panel-head"><div><div class="panel-title">How plugins work</div></div></div><div class="panel-body"><p class="hint">Plugins come from the OpenCode config's <code>plugins</code> array, in the same format OpenCode uses. Eryn fetches each npm package through esm.sh (or fetches the URL directly), pins the version it resolved, and runs it in its own sandboxed isolate. Options live in the config as an object entry, <code>{ "package": "...", "options": { ... } }</code>, which you can edit on the <a href="${serverHref(data.id, "configuration")}">Config</a> page.</p></div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Configured plugins</div><div class="panel-desc">Every entry in the config's <code>plugins</code> array and what this host did with it. Update re-resolves each npm range to its newest matching version.</div></div><span class="badge">${count}</span></div>${rows}</section>${add}</div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	return { plugins: await target.plugins() };
}

export const actions: ActionMap = {
	"plugins/add": async ({ env, id, origin, fields }) => {
		const spec = field(fields, "spec").trim();

		if (!spec) throw botError("Enter an npm package name, name@version, or an https:// URL.");
		await fromWorker(env, origin).server(id).addConfigurationPlugin(spec);

		return { ok: "Plugin added. The agent restarted." };
	},
	"plugins/remove": async ({ env, id, origin, fields }) => {
		const spec = field(fields, "spec").trim();

		if (!spec) throw botError("Choose a plugin to remove.");
		await fromWorker(env, origin).server(id).removeConfigurationPlugin(spec);

		return { ok: "Plugin removed. The agent restarted." };
	},
	"plugins/update": async ({ env, id, origin }) => {
		await fromWorker(env, origin).server(id).updatePlugins();

		return { ok: "Plugins updated. The agent restarted." };
	},
};
