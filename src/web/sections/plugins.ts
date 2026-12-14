/** The plugins card: the config's `plugins` entries, how they resolved, and whether they loaded. */

import type { PluginStatus } from "../../plugins/remote/index.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { alert, badge, card, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { serverHref } from "../pages.ts";
import { base } from "./shared.ts";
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
		? h`<form method="post" action="${base(data)}/plugins/remove"><input type="hidden" name="spec" value="${plugin.spec}"><button class="btn-link danger" type="submit" aria-label="Remove ${plugin.spec}">Remove</button></form>`
		: "";

	return h`<div class="row"><span class="mark">${icon(plugin.spec.startsWith("https://") ? "link" : "puzzle")}</span><div class="row-main"><div class="row-title"><span class="truncate" title="${plugin.spec}">${plugin.spec}</span>${pluginBadge(plugin.state)}${options}</div><div class="row-sub">${plugin.resolved ? h`Resolved <span class="mono">${plugin.resolved}</span>` : "Not resolved yet"}${plugin.integrity ? h` · integrity <span class="mono" title="${plugin.integrity}">${plugin.integrity.slice(0, 8)}</span>` : ""}${fetched ? " · fetched " + fetched : ""}</div>${plugin.error ? alert("destructive", plugin.error) : ""}</div><div class="row-actions">${remove}</div></div>`;
}

/** The plugins card: what the config asks for, what was installed, and what loaded. */
export function pluginsCard(data: ServerPageData): Markup {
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
		? h`<form method="post" action="${base(data)}/plugins/update"><button class="btn btn-outline" type="submit">${icon("refresh")} Update</button></form>`
		: undefined;

	const readonlyHint = admin
		? ""
		: h`<div class="panel-body"><p class="hint">Only an admin can add, update, or remove plugins. This is the set this server runs.</p></div>`;

	const add = admin
		? h`<div class="panel-body"><form method="post" action="${base(data)}/plugins/add" class="form-grid"><div class="field"><label class="label" for="pluginSpec">Add a plugin</label><input class="input" id="pluginSpec" name="spec" placeholder="@acme/opencode-plugin or https://example.com/plugin.js" required autocomplete="off" spellcheck="false" aria-describedby="pluginSpec-hint"><p class="hint" id="pluginSpec-hint">An npm package name, <code>name@version</code>, or an <code>https://</code> URL. Eryn fetches it, pins the version it resolved, and appends it to the config's plugins array.</p></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Add plugin</button></div></form></div>`
		: "";

	const foot = h`<div class="panel-foot"><span class="hint">Plugins live in the OpenCode config's <code>plugins</code> array, in the same format OpenCode uses. Eryn fetches each npm package through esm.sh (or the URL directly), pins the resolved version, and runs it in a sandboxed isolate. Options are an object entry, <code>{ "package": "...", "options": { ... } }</code>, which you can edit in the <a class="btn-link" href="${serverHref(data.id, "settings")}#config">OpenCode config</a>.</span></div>`;

	return card({
		id: "plugins",
		title: "Plugins",
		description: "Packages and URLs from the OpenCode config that add behaviour to this agent. Update re-resolves each npm range to its newest matching version.",
		action: update,
		flush: true,
		body: h`${readonlyHint}${rows}${add}${foot}`,
	});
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
