/** The settings section: the server's name, identifiers, workspace, and OpenCode config. */

import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { alert, card } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { experiments as experimentsPanel } from "./experiments.ts";
import { base, masthead } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

/** The server id, read-only. */
const idField = (data: ServerPageData): Markup =>
	h`<div class="field"><div class="label">Server id</div><span class="code-block">${data.id}</span></div>`;

/** The name and id, with the name editable by admins. */
function generalCard(data: ServerPageData): Markup {
	if (!data.viewer.admin) {
		return card({
			title: "General",
			body: h`<div class="form-grid"><div class="field"><div class="label">Server name</div><div>${data.name}</div><p class="hint">Only an admin can rename this server.</p></div>${idField(data)}</div>`,
		});
	}

	const form = h`<form id="rename-form" method="post" action="${base(data)}/rename" class="form-grid"><div class="field"><label class="label" for="name">Server name</label><input class="input" id="name" name="name" value="${data.name}" required maxlength="80"></div>${idField(data)}</form>`;

	return card({
		title: "General",
		body: form,
		footer: h`<button class="btn btn-primary" type="submit" form="rename-form">Save name</button>`,
	});
}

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

	const editor = h`<form id="config-form" method="post" action="${base(data)}/configuration/save" class="form-grid"><div class="field"><label class="sr-only" for="config">OpenCode config</label><textarea class="textarea code config-editor" id="config" name="config" spellcheck="false" required>${data.configuration.raw}</textarea></div></form>`;

	return card({
		id: "config",
		title: "OpenCode config",
		description: "JSONC is accepted. The document is checked against OpenCode's schema, then the agent restarts.",
		action: h`<span class="code-chip">.eryn/opencode.jsonc</span>`,
		body: editor,
		footer: h`<form method="post" action="${base(data)}/configuration/reload"><button class="btn btn-outline" type="submit">${icon("refresh")} Reload agent</button></form><button class="btn btn-primary" type="submit" form="config-form">${icon("check")} Save config</button>`,
	});
}

/** The allowlisted experimental settings, shown only to an admin. */
function experimentalCard(data: ServerPageData): Markup {
	return data.experiments && data.viewer.admin
		? experimentsPanel({ ...data, experiments: data.experiments })
		: h``;
}

/** Destructive controls, kept apart from everything else. */
function dangerCard(data: ServerPageData): Markup {
	return h`<section class="panel card-danger"><div class="panel-head"><div><div class="panel-title">Danger zone</div><div class="panel-desc">The server's shared files and conversation workspaces live in durable storage. Resetting removes every file and restores the seeded defaults. Credentials and conversation history are kept.</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/reset"><button class="btn btn-danger" type="submit">${icon("refresh")} Reset files</button></form></div></section>`;
}

export function settings(data: ServerPageData): Markup {
	return h`<div class="page-enter stack">${masthead({
		title: "Settings",
		description: "The server's name and the OpenCode config behind this agent.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${generalCard(data)}${experimentalCard(data)}${configCard(data)}${data.viewer.admin ? dangerCard(data) : ""}</div>`;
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
