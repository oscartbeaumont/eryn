/** The overview section: the state of a server, what it is doing, and what it still needs. */

import { alert, badge, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { serverHref } from "../pages.ts";
import { publicId } from "../slug.ts";
import { automationsCard } from "./automations.ts";
import { conversationRows, masthead, panel, stat } from "./shared.ts";
import type { SectionData, SectionScope, ServerPageData } from "./shared.ts";

interface ChecklistStep {
	readonly done: boolean;
	readonly title: string;
	readonly description: string;
	readonly href: string;
	readonly action: string;
}

/** One setup step. An open step is a link to the page that finishes it. */
function checkItem(step: ChecklistStep, index: number, optional: boolean): Markup {
	const mark = h`<span class="check-mark" aria-hidden="true">${step.done ? icon("check") : optional ? icon("plus") : index + 1}</span>`;
	const main = h`<span class="row-main"><span class="row-title">${step.title}${optional ? h`<span class="row-meta">Optional</span>` : ""}</span><span class="row-sub">${step.description}</span></span>`;

	if (step.done) return h`<div class="check-item done">${mark}${main}<span class="sr-only">Done</span></div>`;

	return h`<a class="check-item row-link" href="${step.href}">${mark}${main}<span class="sr-only">${step.action}</span>${icon("arrow-right", "row-arrow")}</a>`;
}

/** A non-admin member's view: their role, their own connections, and their account. */
function memberOverview(data: ServerPageData): Markup {
	const role = data.viewer.roleId
		? data.policy.roles.find((entry) => entry.id === data.viewer.roleId)
		: undefined;
	const roleName = role?.name ?? "Member";
	const personal = data.connections.filter((connection) => connection.scope === "personal");
	const connectionsHref = serverHref(data.id, "connections");

	const rolePanel = panel({
		title: "Your role",
		description: "What you may do in this server.",
		body: h`<div class="rows"><div class="row"><span class="mark">${icon("shield")}</span><div class="row-main"><div class="row-title"><span>${roleName}</span>${badge("Your role", "info")}</div><div class="row-sub">${role?.description ?? "An admin gave you this role. It decides what the agent may do when you talk to it."}</div></div></div></div>`,
	});

	const connectionRows = personal.length
		? h`<div class="rows">${personal.map(
				(connection) =>
					h`<a class="row row-link" href="${connectionsHref}/${encodeURIComponent(publicId(connection.id))}"><span class="mark">${icon("link")}</span><div class="row-main"><div class="row-title"><span class="truncate">${connection.name}</span>${badge("Personal", "info")}</div><div class="row-sub">${connection.summary}</div></div>${icon("arrow-right", "row-arrow")}</a>`,
			)}</div>`
		: h`<div class="panel-body">${emptyState({
				icon: "link",
				title: "No personal connections",
				description: "Add an iMessage number that only you can reach.",
				action: h`<a class="btn btn-outline btn-sm" href="${connectionsHref}/new">${icon("plus")} Add personal connection</a>`,
			})}</div>`;

	const connectionsPanel = h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Your connections</h2><div class="panel-desc">Personal connections only answer your linked identities.</div></div><span class="badge">${personal.length}</span></div>${connectionRows}</section>`;

	const accountPanel = panel({
		title: "Your account",
		description: "The identities and machines that belong to you, not to this server.",
		flush: true,
		body: h`<div class="rows"><a class="row row-link" href="/console/account"><span class="mark">${icon("users")}</span><span class="row-main"><span class="row-title">Profile</span><span class="row-sub">Your email. Link Discord with /eryn link, or text link to an Eryn number.</span></span>${icon("arrow-right", "row-arrow")}</a><a class="row row-link" href="/console/account#machines"><span class="mark">${icon("terminal")}</span><span class="row-main"><span class="row-title">Machines</span><span class="row-sub">Pair a computer the agent may use for its work.</span></span>${icon("arrow-right", "row-arrow")}</a></div>`,
	});

	return h`<div class="page-enter stack">${masthead({
		title: "Overview",
		description: "Your role, your connections, and your account on this server.",
		meta: badge(roleName, "info"),
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${rolePanel}<div class="split">${connectionsPanel}${accountPanel}</div></div>`;
}

export function overview(data: ServerPageData): Markup {
	if (!data.viewer.admin) return memberOverview(data);

	const hasConnection = data.connections.some(
		(connection) => connection.kind === "discord" || connection.kind === "imessage",
	);
	const accessChanged =
		(data.policy.defaultRoleId as string) !== "blocked" ||
		data.policy.members.length > 1 ||
		data.connections.some(
			(connection) =>
				connection.fallbackRoleId !== undefined || (connection.discord?.roleMappings.length ?? 0) > 0,
		);
	const required: ChecklistStep[] = [
		{
			done: data.providers.length > 0 && data.model !== "",
			title: "Connect inference",
			description: "Connect one or more inference providers, then mark the active one and choose its model.",
			href: serverHref(data.id, "inference"),
			action: "Connect",
		},
		{
			done: hasConnection,
			title: "Add a connection",
			description: "A Discord server or iMessage number gives people a place to talk to the agent.",
			href: serverHref(data.id, "connections"),
			action: "Add",
		},
		{
			done: accessChanged,
			title: "Decide who may talk",
			description: "Add a member or map a role, instead of leaving everyone on the default Blocked role.",
			href: serverHref(data.id, "access"),
			action: "Review",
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
			href: "/console/account#machines",
			action: "Pair",
		},
	];
	const setupPending = required.some((step) => !step.done);
	const setupDone = required.filter((step) => step.done).length;
	const setup = setupPending
		? h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Set up this server</h2><div class="panel-desc">${setupDone} of ${required.length} done. Finish these before people talk to it.</div></div><div class="progress" role="progressbar" aria-label="Setup progress" aria-valuemin="0" aria-valuemax="${required.length}" aria-valuenow="${setupDone}"><span style="width:${Math.round((setupDone / required.length) * 100)}%"></span></div></div><div class="checklist">${required.map((step, index) => checkItem(step, index, false))}${optional.map((step, index) => checkItem(step, index, true))}</div></section>`
		: h``;

	const agentMcp = data.mcp.filter((entry) => entry.name !== "eryn");
	const mcpAvailable = new Set([...data.links.map((link) => link.name), ...agentMcp.map((entry) => entry.name)]).size;
	const activeAutomations = data.automations.filter((automation) => automation.status !== "paused").length;

	const conversations = h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Conversations</h2><div class="panel-desc">Where the agent can be reached.</div></div><span class="badge">${data.conversations.length}</span></div>${conversationRows(data)}</section>`;

	const content = h`<div class="page-enter stack">${masthead({
		title: "Overview",
		description: "The conversations this agent can reach and what it is doing.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}<div class="stats">${stat("Conversations", data.conversations.length, data.conversations.length ? "Across every surface" : "None attached")}${stat("Connections", data.connections.length, data.connections.length ? "Discord, iMessage, triggers" : "None connected")}${stat("MCP servers", mcpAvailable, agentMcp.length + " in the agent")}${stat("Automations", data.automations.length, activeAutomations + " active")}</div>${setup}<div class="split">${conversations}${automationsCard(data)}</div></div>`;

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
