/**
 * The experimental server settings.
 *
 * This panel is the only console surface for the experiments. It is rendered
 * only when the viewer's account is on the deployment allowlist, and the
 * actions refuse anyone else. Deleting this file and its two imports removes
 * the panel without touching the rest of the settings page.
 */

import { botError } from "../../errors.ts";
import { experimentAllowed } from "../../experiments/config.ts";
import type { ExperimentSettings } from "../../experiments/config.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { icon } from "../icons.ts";
import { h, raw } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { base, panel } from "./shared.ts";
import type { ActionMap, Done, ServerPageData } from "./shared.ts";

function threshold(fields: Record<string, string>, name: string): number {
	const value = field(fields, name);

	return value === "" ? Number.NaN : Number(value);
}

export function experiments(data: ServerPageData & { readonly experiments: ExperimentSettings }): Markup {
	const settings = data.experiments;

	return panel({
		title: "Experimental",
		description:
			"Two experiments, off by default. Only accounts on this deployment's allowlist can enable them, and either may be removed.",
		body: h`<form method="post" action="${base(data)}/experiments/save" class="form-grid"><div class="field"><label class="label" for="experimentTimeZone">Timezone</label><input class="input" id="experimentTimeZone" name="timeZone" value="${settings.timeZone}" placeholder="Australia/Sydney" required><p class="hint">How &quot;today&quot;, &quot;tomorrow&quot;, and calendar times are read.</p></div><div class="form-grid two"><div class="field"><label class="check"><input type="hidden" name="replyGate" value="off"><input type="checkbox" name="replyGate" value="on"${settings.replyGate.enabled ? raw(" checked") : ""}> Automatic reply detection</label><p class="hint">Ask Clef whether an unaddressed group message needs Eryn. Answers, corrections, follow-ups, and requests after Eryn spoke are always delivered.</p></div><div class="field"><label class="label" for="replyGateThreshold">Reply threshold</label><input class="input" id="replyGateThreshold" name="replyGateThreshold" type="number" min="0" max="1" step="0.05" value="${settings.replyGate.threshold}"><p class="hint">Higher is quieter.</p></div></div><div class="form-grid two"><div class="field"><label class="check"><input type="hidden" name="fastTools" value="off"><input type="checkbox" name="fastTools" value="on"${settings.fastTools.enabled ? raw(" checked") : ""}> Fast tool calling</label><p class="hint">Handle a simple calendar or note request with Clef and Clairic before starting the agent. Anything uncertain falls back.</p></div><div class="field"><label class="label" for="fastToolsThreshold">Fast threshold</label><input class="input" id="fastToolsThreshold" name="fastToolsThreshold" type="number" min="0" max="1" step="0.05" value="${settings.fastTools.threshold}"><p class="hint">Higher sends more messages to the agent.</p></div></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("check")} Save experiments</button></div></form>`,
	});
}

export const actions: ActionMap = {
	"experiments/save": async ({ env, id, origin, user, fields }): Promise<Done> => {
		if (!experimentAllowed(env, user.email)) throw botError("Experiments are not enabled for this account.");
		await fromWorker(env, origin)
			.server(id)
			.configureExperiments(user.email, {
				timeZone: field(fields, "timeZone"),
				replyGateEnabled: field(fields, "replyGate") === "on",
				replyGateThreshold: threshold(fields, "replyGateThreshold"),
				fastToolsEnabled: field(fields, "fastTools") === "on",
				fastToolsThreshold: threshold(fields, "fastToolsThreshold"),
			});

		return { ok: "Experimental settings saved." };
	},
};