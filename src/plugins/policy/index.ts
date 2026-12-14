/**
 * The per-principal permission evaluator.
 *
 * OpenCode asks this hook to resolve the effect of every permission check:
 * built-in tools, plugin tools, and external MCP tools. Hub resolved the
 * speaker's rules from the message that started the turn; this plugin layers
 * them between the server config's baseline and the session's explicit grants.
 * It never sees Discord or iMessage.
 */

import { Plugin } from "@opencode/plugin";

import { capture } from "../../analytics.ts";
import { log } from "../../config.ts";
import { ERYN_ACTIONS, evaluate, stricter } from "../../core/policy.ts";
import type { Rule } from "../../core/policy.ts";
import { describeError } from "../../errors.ts";
import { stringField, toJsonObject } from "../../json.ts";

export interface PolicyPluginOptions {
	readonly env: Env;
	readonly serverId: string;
	/** The conversation and rules for a session's current speaker. */
	readonly contextFor: (
		sessionID: string,
	) => Promise<{ readonly channel: string; readonly rules: readonly Rule[] } | undefined>;
	/** Rules added by `always` approvals in this session. */
	readonly grantFor: (sessionID: string) => readonly Rule[];
	/** The server config's `permissions` array: the baseline every speaker starts from. */
	readonly configRules: () => readonly Rule[];
}

export function policyPlugin(options: PolicyPluginOptions) {
	return Plugin.define({
		id: "eryn.policy",
		async setup(ctx) {
			await ctx.permission.hook("evaluate", async (event) => {
				try {
					const context = await options.contextFor(event.sessionID);

					if (!context) {
						event.effect = "deny";
						event.message = "This session is not attached to a conversation.";

						return;
					}

					const layers = [options.configRules(), context.rules, options.grantFor(event.sessionID)];
					let effect = evaluate(layers, event.action, event.resources);

					// Acting outside the conversation is never implied by a tool
					// rule: the speaker needs cross-channel permission for the target.
					const input = toJsonObject(event.metadata?.input as never) ?? {};
					const requested = stringField(input, "channel") ?? stringField(event.metadata as never, "channel");

					if (requested !== undefined && requested !== context.channel) {
						effect = stricter(effect, evaluate(layers, ERYN_ACTIONS.crossChannel, [requested]));
					}

					event.effect = effect;
					if (effect === "deny") {
						event.message = "This tool is not allowed in this conversation.";
						void capture(
							options.env,
							"eryn_tool_denied",
							{ tool: event.action },
							{ serverId: options.serverId },
						);
					}
					if (effect === "ask") event.message = "This tool needs approval.";
				} catch (error) {
					log("policy", "permission evaluation failed: " + describeError(error));
					event.effect = "deny";
					event.message = "The permission check failed.";
				}
			});
		},
	});
}
