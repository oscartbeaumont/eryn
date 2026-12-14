/** The settings section: the server's name, identifiers, timezone, workspace, and OpenCode config. */

import { control } from "../../control/index.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { alert, card, timezoneField } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { publicId } from "../slug.ts";
import { experiments as experimentsPanel } from "./experiments.ts";
import { base, masthead } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

/** The server identifier, read-only. */
const idField = (data: ServerPageData): Markup =>
	h`<div class="field"><div class="label">Server Identifier</div><span class="code-block">${publicId(data.id)}</span></div>`;

/** The identifier, name and timezone, editable by admins. */
function generalCard(data: ServerPageData): Markup {
	if (!data.viewer.admin) {
		return card({
			title: "General",
			body: h`<div class="form-grid">${idField(data)}<div class="field"><div class="label">Server name</div><div>${data.name}</div><p class="hint">Only an admin can rename this server.</p></div>${timezoneField({ value: data.timeZone, editable: false })}</div>`,
		});
	}

	const form = h`<form id="rename-form" method="post" action="${base(data)}/rename" class="form-grid">${idField(data)}<div class="field"><label class="label" for="name">Server name</label><input class="input" id="name" name="name" value="${data.name}" required maxlength="80"></div>${timezoneField({ value: data.timeZone })}</form>`;

	return card({
		title: "General",
		body: form,
		footer: h`<button class="btn btn-primary" type="submit" form="rename-form">${icon("check")} Save</button>`,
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

	const editor = h`<form id="config-form" method="post" action="${base(data)}/configuration/save" class="form-grid"><div class="field"><label class="sr-only" for="config-jsonc">OpenCode config</label><textarea class="textarea code config-editor" id="config-jsonc" name="config" spellcheck="false" required>${data.configuration.raw}</textarea></div></form>`;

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
	const reset = h`<div class="stack-sm"><div class="row-main"><div class="row-title">Reset files</div><div class="row-sub">Remove every file in the server's shared workspace and restore the seeded defaults. Credentials and conversation history are kept.</div></div><form method="post" action="${base(data)}/reset"><button class="btn btn-danger" type="submit">${icon("refresh")} Reset files</button></form></div>`;
	const remove = data.viewer.owner
		? h`<details class="disclosure"><summary>${icon("chevron-right")} Delete this server</summary><div class="disclosure-body"><p class="hint" id="deleteConfirm-hint">This removes the server, its workspace, conversations, and connections for everyone. Type <strong>${data.name}</strong> to confirm.</p><form method="post" action="${base(data)}/delete" class="form-grid"><div class="field field-narrow"><label class="label" for="deleteConfirm">Server name</label><input class="input" id="deleteConfirm" name="confirm" required autocomplete="off" spellcheck="false" aria-describedby="deleteConfirm-hint"></div><div class="form-actions"><button class="btn btn-danger" type="submit">${icon("trash")} Delete server</button></div></form></div></details>`
		: h`<p class="hint">Only the server's owner can delete it.</p>`;

	return h`<section class="panel card-danger"><div class="panel-head"><div><h2 class="panel-title">Danger zone</h2><div class="panel-desc">These actions affect the whole server.</div></div></div><div class="panel-body"><div class="stack">${reset}<div class="divider"></div>${remove}</div></div></section>`;
}

export function settings(data: ServerPageData): Markup {
	return h`<div class="page-enter stack">${masthead({
		title: "Settings",
		description: "The server's name, timezone, and the OpenCode config behind this agent.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${generalCard(data)}${configCard(data)}${data.viewer.admin ? dangerCard(data) : ""}${experimentalCard(data)}</div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	const [conversations, configuration] = await Promise.all([
		target.conversations(),
		target.configuration(),
	]);

	return { conversations, configuration };
}

export const actions: ActionMap = {
	rename: async ({ env, id, origin, fields, track }) => {
		const timeZone = "timeZone" in fields ? field(fields, "timeZone") : undefined;

		await fromWorker(env, origin).server(id).rename(field(fields, "name"), timeZone);
		track("eryn_server_updated", { name_changed: true, timezone_changed: timeZone !== undefined });

		return { ok: "Saved." };
	},
	reset: async ({ env, id, origin, track }) => {
		const filesRemoved = await fromWorker(env, origin).server(id).reset();

		track("eryn_files_reset", { files_removed: filesRemoved });

		return { ok: "Files reset." };
	},
	delete: async ({ env, id, origin, fields, user, access, track }) => {
		if (!access.owner) throw botError("Only the owner can delete this server.");
		await fromWorker(env, origin).server(id).destroy(field(fields, "confirm"));
		await control(env).deleteServer(user.id, id);
		track("eryn_server_deleted");

		return { redirect: "/console" };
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
