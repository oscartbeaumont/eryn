/** The connections section: the list, the new-connection flow, and each detail page. */

import type { ConnectionView } from "../../server/do.ts";
import { authorizeUrl } from "../../discord/oauth.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { alert, badge, backLink, emptyState } from "../components.ts";
import { brandIcon, icon } from "../icons.ts";
import type { BrandName } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option } from "../pages.ts";
import { base, masthead, panel, providerBadge, providerMark, providerName } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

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
	const back = backLink(base(data) + "/connections", "All connections");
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
		back,
	})}${data.error ? alert("destructive", data.error) : ""}${body}</div>`;
}

function connectionDetail(data: ServerPageData): Markup {
	const connection = data.connection;

	if (!connection) return h`${emptyState({ icon: "link", title: "Connection not found", description: "It may have been removed." })}`;
	const back = backLink(base(data) + "/connections", "All connections");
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
		back,
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${namePanel}${details}${remove}</div>`;
}

export function connections(data: ServerPageData): Markup {
	if (data.connectionNew) return connectionNew(data);
	if (data.connection) return connectionDetail(data);

	return connectionList(data);
}

export async function load({ target, status, options }: SectionScope): Promise<SectionData> {
	const [conversations, discordDirectories, current] = await Promise.all([
		target.conversations(),
		target.discordDirectories().catch(() => ({})),
		status,
	]);
	const connection = options.connectionId
		? current.connections.find((entry) => entry.id === options.connectionId)
		: undefined;

	return {
		conversations,
		discordDirectories,
		connection,
		missing: Boolean(options.connectionId && !connection),
	};
}

export const actions: ActionMap = {
	"connections/trigger/add": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).addTrigger(field(fields, "name"), field(fields, "channelId"));

		return { ok: "Trigger created." };
	},
	"connections/trigger/remove": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).removeConnection(field(fields, "id"));

		return { ok: "Trigger removed." };
	},
	"connections/trigger/update": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).updateTrigger(
			field(fields, "id"),
			field(fields, "name"),
			field(fields, "channelId"),
		);

		return { ok: "Trigger updated." };
	},
	"connections/attach": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).attach(
			field(fields, "connectionId"),
			field(fields, "channelId"),
			field(fields, "name") || undefined,
		);

		return { ok: "Conversation connected." };
	},
	"connections/detach": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).detach(field(fields, "channelId"));

		return { ok: "Conversation disconnected." };
	},
	"connections/rename": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).renameConnection(field(fields, "id"), field(fields, "name"));

		return { ok: "Connection renamed." };
	},
	"connections/remove": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).removeConnection(field(fields, "id"));

		return { ok: "Connection removed." };
	},
	"connections/imessage/add": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).addImessageConnection({
			name: field(fields, "name") || undefined,
			apiKeyId: field(fields, "apiKeyId"),
			apiSecret: field(fields, "apiSecret"),
			fromNumber: field(fields, "fromNumber"),
			ownerNumber: field(fields, "ownerNumber") || undefined,
		});

		return { ok: "iMessage connected." };
	},
	"connections/imessage/update": async ({ env, id, origin, fields }) => {
		await fromWorker(env, origin).server(id).updateImessageConnection(field(fields, "id"), {
			name: field(fields, "name") || undefined,
			apiKeyId: field(fields, "apiKeyId") || undefined,
			apiSecret: field(fields, "apiSecret") || undefined,
			fromNumber: field(fields, "fromNumber") || undefined,
			ownerNumber: field(fields, "ownerNumber") || undefined,
		});

		return { ok: "iMessage settings saved." };
	},
	"connections/discord": async ({ env, id, origin, user }) => ({ external: await authorizeUrl(env, origin, id, user.id) }),
};

/** Personal actions a non-admin member may run. Each handler checks the poster owns what it changes. */
export const memberActions: ReadonlySet<string> = new Set<string>();
