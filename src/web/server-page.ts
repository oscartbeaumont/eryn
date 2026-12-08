/**
 * The server console: one page per section, all server-rendered.
 *
 * Actions are ordinary form posts handled by `routes.ts`. Each section reads
 * the same server status, then asks only for the lists it shows.
 */

import type { ServerPolicy } from "../core/policy.ts";
import type { PublicLink } from "../core/schema.ts";
import { MCP_CATALOGUE, catalogueEntry } from "../mcp/catalogue.ts";
import type { ProbeResult } from "../mcp/probe.ts";
import type { ServerConfiguration } from "../server/configuration.ts";
import type { Automation, ConnectionView, DiscordDirectory, McpStatusEntry } from "../server/do.ts";
import type { Conversation, PendingOAuth } from "../server/models.ts";
import {
	alert,
	badge,
	card,
	codeChip,
	emptyState,
	pageHeader,
	statTile,
} from "./components.ts";
import { brandIcon, icon } from "./icons.ts";
import type { BrandName } from "./icons.ts";
import { h, raw } from "./markup.ts";
import type { Markup } from "./markup.ts";
import { appShell, option, sectionLabel, serverHref } from "./pages.ts";
import type { ServerSection } from "./pages.ts";

export interface ServerPageData {
	readonly email: string;
	readonly id: string;
	readonly name: string;
	readonly model: string;
	readonly ready: boolean;
	readonly conversations: readonly Conversation[];
	readonly connections: readonly ConnectionView[];
	/** The connection whose detail page is open. */
	readonly connection?: ConnectionView;
	readonly connectionNew?: boolean;
	readonly connectionType?: string;
	readonly providers: ReadonlyArray<{ readonly integrationID: string; readonly method: string }>;
	readonly links: readonly PublicLink[];
	readonly mcp: ReadonlyArray<McpStatusEntry>;
	readonly mcpView?: "list" | "connect" | "custom" | "detail";
	readonly mcpDetail?: { readonly link: PublicLink; readonly probe: ProbeResult };
	readonly mcpCatalogue?: string;
	readonly mcpQuery?: string;
	readonly policy: ServerPolicy;
	/** Channels and roles for each Discord connection, keyed by connection id. */
	readonly discordDirectories: Readonly<Record<string, DiscordDirectory>>;
	readonly models: ReadonlyArray<{ readonly id: string; readonly name: string }>;
	readonly automations: readonly Automation[];
	readonly oauth?: PendingOAuth;
	readonly configuration: ServerConfiguration;
	readonly section: ServerSection;
	readonly error?: string;
	readonly ok?: string;
}

function base(data: ServerPageData): string {
	return "/console/servers/" + encodeURIComponent(data.id);
}

const masthead = pageHeader;
const panel = card;

function stat(label: string, value: string | number, hint?: string): Markup {
	return statTile({ label, value, hint });
}

function providerName(provider: string): string {
	return provider === "discord" ? "Discord" : provider === "imessage" ? "iMessage" : provider;
}

function providerMark(provider: string): Markup {
	if (provider === "discord" || provider === "imessage") {
		return h`<span class="mark mark-${provider}">${brandIcon(provider)}</span>`;
	}

	return h`<span class="mark mark-${provider}">${brandIcon("mcp")}</span>`;
}

function providerBadge(provider: string): Markup {
	return provider === "discord" ? badge("Discord", "info") : provider === "imessage" ? badge("iMessage", "success") : badge("MCP", "default");
}

function statusBadge(status: string): Markup {
	const value = status.toLowerCase();
	const label = status.charAt(0).toUpperCase() + status.slice(1);

	if (value === "connected" || value === "ready" || value === "active" || value === "running") {
		return badge(label, "success", true);
	}
	if (value === "paused" || value === "pending" || value === "starting") return badge(label, "warning", true);
	if (value === "error" || value === "failed" || value === "unavailable") return badge(label, "destructive", true);

	return badge(label, "outline", true);
}

function conversationRows(
	data: ServerPageData,
	trailing: (conversation: Conversation) => Markup = () => h``,
): Markup {
	if (data.conversations.length === 0) {
		return h`<div class="panel-body">${emptyState({
			icon: "message",
			title: "No conversations yet",
			description: "Connect a Discord channel or an iMessage number to give the agent somewhere to talk.",
			action: h`<a class="btn btn-outline btn-sm" href="${serverHref(data.id, "connections")}">Connect a conversation</a>`,
		})}</div>`;
	}

	return h`<div class="rows">${data.conversations.map((conversation) =>
		h`<div class="row">${providerMark(conversation.provider)}<div class="row-main"><div class="row-title"><span class="truncate">${conversation.name ?? conversation.channelId}</span>${providerBadge(conversation.provider)}</div><div class="row-sub"><span class="mono">${conversation.channelId}</span>${conversation.sessionID ? " · session ready" : ""}</div></div><div class="row-actions">${trailing(conversation)}</div></div>`,
	)}</div>`;
}

function automationsRows(data: ServerPageData, limit = Number.POSITIVE_INFINITY): Markup {
	const items = data.automations.slice(0, limit);

	if (items.length === 0) {
		return h`<div class="panel-body">${emptyState({
			icon: "clock",
			title: "No automations",
			description: "Ask Eryn to do something later or on a recurring basis in a conversation, and it appears here.",
		})}</div>`;
	}

	return h`<div class="rows">${items.map((automation) =>
		h`<div class="row"><span class="mark">${icon("clock")}</span><div class="row-main"><div class="row-title"><span class="truncate">${automation.name}</span>${statusBadge(automation.status)}</div><div class="row-sub">${automation.channelName ?? automation.channelId} · ${automation.runCount} run${automation.runCount === 1 ? "" : "s"}</div></div></div>`,
	)}</div>`;
}

function overview(data: ServerPageData): Markup {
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
		actions: h`<a class="btn btn-outline" href="${serverHref(data.id, "connections")}">${icon("link")} Connections</a><a class="btn btn-primary" href="${serverHref(data.id, "inference")}">${icon("sparkles")} Inference</a>`,
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${setup}<div class="stats">${stat("Conversations", data.conversations.length, data.conversations.length ? "Across every surface" : "None attached")}${stat("Connections", data.connections.length, data.connections.length ? "Discord, iMessage, MCP" : "None connected")}${stat("MCP servers", mcpAvailable, agentMcp.length + " in the agent")}${stat("Automations", data.automations.length, activeAutomations + " active")}</div><div class="split">${conversations}<div class="stack">${agent}${automations}</div></div></div>`;

	return content;
}

function connectionKindBadge(kind: ConnectionView["kind"]): Markup {
	if (kind === "discord") return badge("Discord", "info");
	if (kind === "imessage") return badge("iMessage", "success");

	return badge("MCP", "default");
}

function connectionBrand(kind: ConnectionView["kind"]): BrandName {
	return kind === "discord" ? "discord" : kind === "imessage" ? "imessage" : "mcp";
}

function connectionMark(kind: ConnectionView["kind"]): Markup {
	return h`<span class="mark mark-${kind}">${brandIcon(connectionBrand(kind))}</span>`;
}

function connectionKindLabel(kind: ConnectionView["kind"]): string {
	return kind === "discord" ? "Discord" : kind === "imessage" ? "iMessage" : "MCP URL";
}

function connectionList(data: ServerPageData): Markup {
	const rows = data.connections.length
		? h`<div class="rows">${data.connections.map(
				(connection) =>
					h`<div class="row connection-row">${connectionMark(connection.kind)}<div class="row-main"><div class="row-title"><span class="truncate">${connection.name}</span></div><div class="row-sub">${connectionKindLabel(connection.kind)} · ${connection.summary}</div></div><div class="row-actions"><a class="btn btn-outline btn-sm" href="${base(data)}/connections/${encodeURIComponent(connection.id)}">Configure</a></div></div>`,
			)}</div>`
		: h`<div class="panel-body">${emptyState({
				icon: "link",
				title: "No connections yet",
				description: "Add a Discord guild, an iMessage number, or an MCP URL to give the agent somewhere to talk.",
				action: h`<a class="btn btn-primary btn-sm" href="${base(data)}/connections/new">${icon("plus")} Add connection</a>`,
			})}</div>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Connections",
		description: "Discord, iMessage, and MCP URLs that can reach this agent.",
		actions: h`<a class="btn btn-primary" href="${base(data)}/connections/new">${icon("plus")} Add connection</a>`,
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}<section class="panel"><div class="panel-head"><div><div class="panel-title">Connected</div><div class="panel-desc">Open a connection to configure its surface, credentials, or target conversation.</div></div><span class="badge">${data.connections.length}</span></div>${rows}<div class="panel-foot"><a class="btn-link" href="${base(data)}/connections/new">${icon("plus")} Add another connection</a></div></section></div>`;
}

function connectionTypeRow(input: {
	href: string;
	brand: BrandName;
	kind: ConnectionView["kind"];
	name: string;
	description: string;
	action: string;
}): Markup {
	return h`<div class="row connection-row"><span class="mark mark-${input.kind}">${brandIcon(input.brand)}</span><div class="row-main"><div class="row-title"><span class="truncate">${input.name}</span></div><div class="row-sub">${input.description}</div></div><div class="row-actions"><a class="btn btn-outline btn-sm" href="${input.href}">${input.action}</a></div></div>`;
}

function connectionNew(data: ServerPageData): Markup {
	const type = data.connectionType;
	const back = h`<a class="btn btn-ghost" href="${base(data)}/connections">${icon("arrow-right", "flip")} All connections</a>`;
	let body: Markup;

	if (type === "discord") {
		body = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-discord">${brandIcon("discord")}</span><div><div class="provider-name">Discord</div><div class="provider-meta">Add a guild you manage</div></div></div></div><div class="panel-body stack-sm"><p class="hint">Discord shows only the servers you can manage. You can connect more than one guild, each as its own connection.</p><form method="post" action="${base(data)}/connections/discord"><button class="btn btn-primary btn-block" type="submit">Connect Discord</button></form></div></section>`;
	} else if (type === "imessage") {
		body = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-imessage">${brandIcon("imessage")}</span><div><div class="provider-name">iMessage</div><div class="provider-meta">A SendBlue account and number</div></div></div></div><div class="panel-body"><form method="post" action="${base(data)}/connections/imessage/add" class="form-grid"><div class="field"><label class="label" for="imessageName">Name</label><input class="input" id="imessageName" name="name" placeholder="Personal iMessage" autocomplete="off"></div><div class="field"><label class="label" for="apiKeyId">SendBlue API key id</label><input class="input" id="apiKeyId" name="apiKeyId" required autocomplete="off"></div><div class="field"><label class="label" for="apiSecret">SendBlue API secret</label><input class="input" id="apiSecret" name="apiSecret" type="password" required autocomplete="off"></div><div class="form-grid two"><div class="field"><label class="label" for="fromNumber">SendBlue number</label><input class="input" id="fromNumber" name="fromNumber" placeholder="+15551234567" required></div><div class="field"><label class="label" for="ownerNumber">Owner number</label><input class="input" id="ownerNumber" name="ownerNumber" placeholder="+15557654321"></div></div><p class="hint">The webhook URL is shown after the connection is created.</p><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Add iMessage</button></div></form></div></section>`;
	} else if (type === "mcp") {
		body = data.conversations.length === 0
			? h`<section class="panel"><div class="panel-body">${emptyState({ icon: "message", title: "Attach a conversation first", description: "An MCP URL targets an existing conversation. Add a Discord channel or iMessage number first." })}</div></section>`
			: h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-mcp">${brandIcon("mcp")}</span><div><div class="provider-name">MCP URL</div><div class="provider-meta">A bearer URL for another agent</div></div></div></div><div class="panel-body"><form method="post" action="${base(data)}/connections/trigger/add" class="form-grid"><div class="form-grid two"><div class="field"><label class="label" for="triggerName">Name</label><input class="input" id="triggerName" name="name" placeholder="Laptop" required maxlength="80" autocomplete="off"></div><div class="field"><label class="label" for="triggerChannel">Conversation</label><select class="select" id="triggerChannel" name="channelId" required>${data.conversations.map((conversation) => option(conversation.channelId, (conversation.name ?? conversation.channelId) + " · " + providerName(conversation.provider)))}</select></div></div><p class="hint">Anyone with the URL can prompt this conversation. Treat it like a password.</p><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Create MCP URL</button></div></form></div></section>`;
	} else {
		body = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Connection types</div><div class="panel-desc">Choose what this server should be reachable through.</div></div></div><div class="rows">${connectionTypeRow({ href: base(data) + "/connections/new?type=discord", brand: "discord", kind: "discord", name: "Discord", description: "Connect a guild the bot can see.", action: "Add" })}${connectionTypeRow({ href: base(data) + "/connections/new?type=imessage", brand: "imessage", kind: "imessage", name: "iMessage", description: "Connect a SendBlue account and number.", action: "Add" })}${connectionTypeRow({ href: base(data) + "/connections/new?type=mcp", brand: "mcp", kind: "mcp", name: "MCP URL", description: "Let another agent prompt a conversation.", action: "Add" })}</div></section>`;
	}

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Connections",
		title: type === "discord" ? "Add Discord" : type === "imessage" ? "Add iMessage" : type === "mcp" ? "Add MCP URL" : "Add connection",
		description: type ? "Configure the new connection before it starts receiving." : "Choose what to connect to this server.",
		actions: back,
	})}${data.error ? alert("destructive", data.error) : ""}${body}</div>`;
}

function connectionDetail(data: ServerPageData): Markup {
	const connection = data.connection;

	if (!connection) return h`${emptyState({ icon: "link", title: "Connection not found", description: "It may have been removed." })}`;
	const back = h`<a class="btn btn-ghost" href="${base(data)}/connections">${icon("arrow-right", "flip")} All connections</a>`;
	const namePanel = connection.id.startsWith("legacy-")
		? h``
		: panel({
				title: "Name",
				description: "How this connection is labelled in the console.",
				body: h`<form method="post" action="${base(data)}/connections/rename" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="field field-narrow"><label class="label" for="connectionName">Name</label><input class="input" id="connectionName" name="name" value="${connection.name}" required maxlength="80"></div><div class="form-actions"><button class="btn btn-primary" type="submit">Save name</button></div></form>`,
			});
	let details: Markup;
	let removeLabel = "Remove connection";

	if (connection.kind === "discord") {
		const directory = data.discordDirectories[connection.id] ?? { channels: [], roles: [] };
		const channels = data.conversations.filter(
			(conversation) =>
				conversation.provider === "discord" &&
				(conversation.connectionId === connection.id ||
					(!conversation.connectionId && connection.id === "legacy-discord")),
		);
		const channelRows = channels.length
			? h`<div class="rows">${channels.map((conversation) =>
					h`<div class="row">${providerMark("discord")}<div class="row-main"><div class="row-title"><span class="truncate">${conversation.name ?? conversation.channelId}</span>${providerBadge("discord")}</div><div class="row-sub"><span class="mono">${conversation.channelId}</span>${conversation.sessionID ? " · session ready" : ""}</div></div><div class="row-actions"><form method="post" action="${base(data)}/connections/detach"><input type="hidden" name="channelId" value="${conversation.channelId}"><button class="btn-link danger" type="submit">Disconnect</button></form></div></div>`,
				)}</div>`
			: h`<div class="panel-body">${emptyState({ icon: "message", title: "No channels attached", description: "Connect a text channel to give the agent a conversation in this guild." })}</div>`;
		const attach = directory.channels.length
			? h`<div class="panel-body"><form method="post" action="${base(data)}/connections/attach" class="form-grid"><input type="hidden" name="connectionId" value="${connection.id}"><div class="form-grid two"><div class="field"><label class="label" for="discordChannel">Channel</label><select class="select" id="discordChannel" name="channelId" required>${directory.channels.map((channel) => option(channel.id, "#" + (channel.name ?? channel.id)))}</select></div><div class="field"><label class="label" for="discordChannelName">Name</label><input class="input" id="discordChannelName" name="name" placeholder="Optional"></div></div><div class="form-actions"><button class="btn btn-outline" type="submit">Connect channel</button></div></form></div>`
			: h`<div class="panel-body"><p class="hint">No text channels are visible. Grant the bot permission to view channels.</p></div>`;
		details = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-discord">${brandIcon("discord")}</span><div><div class="provider-name">${connection.discord?.guildName ?? connection.discord?.guildId ?? "Discord"}</div><div class="provider-meta">Guild ${connection.discord?.guildId ?? ""}</div></div></div><a class="btn btn-outline btn-sm" href="/install?guild=${connection.discord?.guildId ?? ""}">Grant permissions</a></div><div class="panel-body stack-sm"><p class="hint">Reconnect to choose a different guild or refresh this connection's owner.</p><form method="post" action="${base(data)}/connections/discord"><button class="btn btn-outline" type="submit">Reconnect Discord</button></form></div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Channels</div><div class="panel-desc">Each channel becomes its own conversation and OpenCode project.</div></div><span class="badge">${channels.length}</span></div>${channelRows}${attach}</section>`;
	} else if (connection.kind === "imessage") {
		details = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-imessage">${brandIcon("imessage")}</span><div><div class="provider-name">${connection.imessage?.fromNumber}</div><div class="provider-meta">SendBlue account</div></div></div><span class="badge">${connection.imessage?.ownerNumber ? "Owner set" : "No owner"}</span></div><div class="panel-body"><form method="post" action="${base(data)}/connections/imessage/update" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="field"><label class="label" for="apiKeyId">SendBlue API key id</label><input class="input" id="apiKeyId" name="apiKeyId" placeholder="Leave blank to keep the current key" autocomplete="off"></div><div class="field"><label class="label" for="apiSecret">SendBlue API secret</label><input class="input" id="apiSecret" name="apiSecret" type="password" placeholder="Leave blank to keep the current secret" autocomplete="off"></div><div class="form-grid two"><div class="field"><label class="label" for="fromNumber">SendBlue number</label><input class="input" id="fromNumber" name="fromNumber" value="${connection.imessage?.fromNumber ?? ""}" required></div><div class="field"><label class="label" for="ownerNumber">Owner number</label><input class="input" id="ownerNumber" name="ownerNumber" value="${connection.imessage?.ownerNumber ?? ""}" placeholder="+15557654321"></div></div><div class="form-actions"><button class="btn btn-primary" type="submit">Save settings</button></div></form>${connection.imessage?.webhookUrl ? h`<div class="field" style="margin-top:14px"><div class="label">Webhook URL</div><span class="code-block">${connection.imessage.webhookUrl}</span><p class="hint">Paste this into SendBlue's receive webhook.</p></div>` : ""}</div></section>`;
	} else {
		const trigger = connection.trigger;
		details = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-mcp">${brandIcon("mcp")}</span><div><div class="provider-name">MCP URL</div><div class="provider-meta">Prompts ${trigger?.channelName ?? trigger?.channelId ?? ""}</div></div></div><span class="badge">Trigger</span></div><div class="panel-body"><form method="post" action="${base(data)}/connections/trigger/update" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="form-grid two"><div class="field"><label class="label" for="triggerName">Name</label><input class="input" id="triggerName" name="name" value="${connection.name}" required maxlength="80"></div><div class="field"><label class="label" for="triggerChannel">Conversation</label><select class="select" id="triggerChannel" name="channelId" required>${data.conversations.map((conversation) => option(conversation.channelId, (conversation.name ?? conversation.channelId) + " · " + providerName(conversation.provider), conversation.channelId === trigger?.channelId))}</select></div></div><div class="form-actions"><button class="btn btn-primary" type="submit">Save trigger</button></div></form><div class="field" style="margin-top:14px"><div class="label">MCP URL</div><label class="sr-only" for="triggerUrl">MCP URL</label><input class="input mono" id="triggerUrl" value="${trigger?.url ?? ""}" readonly spellcheck="false"><p class="hint">A bearer URL: anyone with it can prompt this conversation. Treat it like a password.</p></div></div></section>`;
		removeLabel = "Remove MCP URL";
	}

	const remove = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Remove</div><div class="panel-desc">${connection.kind === "discord" ? "Detaches every channel in this guild and unroutes its messages." : connection.kind === "imessage" ? "Stops this number from reaching the agent. The SendBlue account is not changed." : "Revokes the URL immediately."}</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/connections/remove"><input type="hidden" name="id" value="${connection.id}"><button class="btn btn-danger" type="submit">${icon("trash")} ${removeLabel}</button></form></div></section>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Connection",
		title: connection.name,
		description: connection.summary,
		meta: connectionKindBadge(connection.kind),
		actions: back,
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${namePanel}${details}${remove}</div>`;
}

function connections(data: ServerPageData): Markup {
	if (data.connectionNew) return connectionNew(data);
	if (data.connection) return connectionDetail(data);

	return connectionList(data);
}

function access(data: ServerPageData): Markup {
	const profiles = data.policy.profiles;
	const directoryRoles = Object.values(data.discordDirectories).flatMap((directory) => directory.roles);
	const uniqueRoles = [...new Map(directoryRoles.map((role) => [role.id, role])).values()];
	const allRoles = [
		...uniqueRoles,
		...data.policy.roles
			.filter((role) => !uniqueRoles.some((discord) => discord.id === role.roleId))
			.map((role) => ({ id: role.roleId, name: role.roleName })),
	];

	const roleRows = allRoles.length
		? allRoles.map((role) => {
				const mapping = data.policy.roles.find((entry) => entry.roleId === role.id);
				const overrides = mapping?.overrides ? JSON.stringify(mapping.overrides, null, 2) : "";
				const current = mapping?.profileId ?? "";
				const currentName = profiles.find((profile) => profile.id === current)?.name;

				return h`<div class="mapping"><div class="mapping-top"><input type="hidden" name="rolename:${role.id}" value="${role.name ?? role.id}"><div class="mapping-main"><div class="row-title">${role.name ?? role.id}</div><div class="row-sub">${currentName ? "Mapped to " + currentName : "Blocked by default"}</div></div><div class="mapping-control"><label class="sr-only" for="role-${role.id}">Profile for ${role.name ?? role.id}</label><select class="select" id="role-${role.id}" name="role:${role.id}"><option value="">Blocked</option>${profiles.map((profile) => option(profile.id, profile.name, current === profile.id))}</select></div></div><details class="disclosure"><summary>${icon("chevron-right")} Per-role overrides (JSON)</summary><div class="disclosure-body"><label class="sr-only" for="overrides-${role.id}">Overrides for ${role.name ?? role.id}</label><textarea class="textarea code" id="overrides-${role.id}" name="overrides:${role.id}" placeholder='{"invoke": true}' spellcheck="false">${overrides}</textarea><p class="hint">Applied after the profile. Leave empty to use the profile as-is.</p></div></details></div>`;
			})
		: h`<div class="panel-body">${emptyState({
				icon: "users",
				title: "No Discord roles yet",
				description: "Connect Discord and its roles will appear here, ready to map to a profile.",
				action: h`<a class="btn btn-outline btn-sm" href="${serverHref(data.id, "connections")}">Open connections</a>`,
			})}</div>`;

	const channelRows = data.conversations.length
		? data.conversations.map((conversation) => {
				const override = data.policy.channelOverrides?.[conversation.channelId];
				const value = override ? JSON.stringify(override, null, 2) : "";

				return h`<details class="disclosure"><summary>${icon("chevron-right")} ${conversation.name ?? conversation.channelId}<span class="badge">${providerName(conversation.provider)}</span></summary><div class="disclosure-body"><label class="sr-only" for="channel-${conversation.channelId}">Overrides for ${conversation.name ?? conversation.channelId}</label><textarea class="textarea code" id="channel-${conversation.channelId}" name="channel:${conversation.channelId}" placeholder="Leave empty to inherit role access" spellcheck="false">${value}</textarea><p class="hint">A sparse override applied after the role merge for this conversation.</p></div></details>`;
			})
		: h`<div class="panel-body">${emptyState({ icon: "message", title: "No conversations", description: "Channel overrides appear once a conversation is attached." })}</div>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Access",
		description: "Who may talk to this agent, and what they may ask it to do.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${alert("info", "Whoever connected each Discord guild, and each iMessage connection's owner number, always have full access. Everyone else starts blocked until you map a role to a profile.")}<form method="post" action="${base(data)}/access/save" class="stack"><section class="panel"><div class="panel-head"><div><div class="panel-title">Default access</div><div class="panel-desc">Applied to anyone whose roles are not mapped below.</div></div></div><div class="panel-body"><div class="field field-narrow"><label class="label" for="defaultProfile">Default profile</label><select class="select" id="defaultProfile" name="defaultProfile">${profiles.map((profile) => option(profile.id, profile.name, data.policy.defaultProfileId === profile.id))}</select></div></div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Discord roles</div><div class="panel-desc">One profile per role. Overrides refine it for that role only.</div></div><span class="badge">${allRoles.length}</span></div><div>${roleRows}</div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Conversation overrides</div><div class="panel-desc">Sparse JSON applied after the role merge for one conversation.</div></div><span class="badge">${data.conversations.length}</span></div><div class="panel-body">${channelRows}</div></section><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("check")} Save access</button><span class="hint">Changes apply to the next message.</span></div></form></div>`;
}

function automations(data: ServerPageData): Markup {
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

function oauthCard(data: ServerPageData): Markup {
	if (!data.oauth) return h``;

	const oauth = data.oauth;
	const opencode = oauth.integrationID === "opencode";
	const checkUrl =
		base(data) +
		"/inference/oauth/check?integrationID=" +
		encodeURIComponent(oauth.integrationID) +
		"&attemptID=" +
		encodeURIComponent(oauth.attemptID);

	return panel({
		title: opencode ? "Connect OpenCode Console" : "Finish provider sign-in",
		description: oauth.instructions,
		body: h`<div class="stack-sm"><div class="form-actions"><a class="btn btn-primary" href="${oauth.url}" target="_blank" rel="noreferrer">${icon("external")} ${opencode ? "Open OpenCode Console" : "Open sign-in page"}</a><a class="btn btn-outline" href="${checkUrl}">Check now</a></div>${oauth.mode === "auto" ? h`<p class="hint">This page checks automatically.</p>` : ""}<details class="disclosure"><summary>${icon("chevron-right")} Have a code?</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/oauth/complete" class="form-grid"><input type="hidden" name="integrationID" value="${oauth.integrationID}"><input type="hidden" name="attemptID" value="${oauth.attemptID}"><div class="field"><label class="label" for="oauthCode">Code</label><input class="input" id="oauthCode" name="code" autocomplete="one-time-code"></div><button class="btn btn-outline btn-sm" type="submit">Finish sign-in</button></form></div></details><form method="post" action="${base(data)}/inference/oauth/cancel"><input type="hidden" name="integrationID" value="${oauth.integrationID}"><input type="hidden" name="attemptID" value="${oauth.attemptID}"><button class="btn-link danger" type="submit">Cancel sign-in</button></form></div>`,
	});
}

function inference(data: ServerPageData): Markup {
	const opencode = data.providers.find((provider) => provider.integrationID === "opencode");
	const others = data.providers.filter((provider) => provider.integrationID !== "opencode");

	const consolePanel = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-model">${icon("sparkles")}</span><div><div class="provider-name">OpenCode Console</div><div class="provider-meta">${opencode ? "Connected · inference and remote MCP servers" : "One sign-in for providers and remote MCP"}</div></div></div>${opencode ? badge("Connected", "success", true) : badge("Not connected")}</div><div class="panel-body stack-sm">${opencode ? h`<form method="post" action="${base(data)}/inference/disconnect"><input type="hidden" name="integrationID" value="opencode"><button class="btn btn-outline btn-sm" type="submit">Disconnect</button></form>` : h`<form method="post" action="${base(data)}/inference/oauth/start"><input type="hidden" name="integrationID" value="opencode"><input type="hidden" name="methodID" value="device"><button class="btn btn-primary" type="submit">Connect with OpenCode Console</button></form><p class="hint">Signs in with Console, then loads its inference providers and remote MCP servers.</p>`}</div></section>`;

	const providersPanel = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Providers</div><div class="panel-desc">Everything the agent may use for inference.</div></div><span class="badge">${data.providers.length}</span></div>${others.length ? h`<div class="rows">${others.map((provider) =>
		h`<div class="row"><span class="mark">${icon("key")}</span><div class="row-main"><div class="row-title"><span class="mono">${provider.integrationID}</span><span class="badge">${provider.method}</span></div><div class="row-sub">Credential sealed with the deployment key.</div></div><div class="row-actions"><form method="post" action="${base(data)}/inference/disconnect"><input type="hidden" name="integrationID" value="${provider.integrationID}"><button class="btn-link danger" type="submit">Remove</button></form></div></div>`,
	)}</div>` : h`<div class="panel-body">${emptyState({ icon: "key", title: "No other providers", description: "Connect Console above, or add a provider key below.", action: h`<a class="btn btn-outline btn-sm" href="#another-provider">Add a provider</a>` })}</div>`}</section>`;

	const modelPanel = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Model</div><div class="panel-desc">Chosen per server and passed to the embedded host.</div></div>${data.model ? codeChip(data.model) : badge("Not chosen", "warning")}</div><div class="panel-body"><form method="post" action="${base(data)}/inference/model" class="form-grid"><div class="field"><label class="label" for="model">Model</label>${data.models.length ? h`<select class="select" id="model" name="model">${data.models.map((model) => option(model.id, model.name + " (" + model.id + ")", data.model === model.id))}</select>` : h`<input class="input" id="model" name="model" value="${data.model}" required placeholder="provider/model">`}<p class="hint">The catalogue is populated once a provider is connected.</p></div><button class="btn btn-primary" type="submit">Save model</button></form></div></section>`;

	const another = h`<section class="panel" id="another-provider"><div class="panel-head"><div><div class="panel-title">Connect another provider</div><div class="panel-desc">OAuth or a key, for providers Console does not manage.</div></div></div><div class="panel-body"><details class="disclosure"><summary>${icon("chevron-right")} Connect with OAuth</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/oauth/start" class="form-grid"><div class="form-grid two"><div class="field"><label class="label" for="oauthIntegration">Integration id</label><input class="input" id="oauthIntegration" name="integrationID" placeholder="opencode" required></div><div class="field"><label class="label" for="oauthMethod">Method id</label><input class="input" id="oauthMethod" name="methodID" placeholder="oauth"></div></div><button class="btn btn-outline btn-sm" type="submit">Connect with OAuth</button></form></div></details><details class="disclosure"><summary>${icon("chevron-right")} Connect with an API key</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/connect" class="form-grid"><div class="field"><label class="label" for="integrationID">Integration id</label><input class="input" id="integrationID" name="integrationID" placeholder="opencode" required></div><div class="field"><label class="label" for="key">API key</label><input class="input" id="key" name="key" type="password" required autocomplete="off"></div><button class="btn btn-outline btn-sm" type="submit">Connect with a key</button></form></div></details></div></section>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Inference",
		description: "The model that answers, and the credentials the host may use to reach it.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${oauthCard(data)}<div class="grid-2">${consolePanel}${modelPanel}</div>${providersPanel}${another}</div>`;
}

type McpView = "list" | "connect" | "custom" | "detail";

function humanize(value: string): string {
	const words = value.split(/[-_.]+/).filter(Boolean).map((word) => word.charAt(0).toUpperCase() + word.slice(1));

	return words.join(" ") || value;
}

function mcpStatusBadge(status: string): Markup {
	const value = status.toLowerCase();
	const label =
		value === "needs_auth"
			? "Needs auth"
			: value === "not_connected"
				? "Not connected"
				: value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ");

	if (value === "connected" || value === "ready" || value === "active" || value === "running") {
		return badge(label, "success", true);
	}
	if (value === "pending" || value === "starting" || value === "needs_auth") return badge(label, "warning", true);
	if (value === "failed" || value === "error" || value === "unavailable") return badge(label, "destructive", true);
	if (value === "disabled") return badge(label, "outline");

	return badge(label);
}

function rawKey(link: PublicLink): boolean {
	if (link.prefix !== undefined) return !link.prefix.toLowerCase().startsWith("bearer");

	return link.header !== undefined && link.header.toLowerCase() !== "authorization";
}

function mcpAuthLabel(link: PublicLink): string {
	if (link.credential === "oauth" || link.auth === "oauth") return "OAuth";
	if (link.credential === "token" || link.auth === "token") return "API key";
	if (link.auth === "none") return "No auth";

	return "Automatic";
}

function mcpToolsLabel(link: PublicLink): string {
	const count = link.tools?.length ?? 0;

	return count ? count + " tool" + (count === 1 ? "" : "s") : "Not checked";
}

function mcpSearchForm(action: string, query: string | undefined, placeholder: string): Markup {
	return h`<form class="search-form" method="get" action="${action}" role="search"><span class="search-icon">${icon("search")}</span><input class="input" type="search" name="q" value="${query ?? ""}" placeholder="${placeholder}" aria-label="${placeholder}"></form>`;
}

function mcpToggle(data: ServerPageData, link: PublicLink): Markup {
	const enabled = link.enabled !== false;

	return h`<form class="inline" method="post" action="${base(data)}/mcp/toggle"><input type="hidden" name="id" value="${link.id}"><input type="hidden" name="enabled" value="${enabled ? "false" : "true"}"><button class="switch" type="submit" role="switch" aria-checked="${enabled ? "true" : "false"}" aria-label="${enabled ? "Disable" : "Enable"} ${link.title ?? link.name}"><span class="sr-only">${enabled ? "Disable" : "Enable"}</span></button></form>`;
}

function mcpLinkRow(data: ServerPageData, link: PublicLink): Markup {
	const enabled = link.enabled !== false;
	const host = enabled ? data.mcp.find((entry) => entry.name === link.name) : undefined;

	return h`<div class="row mcp-row"><span class="mark mark-mcp">${brandIcon("mcp")}</span><div class="row-main"><div class="row-title"><span class="truncate">${link.title ?? humanize(link.name)}</span>${enabled ? "" : badge("Disabled")}${link.credential === "oauth" ? badge("OAuth", "info") : ""}${host ? mcpStatusBadge(host.status) : ""}</div><div class="row-sub">${link.description ? link.description + " · " : ""}<span class="mono">${link.url}</span>${host?.error ? " · " + host.error : ""}</div></div><div class="row-meta">${mcpToolsLabel(link)}</div><div class="row-actions"><a class="btn btn-outline btn-sm" href="${base(data)}/mcp/${encodeURIComponent(link.id)}">Open</a>${mcpToggle(data, link)}</div></div>`;
}

function mcpHostRow(entry: McpStatusEntry, consoleConnected: boolean): Markup {
	const fromConsole = entry.integrationID === "opencode" || (entry.integrationID === undefined && consoleConnected);
	const source = fromConsole
		? "From OpenCode Console"
		: entry.integrationID
			? "From " + entry.integrationID
			: "Loaded by the agent";

	return h`<div class="row mcp-row"><span class="mark ${fromConsole ? "mark-model" : "mark-mcp"}">${fromConsole ? icon("sparkles") : brandIcon("mcp")}</span><div class="row-main"><div class="row-title"><span class="truncate">${entry.title ?? humanize(entry.name)}</span>${mcpStatusBadge(entry.status)}</div><div class="row-sub">${source} · <span class="mono">${entry.name}</span>${entry.error ? " · " + entry.error : ""}</div></div></div>`;
}

function mcpList(data: ServerPageData): Markup {
	const query = (data.mcpQuery ?? "").trim().toLowerCase();
	const matches = (...values: ReadonlyArray<string | undefined>): boolean =>
		!query || values.some((value) => (value ?? "").toLowerCase().includes(query));
	const linkedNames = new Set(data.links.filter((link) => link.enabled !== false).map((link) => link.name));
	const consoleConnected = data.providers.some((provider) => provider.integrationID === "opencode");
	const links = data.links.filter((link) => matches(link.title, link.name, link.url, link.description));
	const integrations = data.mcp.filter(
		(entry) =>
			entry.name !== "eryn" &&
			!linkedNames.has(entry.name) &&
			matches(entry.title, entry.name),
	);
	const total = links.length + integrations.length;

	const rows = total
		? h`<div class="rows">${links.map((link) => mcpLinkRow(data, link))}${integrations.map((entry) => mcpHostRow(entry, consoleConnected))}</div>`
		: h`<div class="panel-body">${emptyState({
				icon: "plug",
				title: query ? "No servers match" : "No MCP servers yet",
				description: query
					? "Try another name or URL."
					: "Connect a well-known server or add any remote MCP endpoint. Servers from OpenCode Console appear here automatically.",
				action: h`<a class="btn btn-primary btn-sm" href="${base(data)}/mcp/connect">${icon("plus")} Connect a server</a>`,
			})}</div>`;

	const consoleNote = consoleConnected
		? h`<div class="panel-foot"><span class="hint">Remote MCP servers in your OpenCode Console account are loaded automatically. <a class="btn-link" href="https://opencode.ai/console" target="_blank" rel="noreferrer">Open Console ${icon("external")}</a></span></div>`
		: h`<div class="panel-foot"><span class="hint">Connect OpenCode Console under <a class="btn-link" href="${serverHref(data.id, "inference")}">Inference</a> to load its remote MCP servers automatically.</span></div>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "MCP servers",
		description: "Servers that add tools to the agent.",
		actions: h`${mcpSearchForm(base(data) + "/mcp", data.mcpQuery, "Search servers")}<form class="inline" method="post" action="${base(data)}/mcp/refresh"><button class="btn btn-outline" type="submit">${icon("refresh")} Refresh</button></form><a class="btn btn-primary" href="${base(data)}/mcp/connect">${icon("plus")} Connect</a>`,
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}<section class="panel"><div class="panel-head"><div><div class="panel-title">Servers</div><div class="panel-desc">Remote tools the agent can call. Linked servers open for their tools and settings.</div></div><span class="badge">${total}</span></div>${rows}${consoleNote}</section></div>`;
}

function mcpConnectRow(data: ServerPageData, entry: (typeof MCP_CATALOGUE)[number]): Markup {
	const linked = data.links.find((link) => link.catalogueId === entry.id || link.url.replace(/\/$/, "") === entry.url.replace(/\/$/, ""));
	const hosted = data.mcp.some(
		(server) =>
			server.name === entry.id &&
			!data.links.some((candidate) => candidate.name === server.name && candidate.enabled !== false),
	);
	const connectedBadge = linked
		? linked.enabled === false
			? badge("Disabled")
			: badge("Connected", "success")
		: hosted
			? badge("Connected", "success")
			: "";
	const action = linked
		? h`<a class="btn btn-outline btn-sm" href="${base(data)}/mcp/${encodeURIComponent(linked.id)}">Open</a>`
		: hosted
			? ""
			: entry.auth === "oauth"
				? h`<form method="post" action="${base(data)}/mcp/add"><input type="hidden" name="catalogueId" value="${entry.id}"><input type="hidden" name="authentication" value="oauth"><input type="hidden" name="enabled" value="on"><button class="btn btn-outline btn-sm" type="submit">Sign in</button></form>`
				: h`<a class="btn btn-outline btn-sm" href="${base(data)}/mcp/connect/custom?catalogue=${encodeURIComponent(entry.id)}">Add</a>`;

	return h`<div class="row mcp-row"><span class="mark mark-tone tone-${entry.tone}">${entry.name.charAt(0).toUpperCase()}</span><div class="row-main"><div class="row-title"><span class="truncate">${entry.name}</span>${connectedBadge}</div><div class="row-sub">${entry.description}</div></div><div class="row-actions">${action}</div></div>`;
}

function mcpConnect(data: ServerPageData): Markup {
	const query = (data.mcpQuery ?? "").trim().toLowerCase();
	const entries = MCP_CATALOGUE.filter(
		(entry) => !query || entry.name.toLowerCase().includes(query) || entry.description.toLowerCase().includes(query),
	);
	const rows = entries.length
		? h`<div class="rows">${entries.map((entry) => mcpConnectRow(data, entry))}</div>`
		: h`<div class="panel-body">${emptyState({ icon: "search", title: "No servers match", description: "Add any remote MCP endpoint with a custom server instead." })}</div>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "MCP",
		title: "Connect a server",
		description: "Use a server's tools in OpenCode.",
		actions: h`<a class="btn btn-ghost" href="${base(data)}/mcp">${icon("arrow-right", "flip")} All servers</a>${mcpSearchForm(base(data) + "/mcp/connect", data.mcpQuery, "Search servers")}<a class="btn btn-primary" href="${base(data)}/mcp/connect/custom">${icon("plus")} Custom server</a>`,
	})}${data.error ? alert("destructive", data.error) : ""}<section class="panel"><div class="panel-head"><div><div class="panel-title">Well-known servers</div><div class="panel-desc">Sign in with OAuth or add an API key when the server asks for one.</div></div><span class="badge">${entries.length}</span></div>${rows}</section></div>`;
}

function mcpAuthOptions(selected: string | undefined): Markup {
	const value = selected === "token" || selected === "api" ? "api" : (selected ?? "automatic");
	const options = [
		["automatic", "Automatic"],
		["none", "None"],
		["api", "API key"],
		["oauth", "OAuth sign-in"],
	] as const;

	return h`${options.map(([key, label]) => option(key, label, value === key))}`;
}

function mcpCustom(data: ServerPageData): Markup {
	const entry = catalogueEntry(data.mcpCatalogue);
	const auth = entry?.auth;
	const title = entry ? "Add " + entry.name : "Add a custom server";
	const keyOpen = auth === "token";

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "MCP",
		title,
		description: entry?.description ?? "Point the agent at any remote MCP endpoint.",
		actions: h`<a class="btn btn-ghost" href="${base(data)}/mcp/connect">${icon("arrow-right", "flip")} Connect a server</a>`,
	})}${data.error ? alert("destructive", data.error) : ""}<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark ${entry ? "mark-tone tone-" + entry.tone : "mark-mcp"}">${entry ? entry.name.charAt(0).toUpperCase() : brandIcon("mcp")}</span><div><div class="provider-name">${entry?.name ?? "Custom server"}</div><div class="provider-meta">${entry?.url ?? "A remote MCP endpoint"}</div></div></div></div><div class="panel-body"><form method="post" action="${base(data)}/mcp/add" class="form-grid">${entry ? h`<input type="hidden" name="catalogueId" value="${entry.id}"><input type="hidden" name="description" value="${entry.description}">` : ""}<div class="field"><label class="label" for="mcpUrl">URL</label><input class="input" id="mcpUrl" name="url" type="url" placeholder="https://mcp.example.com/mcp" value="${entry?.url ?? ""}" required${entry ? raw(" readonly") : ""}></div><div class="form-grid two"><div class="field"><label class="label" for="mcpName">Name <span class="muted">Optional</span></label><input class="input" id="mcpName" name="name" placeholder="Docs search" value="${entry?.name ?? ""}" autocomplete="off"></div><div class="field"><label class="label" for="mcpSlug">Slug <span class="muted">Optional</span></label><input class="input" id="mcpSlug" name="slug" placeholder="docs_search" value="${entry?.id ?? ""}" autocomplete="off"><p class="hint">The prefix on this server's tools.</p></div></div><div class="field field-narrow"><label class="label" for="mcpAuth">Authentication</label><select class="select" id="mcpAuth" name="authentication">${mcpAuthOptions(auth)}</select></div><details class="disclosure"${keyOpen ? raw(" open") : ""}><summary>${icon("chevron-right")} API key</summary><div class="disclosure-body"><div class="field"><label class="label" for="mcpToken">API key</label><input class="input" id="mcpToken" name="token" type="password" autocomplete="off" placeholder="Paste the key"></div><div class="form-grid two"><div class="field"><label class="label" for="mcpHeader">Header name</label><input class="input" id="mcpHeader" name="header" value="Authorization" autocomplete="off"></div><div class="field"><label class="label" for="mcpSendAs">Send key as</label><select class="select" id="mcpSendAs" name="sendAs"><option value="bearer">Bearer token</option><option value="raw">Raw header value</option></select></div></div></div></details><details class="disclosure"><summary>${icon("chevron-right")} OAuth</summary><div class="disclosure-body"><div class="field"><label class="label" for="mcpScope">Scopes <span class="muted">Optional</span></label><input class="input" id="mcpScope" name="scope" placeholder="Server default" value="${entry?.scope ?? ""}"><p class="hint">Leave empty to request the server's default scopes.</p></div></div></details><div class="field field-narrow"><label class="label" for="mcpElicitation">Approvals</label><select class="select" id="mcpElicitation" name="elicitation"><option value="chat">In this chat</option><option value="browser">Browser</option><option value="agent">Agent</option><option value="off">Off</option></select></div><label class="check"><input type="hidden" name="enabled" value="off"><input type="checkbox" name="enabled" value="on" checked> Enabled for the agent</label><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Add server</button><a class="btn btn-ghost" href="${base(data)}/mcp/connect">Cancel</a></div></form></div></section></div>`;
}

function toolRows(link: PublicLink, tools: PublicLink["tools"]): Markup {
	const items = tools ?? [];

	if (items.length === 0) {
		return h`<div class="panel-body">${emptyState({ icon: "plug", title: "No tools listed", description: "Run Test server to ask it what it offers." })}</div>`;
	}

	return h`<div class="rows">${items.map(
		(tool) =>
			h`<div class="row"><div class="row-main"><div class="row-title"><span class="truncate">${tool.title ?? tool.name}</span>${tool.readOnly ? badge("Read-only", "success") : ""}${tool.destructive ? badge("Destructive", "destructive") : ""}</div><div class="row-sub">${tool.description ?? "No description."}</div><div class="row-sub"><span class="mono">${link.name}_${tool.name}</span></div></div></div>`,
	)}</div>`;
}

function mcpDetail(data: ServerPageData): Markup {
	const detail = data.mcpDetail;

	if (!detail) {
		return h`${emptyState({ icon: "plug", title: "Server not found", description: "It may have been removed." })}`;
	}

	const link = detail.link;
	const probe = detail.probe;
	const enabled = link.enabled !== false;
	const host = enabled ? data.mcp.find((entry) => entry.name === link.name) : undefined;
	const tools = probe.ok ? probe.tools : link.tools;
	const credential = link.credential ?? "none";
	const usesOAuth = link.auth === "oauth" || credential === "oauth";
	const usesToken = link.auth === "token" || credential === "token";

	const keyForm = h`<details class="disclosure"${credential === "token" ? "" : raw(" open")}><summary>${icon("chevron-right")} ${credential === "token" ? "Replace API key" : "Add API key"}</summary><div class="disclosure-body"><form method="post" action="${base(data)}/mcp/token" class="form-grid"><input type="hidden" name="id" value="${link.id}"><div class="field"><label class="label" for="mcpToken">API key</label><input class="input" id="mcpToken" name="token" type="password" autocomplete="off" required></div><div class="form-grid two"><div class="field"><label class="label" for="mcpHeader">Header name</label><input class="input" id="mcpHeader" name="header" value="${link.header ?? "Authorization"}" autocomplete="off"></div><div class="field"><label class="label" for="mcpSendAs">Send key as</label><select class="select" id="mcpSendAs" name="sendAs">${option("bearer", "Bearer token", !rawKey(link))}${option("raw", "Raw header value", rawKey(link))}</select></div></div><button class="btn btn-outline btn-sm" type="submit">Save key</button></form></div></details>`;

	const disconnect = h`<form method="post" action="${base(data)}/mcp/disconnect"><input type="hidden" name="id" value="${link.id}"><button class="btn-link danger" type="submit">Disconnect</button></form>`;

	const credentials = usesOAuth
		? h`<div class="stack-sm"><p class="hint">${credential === "oauth" ? "Signed in with OAuth. The access token is refreshed automatically." : "No OAuth token is stored. Reconnect to authorise this server again."}</p><div class="form-actions"><form method="post" action="${base(data)}/mcp/reconnect"><input type="hidden" name="id" value="${link.id}"><button class="btn btn-outline btn-sm" type="submit">Reconnect</button></form>${credential === "oauth" ? disconnect : ""}</div></div>`
		: usesToken
			? h`<div class="stack-sm"><p class="hint">${credential === "token" ? h`The API key travels in <span class="mono">${link.header ?? "Authorization"}</span>.` : "No API key is stored."}</p>${keyForm}${credential === "token" ? disconnect : ""}</div>`
			: h`<p class="hint">This server does not use credentials.</p>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "MCP",
		title: link.title ?? humanize(link.name),
		description: link.description ?? link.url,
		meta: h`${enabled ? badge("Enabled", "success") : badge("Disabled")}${badge(mcpAuthLabel(link), "outline")}${host ? mcpStatusBadge(host.status) : ""}`,
		actions: h`<a class="btn btn-ghost" href="${base(data)}/mcp">${icon("arrow-right", "flip")} All servers</a><form class="inline" method="post" action="${base(data)}/mcp/test"><input type="hidden" name="id" value="${link.id}"><button class="btn btn-outline" type="submit">${icon("refresh")} Test server</button></form>`,
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${probe.ok ? "" : alert("destructive", probe.error ?? "The server did not answer. Showing the last tools it listed.")}<section class="panel"><div class="panel-head"><div><div class="panel-title">Tools</div><div class="panel-desc">What this server exposes to the agent.</div></div><span class="badge">${tools?.length ?? 0}</span></div>${toolRows(link, tools)}</section><div class="split"><section class="panel"><div class="panel-head"><div><div class="panel-title">Server</div><div class="panel-desc">The name and description shown in the console.</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/mcp/update" class="form-grid"><input type="hidden" name="id" value="${link.id}"><div class="field"><label class="label" for="mcpName">Name</label><input class="input" id="mcpName" name="name" value="${link.title ?? humanize(link.name)}" autocomplete="off"></div><div class="field"><label class="label" for="mcpDescription">Description</label><input class="input" id="mcpDescription" name="description" value="${link.description ?? ""}" autocomplete="off"></div><div class="field"><label class="label" for="mcpElicitation">Approvals</label><select class="select" id="mcpElicitation" name="elicitation">${option("chat", "In this chat", link.elicitation === "chat" || !link.elicitation)}${option("browser", "Browser", link.elicitation === "browser")}${option("agent", "Agent", link.elicitation === "agent")}${option("off", "Off", link.elicitation === "off")}</select></div><label class="check"><input type="hidden" name="enabled" value="off"><input type="checkbox" name="enabled" value="on"${enabled ? raw(" checked") : ""}> Enabled for the agent</label><div class="form-actions"><button class="btn btn-primary" type="submit">Save changes</button></div></form></div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Sign-in</div><div class="panel-desc">How calls to this server are authenticated.</div></div><span class="badge">${mcpAuthLabel(link)}</span></div><div class="panel-body">${credentials}</div></section></div><section class="panel"><div class="panel-head"><div><div class="panel-title">Connection</div><div class="panel-desc">Stable identifiers for this server.</div></div></div><div class="rows"><div class="row"><span class="mark">${icon("globe")}</span><div class="row-main"><div class="row-title">URL</div><div class="row-sub"><span class="mono">${link.url}</span></div></div></div><div class="row"><span class="mark">${icon("code")}</span><div class="row-main"><div class="row-title">Tool prefix</div><div class="row-sub"><span class="mono">${link.name}_</span></div></div></div>${link.scope ? h`<div class="row"><span class="mark">${icon("shield")}</span><div class="row-main"><div class="row-title">Scopes</div><div class="row-sub"><span class="mono">${link.scope}</span></div></div></div>` : ""}<div class="row"><span class="mark">${icon("clock")}</span><div class="row-main"><div class="row-title">Last checked</div><div class="row-sub">${link.checkedAt ? new Date(link.checkedAt).toISOString() : "Never"}</div></div></div>${host ? h`<div class="row"><span class="mark">${icon("plug")}</span><div class="row-main"><div class="row-title">Agent</div><div class="row-sub">${host.error ?? "Loaded by the embedded host."}</div></div>${mcpStatusBadge(host.status)}</div>` : ""}</div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Remove</div><div class="panel-desc">Deleting revokes the credentials and removes the tools immediately.</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/mcp/remove"><input type="hidden" name="id" value="${link.id}"><button class="btn btn-danger" type="submit">${icon("trash")} Delete server</button></form></div></section></div>`;
}

function mcp(data: ServerPageData): Markup {
	const view: McpView = data.mcpView ?? "list";

	if (view === "connect") return mcpConnect(data);
	if (view === "custom") return mcpCustom(data);
	if (view === "detail") return mcpDetail(data);

	return mcpList(data);
}

function configuration(data: ServerPageData): Markup {
	const plugins = data.configuration.plugins;
	const rows = plugins.length
		? h`<div class="rows">${plugins.map(
				(plugin) =>
					h`<div class="row"><span class="mark">${icon(plugin.spec.startsWith("https://") ? "link" : "puzzle")}</span><div class="row-main"><div class="row-title"><span class="truncate">${plugin.spec}</span>${plugin.hasOptions ? badge("Options") : ""}</div><div class="row-sub">${plugin.spec.startsWith("https://") ? "Loaded from a URL" : "Installed from npm"}</div></div><div class="row-actions"><form method="post" action="${base(data)}/configuration/plugin/remove"><input type="hidden" name="key" value="${plugin.key}"><button class="btn-link danger" type="submit">Remove</button></form></div></div>`,
			)}</div>`
		: h`<div class="panel-body">${emptyState({
				icon: "puzzle",
				title: "No plugins",
				description: "Add an npm package or an HTTPS URL. The source is listed in the config and loaded when the agent restarts.",
			})}</div>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Configuration",
		description: "The OpenCode config behind this agent, validated before it is saved.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${alert(
		"info",
		"Eryn manages inference credentials, MCP links, permissions, and workspace files from their own sections. Everything else belongs in this document.",
	)}<section class="panel"><div class="panel-head"><div><div class="panel-title">OpenCode config</div><div class="panel-desc">JSONC is accepted. The document is checked against OpenCode's schema, then the agent restarts.</div></div><span class="code-chip">.eryn/opencode.jsonc</span></div><div class="panel-body"><form method="post" action="${base(data)}/configuration/save" class="form-grid"><div class="field"><label class="sr-only" for="config">OpenCode config</label><textarea class="textarea code config-editor" id="config" name="config" spellcheck="false" required>${data.configuration.raw}</textarea><p class="hint">Saving rebuilds the host. A turn in flight is interrupted.</p></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("check")} Save config</button></div></form></div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Plugins</div><div class="panel-desc">Entries in the config's <code>plugins</code> array. Use an npm package name or an HTTPS URL.</div></div><span class="badge">${plugins.length}</span></div>${rows}<div class="panel-body"><form method="post" action="${base(data)}/configuration/plugin/add" class="form-grid"><div class="field"><label class="label" for="pluginSpec">Plugin source</label><input class="input" id="pluginSpec" name="spec" placeholder="@acme/opencode-plugin or https://example.com/plugin.js" required autocomplete="off" spellcheck="false"><p class="hint">The source is added to the config and the agent restarts.</p></div><div class="form-actions"><button class="btn btn-outline" type="submit">${icon("plus")} Add plugin</button></div></form></div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Reload</div><div class="panel-desc">Rebuild the host from the files currently on disk without changing the config.</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/configuration/reload"><button class="btn btn-outline" type="submit">${icon("refresh")} Reload agent</button></form></div></section></div>`;
}

function settings(data: ServerPageData): Markup {
	const general = panel({
		title: "General",
		description: "The name shown throughout the console.",
		body: h`<form method="post" action="${base(data)}/rename" class="form-grid"><div class="field"><label class="label" for="name">Server name</label><input class="input" id="name" name="name" value="${data.name}" required maxlength="80"></div><div class="form-actions"><button class="btn btn-primary" type="submit">Save name</button></div></form>`,
	});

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
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${general}${details}${files}</div>`;
}

const RENDERERS: Record<ServerSection, (data: ServerPageData) => Markup> = {
	overview,
	connections,
	access,
	automations,
	inference,
	mcp,
	configuration,
	settings,
};

export function serverPage(data: ServerPageData): Response {
	const oauthCheckUrl = data.oauth
		? base(data) +
			"/inference/oauth/check?integrationID=" +
			encodeURIComponent(data.oauth.integrationID) +
			"&attemptID=" +
			encodeURIComponent(data.oauth.attemptID)
		: undefined;

	const sectionTitle =
		data.section === "mcp" && data.mcpDetail
			? (data.mcpDetail.link.title ?? humanize(data.mcpDetail.link.name))
			: sectionLabel(data.section);

	return appShell({
		title: data.section === "overview" ? data.name : data.name + " · " + sectionTitle,
		email: data.email,
		server: { id: data.id, name: data.name },
		section: data.section,
		content: RENDERERS[data.section](data),
		refresh: data.oauth ? 5 : undefined,
		refreshUrl: data.oauth ? oauthCheckUrl : undefined,
	});
}
