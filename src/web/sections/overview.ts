/** The overview section: the state of a server and what it still needs. */

import { alert, badge, codeChip, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { serverHref } from "../pages.ts";
import { automationsRows, conversationRows, masthead, panel, stat } from "./shared.ts";
import type { SectionData, SectionScope, ServerPageData } from "./shared.ts";

export function overview(data: ServerPageData): Markup {
	const inference = data.providers.length > 0 || data.ready;
	const steps = [
		{
			done: data.connections.length > 0,
			title: "Connect a surface",
			description: "Discord, iMessage, or an MCP URL is how people and agents reach it.",
			href: serverHref(data.id, "connections"),
			action: "Connect",
		},
		{
			done: inference,
			title: "Connect inference",
			description: "Bring a provider key, or sign in with OpenCode Console.",
			href: serverHref(data.id, "inference"),
			action: "Connect",
		},
		{
			done: data.conversations.length > 0,
			title: "Attach a conversation",
			description: "A channel or number becomes the agent's first project.",
			href: serverHref(data.id, "connections"),
			action: "Attach",
		},
	];
	const incomplete = steps.some((step) => !step.done);
	const activeAutomations = data.automations.filter((automation) => automation.status !== "paused").length;
	const agentMcp = data.mcp.filter((entry) => entry.name !== "eryn");
	const mcpAvailable = new Set([...data.links.map((link) => link.name), ...agentMcp.map((entry) => entry.name)]).size;

	const setup = incomplete
		? panel({
				title: "Set up your agent",
				description: "Three steps and it can answer in a real conversation.",
				flush: true,
				body: h`<div class="checklist">${steps.map((step, index) =>
					h`<div class="check-item${step.done ? " done" : ""}"><span class="check-mark" aria-hidden="true">${step.done ? icon("check") : index + 1}</span><div class="row-main"><div class="row-title">${step.title}</div><div class="row-sub">${step.description}</div></div><div class="row-actions">${step.done ? badge("Done", "success") : h`<a class="btn btn-outline btn-sm" href="${step.href}">${step.action}</a>`}</div></div>`,
				)}</div>`,
			})
		: "";

	const conversations = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Conversations</div><div class="panel-desc">Where the agent can be reached.</div></div><a class="btn-link" href="${serverHref(data.id, "connections")}">Manage ${icon("arrow-right")}</a></div>${data.conversations.length ? conversationRows(data) : h`<div class="panel-body">${emptyState({ icon: "message", title: "No conversations yet", description: "Connect Discord or iMessage to begin.", action: h`<a class="btn btn-outline btn-sm" href="${serverHref(data.id, "connections")}">Open connections</a>` })}</div>`}</section>`;

	const agent = panel({
		title: "Agent",
		description: "Inference, tools, and the model behind this server.",
		flush: true,
		body: h`<div class="rows"><a class="row row-link" href="${serverHref(data.id, "inference")}"><span class="mark mark-model">${icon("sparkles")}</span><span class="row-main"><span class="row-title">Model</span><span class="row-sub">${data.model ? codeChip(data.model) : "Not chosen yet"}</span></span>${icon("arrow-right", "row-arrow")}</a><a class="row row-link" href="${serverHref(data.id, "inference")}"><span class="mark">${icon("key")}</span><span class="row-main"><span class="row-title">Inference</span><span class="row-sub">${data.providers.length ? data.providers.length + " provider" + (data.providers.length === 1 ? "" : "s") + " connected" : data.ready ? "Using the deployment's provider" : "No provider connected"}</span></span>${icon("arrow-right", "row-arrow")}</a><a class="row row-link" href="${serverHref(data.id, "mcp")}"><span class="mark">${icon("plug")}</span><span class="row-main"><span class="row-title">MCP servers</span><span class="row-sub">${mcpAvailable} available · ${agentMcp.length} in the agent</span></span>${icon("arrow-right", "row-arrow")}</a><a class="row row-link" href="${serverHref(data.id, "connections")}"><span class="mark">${icon("link")}</span><span class="row-main"><span class="row-title">Connections</span><span class="row-sub">${data.connections.length} connection${data.connections.length === 1 ? "" : "s"} · ${data.conversations.length} conversation${data.conversations.length === 1 ? "" : "s"}</span></span>${icon("arrow-right", "row-arrow")}</a><a class="row row-link" href="${serverHref(data.id, "configuration")}"><span class="mark">${icon("code")}</span><span class="row-main"><span class="row-title">Configuration</span><span class="row-sub">${data.configuration.plugins.length} plugin${data.configuration.plugins.length === 1 ? "" : "s"} · OpenCode config</span></span>${icon("arrow-right", "row-arrow")}</a></div>`,
	});

	const automations = data.automations.length
		? h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Automations</div><div class="panel-desc">${activeAutomations} active of ${data.automations.length}.</div></div><a class="btn-link" href="${serverHref(data.id, "automations")}">Manage ${icon("arrow-right")}</a></div>${automationsRows(data, 3)}</section>`
		: "";

	const content = h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Overview",
		description: "One agent, its workspace, and every conversation it can reach.",
		meta: data.model ? codeChip(data.model) : badge("No model", "warning"),
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${setup}<div class="stats">${stat("Conversations", data.conversations.length, data.conversations.length ? "Across every surface" : "None attached")}${stat("Connections", data.connections.length, data.connections.length ? "Discord, iMessage, MCP" : "None connected")}${stat("MCP servers", mcpAvailable, agentMcp.length + " in the agent")}${stat("Automations", data.automations.length, activeAutomations + " active")}</div><div class="split">${conversations}<div class="stack">${agent}${automations}</div></div></div>`;

	return content;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	const [conversations, links, configuration, automations] = await Promise.all([
		target.conversations(),
		target.links(),
		target.configuration(),
		target.automations().catch(() => []),
	]);

	return { conversations, links, configuration, automations };
}
