/**
 * The experimental inbound path.
 *
 * This is the only place the two experiments touch a message. The normal path
 * in the Server is unchanged: Hub admits and publishes in one call, then the
 * agent is prompted. When an experiment is on, this module admits the message,
 * optionally asks the reply gate, optionally runs a fast tool, and publishes
 * only when the agent should see it.
 */

import type { AnalyticsValue } from "../analytics.ts";
import { log } from "../config.ts";
import type { InboundMessage } from "../core/schema.ts";
import { describeError } from "../errors.ts";
import type { Admission, Hub } from "../hub/do.ts";
import type { Client } from "../platform/rpc.ts";
import { fileStore } from "../plugins/workspace/store.ts";
import { groupIdOf } from "../providers/imessage.ts";
import type { ExperimentState } from "./config.ts";
import { dispatchFast } from "./fast.ts";
import { mustDeliver } from "./gate.ts";
import { decisionModel, workersAi } from "./models.ts";
import { shouldReply } from "./reply.ts";

export interface ExperimentIngressDeps {
	readonly env: Env;
	readonly storage: DurableObjectStorage;
	readonly hub: () => Client<Hub>;
	readonly prompt: (message: InboundMessage) => Promise<boolean>;
	readonly track: (event: string, properties?: Record<string, AnalyticsValue>) => void;
}

export type ExperimentIngressResult = "ignored" | "withheld" | "fast" | "prompted" | "published";

/**
 * Whether the reply gate may consider this message.
 *
 * A mention, a reply, an attachment, or an empty message is always delivered:
 * those are addressed to Eryn or need the agent. Only ambient traffic in a
 * group conversation is gated, which is where the cost and the noise are.
 */
function gateApplies(message: InboundMessage): boolean {
	if (message.addressed === true || message.replyTo !== undefined || message.attachments.length > 0) return false;
	if (message.author.bot === true || message.text.trim() === "") return false;
	if (message.provider === "discord") return true;
	if (message.provider === "imessage") return groupIdOf(message.channel) !== undefined;

	return false;
}

function conversation(admission: Admission) {
	return admission.history.map((entry) => ({
		author: entry.author.name,
		text: entry.text || (entry.attachments.length > 0 ? "[attachment]" : ""),
		at: entry.createdAt,
		fromAgent: entry.outbound === true,
	}));
}

export async function inboundWithExperiments(
	deps: ExperimentIngressDeps,
	message: InboundMessage,
	state: ExperimentState,
): Promise<ExperimentIngressResult> {
	const admitted = await deps.hub().admit(message, { historyLimit: 8 }).catch((error: unknown) => {
		// A Hub instance from before this deploy has no `admit`. Let it restart
		// and deliver through the old one-call path; the next message uses the
		// new instance.
		log("experiments", "admission fell back to ingest: " + describeError(error));

		return undefined;
	});

	if (!admitted) {
		if (!(await deps.hub().ingest(message))) return "ignored";

		return (await deps.prompt(message)) ? "prompted" : "published";
	}

	if (admitted.status === "ignored") return "ignored";
	const { admission } = admitted;
	const history = conversation(admission);

	if (state.replyGate.enabled && gateApplies(message)) {
		const bypass = mustDeliver({ text: message.text, history });

		if (bypass) {
			deps.track("message_gate_bypassed", { provider: message.provider, reason: bypass });
		} else {
			const decision = await shouldReply(
				workersAi(deps.env),
				decisionModel(deps.env),
				{
					conversation: admission.conversationName,
					provider: message.provider,
					author: message.author.name,
					text: message.text,
					history,
					now: Date.now(),
					timeZone: state.timeZone,
				},
				state.replyGate.threshold,
			);

			if (!decision.reply) {
				deps.track("message_withheld", {
					provider: message.provider,
					probability: decision.probability ?? 0,
					failed: decision.failed === true,
				});
				log(
					"experiments",
					"withheld a message in " + message.channel + " (p=" + (decision.probability ?? 0).toFixed(3) + ")",
				);

				return "withheld";
			}
		}
	}

	if (state.fastTools.enabled) {
		try {
			const outcome = await dispatchFast(
				{
					env: deps.env,
					store: fileStore(deps.storage),
					reply: async (text) => {
						await deps.hub().send({ channel: message.channel, text, replyTo: message.id });
					},
					track: deps.track,
				},
				{
					message,
					history: admission.history,
					timeZone: state.timeZone,
					threshold: state.fastTools.threshold,
				},
			);

			if (outcome.status === "handled") return "fast";
		} catch (error) {
			// A fast path is an optimization. If it fails in a way it did not
			// anticipate, the message still has to reach the agent.
			log("experiments", "fast path failed: " + describeError(error));
		}
	}

	await deps.hub().publishAdmission(admission);

	return (await deps.prompt(message)) ? "prompted" : "published";
}