/** The automations card: scheduled work, and its pause, resume and delete controls. */

import { field, fromWorker } from "../../platform/clients.ts";
import { badge, card, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { base, statusBadge } from "./shared.ts";
import type { ActionMap, ServerPageData } from "./shared.ts";

/** The automations card, embedded where the agent's scheduled work is overseen. */
export function automationsCard(data: ServerPageData): Markup {
	const active = data.automations.filter((automation) => automation.status !== "paused").length;
	const rows = data.automations.length
		? h`<div class="rows">${data.automations.map(
				(automation) =>
					h`<div class="row"><span class="mark">${icon("clock")}</span><div class="row-main"><div class="row-title"><span class="truncate">${automation.name}</span>${statusBadge(automation.status)}</div><div class="row-sub">${automation.channelName ?? automation.channelId} · ${automation.runCount} run${automation.runCount === 1 ? "" : "s"}</div></div><div class="row-actions"><form method="post" action="${base(data)}/automations/toggle"><input type="hidden" name="automationID" value="${automation.id}"><input type="hidden" name="action" value="${automation.status === "paused" ? "resume" : "pause"}"><button class="btn btn-ghost btn-sm" type="submit" aria-label="${automation.status === "paused" ? "Resume" : "Pause"} ${automation.name}">${automation.status === "paused" ? "Resume" : "Pause"}</button></form><form method="post" action="${base(data)}/automations/remove"><input type="hidden" name="automationID" value="${automation.id}"><button class="btn-link danger" type="submit" aria-label="Delete ${automation.name}">Delete</button></form></div></div>`,
			)}</div>`
		: h`<div class="panel-body">${emptyState({
				icon: "clock",
				title: "No automations",
				description: "Ask Eryn in a conversation to do something later or on a recurring basis. It will show up here with pause and delete controls.",
			})}</div>`;

	return card({
		id: "automations",
		title: "Automations",
		description: data.automations.length
			? active + " active of " + data.automations.length + ". Creation stays with the agent; this is for oversight."
			: "Nothing scheduled yet. Ask Eryn in a conversation and the work it schedules appears here.",
		action: badge(String(data.automations.length)),
		flush: true,
		body: rows,
	});
}

export const actions: ActionMap = {
	"automations/toggle": async ({ env, id, origin, fields, track }) => {
		const resume = field(fields, "action") === "resume";

		await fromWorker(env, origin).server(id).automationAction(field(fields, "automationID"), resume ? "resume" : "pause");
		track(resume ? "eryn_automation_resumed" : "eryn_automation_paused");

		return { ok: "Automation updated." };
	},
	"automations/remove": async ({ env, id, origin, fields, track }) => {
		await fromWorker(env, origin).server(id).automationAction(field(fields, "automationID"), "delete");
		track("eryn_automation_deleted");

		return { ok: "Automation removed." };
	},
};
