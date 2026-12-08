/**
 * The per-principal permission evaluator.
 *
 * OpenCode asks this hook to resolve the effect of every permission check:
 * built-in tools, plugin tools, and external MCP tools. The principal's
 * permissions were resolved by Hub from the message that started the turn;
 * this plugin only reads that result and the session's explicit grants. It
 * never sees Discord or iMessage.
 */

import { Plugin } from "@opencode/plugin";

import { capture } from "../../analytics.ts";
import { log } from "../../config.ts";
import { describeError } from "../../errors.ts";
import { stringField, toJsonObject } from "../../json.ts";
import { toolDecision, withSessionGrant } from "../../core/policy.ts";
import type { PermissionSet, SessionGrants } from "../../core/policy.ts";

export interface PolicyContext {
	readonly channel: string;
	readonly permissions: PermissionSet;
}

export interface PolicyPluginOptions {
	readonly env: Env;
	readonly serverId: string;
	/** The conversation and resolved permissions for a session. */
	readonly contextFor: (sessionID: string) => Promise<PolicyContext | undefined>;
	/** Grants written by `always` in this session. */
	readonly grantFor: (sessionID: string) => SessionGrants | undefined;
	/** Current MCP server names, so a tool can be matched to its server. */
	readonly mcpServers: () => Promise<readonly string[]>;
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

					const metadata = toJsonObject(event.metadata as never) ?? {};
					const input = toJsonObject(metadata.input) ?? {};
					const requested = stringField(input, "channel") ?? stringField(metadata, "channel");
					const grant = options.grantFor(event.sessionID);
					const permissions = withSessionGrant(context.permissions, grant, event.action);
					const decision = toolDecision(permissions, event.action, {
						mcpServers: await options.mcpServers(),
						currentChannel: context.channel,
						requestedChannel: requested,
					});

					event.effect = decision === "block" ? "deny" : decision;
					if (decision === "block") {
						event.message = "This tool is not allowed in this conversation.";
						void capture(
							options.env,
							"tool_denied",
							{ tool: event.action },
							{ serverId: options.serverId },
						);
					}
					if (decision === "ask") event.message = "This tool needs approval.";
				} catch (error) {
					log("policy", "permission evaluation failed: " + describeError(error));
					event.effect = "deny";
					event.message = "The permission check failed.";
				}
			});
		},
	});
}
