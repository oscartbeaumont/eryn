/** The settings section: the server's name, identifiers, and workspace files. */

import { field, fromWorker } from "../../platform/clients.ts";
import { alert, badge } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { experiments as experimentsPanel } from "./experiments.ts";
import { base, masthead, panel } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

export function settings(data: ServerPageData): Markup {
	const general = panel({
		title: "General",
		description: "The name shown throughout the console.",
		body: h`<form method="post" action="${base(data)}/rename" class="form-grid"><div class="field"><label class="label" for="name">Server name</label><input class="input" id="name" name="name" value="${data.name}" required maxlength="80"></div><div class="form-actions"><button class="btn btn-primary" type="submit">Save name</button></div></form>`,
	});

	const experimental = data.experiments && data.viewer.admin ? experimentsPanel({ ...data, experiments: data.experiments }) : "";

	const details = panel({
		title: "Server details",
		description: "Stable identifiers for this server.",
		flush: true,
		body: h`<div class="rows"><div class="row"><span class="mark">${icon("servers")}</span><div class="row-main"><div class="row-title">Server id</div><div class="row-sub"><span class="mono">${data.id}</span></div></div></div><div class="row"><span class="mark">${icon("sparkles")}</span><div class="row-main"><div class="row-title">Agent</div><div class="row-sub">${data.ready ? "Running" : "Idle"} · ${data.model || "No model chosen"}</div></div>${data.ready ? badge("Running", "success", true) : badge("Idle")}</div><div class="row"><span class="mark">${icon("message")}</span><div class="row-main"><div class="row-title">Workspace</div><div class="row-sub">${data.conversations.length} conversation project${data.conversations.length === 1 ? "" : "s"} plus the shared server files.</div></div></div></div>`,
	});

	const files = panel({
		title: "Files",
		description: "The server and channel workspaces live in durable storage. Resetting removes every file and restores the seeded defaults. Credentials and conversation history are kept.",
		body: h`<form method="post" action="${base(data)}/reset"><button class="btn btn-danger" type="submit">${icon("refresh")} Reset files</button></form>`,
	});

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Settings",
		description: "Names, identifiers, and the workspace behind this agent.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${general}${experimental}${details}${files}</div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	return { conversations: await target.conversations() };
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
};
