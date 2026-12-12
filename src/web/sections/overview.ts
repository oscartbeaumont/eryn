/** The overview section: the state of a server and what it still needs. */

import { DEFAULT_MODEL } from "../../config.ts";
import { alert, badge, codeChip, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { serverHref } from "../pages.ts";
import { automationsRows, conversationRows, masthead, panel, stat } from "./shared.ts";
import type { SectionData, SectionScope, ServerPageData } from "./shared.ts";

interface ChecklistStep {
	readonly done: boolean;
	readonly title: string;
	readonly description: string;
	readonly href: string;
	readonly action: string;
}

function checkItem(step: ChecklistStep, index: number, optional: boolean): Markup {
	return h`<div class="check-item${step.done ? " done" : ""}"><span class="check-mark" aria-hidden="true">${step.done ? icon("check") : optional ? icon("plus") : index + 1}</span><div class="row-main"><div class="row-title">${step.title}${optional ? badge("Optional", "outline") : ""}</div><div class="row-sub">${step.description}</div></div><div class="row-actions">${step.done ? badge("Done", "success") : h`<a class="btn btn-outline btn-sm" href="${step.href}">${step.action}</a>`}</div></div>`;
}

/** A non-admin member's view: their role, their own connections, and their account. */
function memberOverview(data: ServerPageData): Markup {
	const role = data.viewer.roleId
		? data.policy.roles.find((entry) => entry.id === data.viewer.roleId)
		: undefined;
	const roleName = role?.name ?? "Member";
	const personal = data.connections.filter((connection) => connection.scope === "personal");
	const channelsHref = serverHref(data.id, "channels");

	const rolePanel = panel({
		title: "Your role",
		description: "What you may do in this server.",
		body: h`<div class="rows"><div class="row"><span class="mark">${icon("shield")}</span><div class="row-main"><div class="row-title"><span>${roleName}</span>${badge("Your role", "info")}</div><div class="row-sub">${role?.description ?? "An admin gave you this role. It decides what the agent may do when you talk to it."}</div></div></div></div>`,
	});

	const connectionRows = personal.length
		? h`<div class="rows">${personal.map(
				(connection) =>
					h`<div class="row"><span class="mark">${icon("link")}</span><div class="row-main"><div class="row-title"><span class="truncate">${connection.name}</span>${badge("Personal", "info")}</div><div class="row-sub">${connection.summary}</div></div><div class="row-actions"><a class="btn btn-outline btn-sm" href="${channelsHref}/${encodeURIComponent(connection.id)}">Open</a></div></div>`,
			)}</div>`
		: h`<div class="panel-body">${emptyState({
				icon: "link",
				title: "No personal connections",
				description: "Add an iMessage number or a prompt URL that only you can reach.",
				action: h`<a class="btn btn-outline btn-sm" href="${channelsHref}/new">${icon("plus")} Add personal connection</a>`,
			})}</div>`;

	const connectionsPanel = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Your connections</div><div class="panel-desc">Personal connections only answer your linked identities.</div></div><span class="badge">${personal.length}</span></div>${connectionRows}</section>`;

	const accountPanel = panel({
		title: "Your account",
		description: "The identities and machines that belong to you, not to this server.",
		flush: true,
		body: h`<div class="rows"><a class="row row-link" href="/console/account"><span class="mark">${icon("users")}</span><span class="row-main"><span class="row-title">Profile</span><span class="row-sub">Link a Discord or iMessage identity, so people know it is you.</span></span>${icon("arrow-right", "row-arrow")}</a><a class="row row-link" href="/console/account/machines"><span class="mark">${icon("terminal")}</span><span class="row-main"><span class="row-title">Machines</span><span class="row-sub">Pair a computer the agent may use for its work.</span></span>${icon("arrow-right", "row-arrow")}</a></div>`,
	});

	return h`<div class="page-enter stack">${masthead({
		title: "Overview",
		description: "Your view of this agent: your role, your connections, and your account.",
		meta: badge(roleName, "info"),
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${rolePanel}<div class="split">${connectionsPanel}${accountPanel}</div></div>`;
}

export function overview(data: ServerPageData): Markup {
	if (!data.viewer.admin) return memberOverview(data);

	const inference = data.providers.length > 0 || data.ready;
	const hasChannel = data.connections.some(
		(connection) => connection.kind === "discord" || connection.kind === "imessage",
	);
	const accessChanged =
		data.policy.defaultRoleId !== "blocked" || data.policy.members.length > 1 || data.policy.assignments.length > 0;
	const required: ChecklistStep[] = [
		{
			done: data.model !== DEFAULT_MODEL || inference,
			title: "Choose a model",
			description: "Pick the model this agent thinks with, and connect a provider if it needs one.",
			href: serverHref(data.id, "model"),
			action: "Choose",
		},
		{
			done: hasChannel,
			title: "Connect a channel",
			description: "A Discord guild or iMessage number gives people a place to talk to the agent.",
			href: serverHref(data.id, "channels"),
			action: "Connect",
		},
		{
			done: accessChanged,
			title: "Decide who may talk",
			description: "Add a member or map a role, instead of leaving everyone on the default Blocked role.",
			href: serverHref(data.id, "members"),
			action: "Open members",
		},
	];
	const optional: ChecklistStep[] = [
		{
			done: data.links.some((link) => link.scope === "personal"),
			title: "Connect a personal MCP server",
			description: "Let your own accounts' tools travel with you, without sharing them with the server.",
			href: serverHref(data.id, "mcp"),
			action: "Connect",
		},
		{
			done: false,
			title: "Pair a machine",
			description: "Run jobs on your own computer, not just in the cloud.",
			href: "/console/account/machines",
			action: "Pair",
		},
	];
	const setupPending = required.some((step) => !step.done);
	const setupDone = required.filter((step) => step.done).length;
	const setup = setupPending
		? h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Setup</div><div class="panel-desc">What this server still needs before people can talk to it. Optional steps are marked.</div></div><span class="badge">${setupDone}/${required.length}</span></div><div class="checklist">${required.map((step, index) => checkItem(step, index, false))}${optional.map((step, index) => checkItem(step, index, true))}</div></section>`
		: h``;

	const agentMcp = data.mcp.filter((entry) => entry.name !== "eryn");
	const mcpAvailable = new Set([...data.links.map((link) => link.name), ...agentMcp.map((entry) => entry.name)]).size;
	const activeAutomations = data.automations.filter((automation) => automation.status !== "paused").length;

	const conversations = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Conversations</div><div class="panel-desc">Where the agent can be reached.</div></div><span class="badge">${data.conversations.length}</span></div>${conversationRows(data)}</section>`;

	const automations = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Automations</div><div class="panel-desc">${data.automations.length ? activeAutomations + " active of " + data.automations.length + "." : "Nothing scheduled yet."}</div></div><span class="badge">${data.automations.length}</span></div>${automationsRows(data, 3)}</section>`;

	const content = h`<div class="page-enter stack">${masthead({
		title: data.name,
		description: "One agent, its workspace, and every conversation it can reach.",
		meta: data.model ? codeChip(data.model) : badge("No model", "warning"),
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${setup}<div class="stats">${stat("Conversations", data.conversations.length, data.conversations.length ? "Across every surface" : "None attached")}${stat("Channels", data.connections.length, data.connections.length ? "Discord, iMessage, prompt URLs" : "None connected")}${stat("MCP servers", mcpAvailable, agentMcp.length + " in the agent")}${stat("Automations", data.automations.length, activeAutomations + " active")}</div><div class="split">${conversations}${automations}</div></div>`;

	return content;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	const [conversations, links, automations] = await Promise.all([
		target.conversations(),
		target.links(),
		target.automations().catch(() => []),
	]);

	return { conversations, links, automations };
}
