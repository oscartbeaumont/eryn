/** The settings section: the server's name, identifiers, workspace, and OpenCode config. */

import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { alert, badge, card } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { serverHref } from "../pages.ts";
import { base, masthead } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

/** The server's name, editable by admins and read-only for everyone else. */
function generalCard(data: ServerPageData): Markup {
	if (!data.viewer.admin) {
		return card({
			title: "General",
			description: "The name shown throughout the console.",
			flush: true,
			body: h`<div class="rows"><div class="row"><span class="mark">${icon("servers")}</span><div class="row-main"><div class="row-title"><span class="truncate">${data.name}</span></div><div class="row-sub">Only an admin can rename this server.</div></div></div></div>`,
		});
	}

	const form = h`<form id="rename-form" method="post" action="${base(data)}/rename" class="form-grid"><div class="field"><label class="label" for="name">Server name</label><input class="input" id="name" name="name" value="${data.name}" required maxlength="80"></div></form>`;

	return card({
		title: "General",
		description: "The name shown throughout the console.",
		body: form,
		footer: h`<button class="btn btn-primary" type="submit" form="rename-form">Save name</button>`,
	});
}

/** The stable identifiers behind the page. */
function detailsCard(data: ServerPageData): Markup {
	return card({
		title: "Server details",
		description: "Stable identifiers for this server.",
		flush: true,
		body: h`<div class="rows"><div class="row"><span class="mark">${icon("servers")}</span><div class="row-main"><div class="row-title">Server id</div><div class="row-sub"><span class="mono">${data.id}</span></div></div></div><div class="row"><span class="mark">${icon("sparkles")}</span><div class="row-main"><div class="row-title">Agent</div><div class="row-sub">${data.ready ? "Running" : "Idle"} · ${data.model || "No model chosen"}</div></div>${data.ready ? badge("Running", "success", true) : badge("Idle")}</div><div class="row"><span class="mark">${icon("message")}</span><div class="row-main"><div class="row-title">Workspace</div><div class="row-sub">${data.conversations.length} conversation project${data.conversations.length === 1 ? "" : "s"} plus the shared server files.</div></div></div></div>`,
	});
}

/** The keys in the config that also drive Eryn's own pages. */
const keysHint = (data: ServerPageData): Markup =>
	h`<p class="hint">Eryn also reads <code>permissions</code> (on <a href="${serverHref(data.id, "people")}">People</a>) and <code>plugins</code> (on <a href="${serverHref(data.id, "tools")}#plugins">Tools</a>). MCP servers are on <a href="${serverHref(data.id, "tools")}">Tools</a> too, and the model is on <a href="${serverHref(data.id, "model")}">Model</a>.</p>`;

/** The JSONC document, the keys Eryn honours, and a reload. */
function configCard(data: ServerPageData): Markup {
	if (!data.viewer.admin) {
		return card({
			id: "config",
			title: "OpenCode config",
			description: "The whole OpenCode document, written as JSONC and checked before it is saved.",
			body: alert("info", "Only admins can view or change the raw config. The keys that matter to Eryn each have their own page."),
		});
	}

	const editor = h`<form id="config-form" method="post" action="${base(data)}/configuration/save" class="form-grid"><div class="field"><label class="sr-only" for="config">OpenCode config</label><textarea class="textarea code config-editor" id="config" name="config" spellcheck="false" required>${data.configuration.raw}</textarea><p class="hint">Saving rebuilds the host. A turn in flight is interrupted.</p></div>${keysHint(data)}</form>`;

	return card({
		id: "config",
		title: "OpenCode config",
		description: "JSONC is accepted. The document is checked against OpenCode's schema, then the agent restarts.",
		action: h`<span class="code-chip">.eryn/opencode.jsonc</span>`,
		body: editor,
		footer: h`<form method="post" action="${base(data)}/configuration/reload"><button class="btn btn-outline" type="submit">${icon("refresh")} Reload agent</button></form><button class="btn btn-primary" type="submit" form="config-form">${icon("check")} Save config</button>`,
	});
}

/** Destructive controls, kept apart from everything else. */
function dangerCard(data: ServerPageData): Markup {
	return h`<section class="panel card-danger"><div class="panel-head"><div><div class="panel-title">Danger zone</div><div class="panel-desc">The server's shared files and conversation workspaces live in durable storage. Resetting removes every file and restores the seeded defaults. Credentials and conversation history are kept.</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/reset"><button class="btn btn-danger" type="submit">${icon("refresh")} Reset files</button></form></div></section>`;
}

export function settings(data: ServerPageData): Markup {
	return h`<div class="page-enter stack">${masthead({
		title: "Settings",
		description: "Name, identifiers, and the OpenCode config behind this agent.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${generalCard(data)}${detailsCard(data)}${configCard(data)}${data.viewer.admin ? dangerCard(data) : ""}</div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	const [conversations, configuration] = await Promise.all([
		target.conversations(),
		target.configuration(),
	]);

	return { conversations, configuration };
}

export const actions: ActionMap = {
	rename: async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).rename(field(fields, "name"));

		return { ok: "Saved." };
	},
	reset: async ({ env, id, origin }) => {
		await fromWorker(env, origin).server(id).reset();

		return { ok: "Files reset." };
	},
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
