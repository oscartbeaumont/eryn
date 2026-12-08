/** The automations section: scheduled work and its pause and delete controls. */

import { field, fromWorker } from "../../platform/clients.ts";
import { alert, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { base, masthead, statusBadge } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

export function automations(data: ServerPageData): Markup {
	const rows = data.automations.length
		? data.automations.map(
				(automation) =>
					h`<div class="row"><span class="mark">${icon("clock")}</span><div class="row-main"><div class="row-title"><span class="truncate">${automation.name}</span>${statusBadge(automation.status)}</div><div class="row-sub">${automation.channelName ?? automation.channelId} · ${automation.runCount} run${automation.runCount === 1 ? "" : "s"}</div></div><div class="row-actions"><form method="post" action="${base(data)}/automations/toggle"><input type="hidden" name="automationID" value="${automation.id}"><input type="hidden" name="action" value="${automation.status === "paused" ? "resume" : "pause"}"><button class="btn btn-ghost btn-sm" type="submit">${automation.status === "paused" ? "Resume" : "Pause"}</button></form><form method="post" action="${base(data)}/automations/remove"><input type="hidden" name="automationID" value="${automation.id}"><button class="btn-link danger" type="submit">Delete</button></form></div></div>`,
			)
		: h`<div class="panel-body">${emptyState({
				icon: "clock",
				title: "No automations",
				description: "Ask Eryn in a conversation to do something later or on a recurring basis. It will show up here with pause and delete controls.",
			})}</div>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Automations",
		description: "Scheduled work the agent runs in a conversation, and the runs it has made.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}<section class="panel"><div class="panel-head"><div><div class="panel-title">All automations</div><div class="panel-desc">Creation stays with the agent; this page is for oversight.</div></div><span class="badge">${data.automations.length}</span></div><div class="rows">${rows}</div></section></div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	return { automations: await target.automations().catch(() => []) };
}

export const actions: ActionMap = {
	"automations/toggle": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).automationAction(field(fields, "automationID"), field(fields, "action") === "resume" ? "resume" : "pause");

		return { ok: "Automation updated." };
	},
	"automations/remove": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).automationAction(field(fields, "automationID"), "delete");

		return { ok: "Automation removed." };
	},
};
