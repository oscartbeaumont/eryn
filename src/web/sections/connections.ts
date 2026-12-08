/** The connections section: the list, the new-connection flow, and each detail page. */

import type { ConnectionScope } from "../../core/schema.ts";
import { authorizeUrl } from "../../discord/oauth.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import type { ConnectionView } from "../../server/do.ts";
import { alert, badge, backLink, emptyState } from "../components.ts";
import { brandIcon, icon } from "../icons.ts";
import type { BrandName } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option } from "../pages.ts";
import { base, masthead, panel, providerBadge, providerMark, providerName } from "./shared.ts";
import type { ActionInput, ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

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

/** Shared connections belong to the server; personal ones belong to the person who added them. */
function scopeBadge(scope: ConnectionScope): Markup {
	return scope === "personal" ? badge("Personal", "info") : badge("Shared", "outline");
}

/** The console user behind a connection, by email when the policy knows it. */
function ownerName(data: ServerPageData, connection: ConnectionView): string {
	const email = data.policy.members.find((member) => member.userId === connection.ownerUserId)?.email;
	const label = email ?? connection.ownerUserId;

	return connection.ownerUserId === data.viewer.userId ? label + " (you)" : label;
}

/** Only an admin, or the person who added a personal connection, may change it. */
function canChange(data: ServerPageData, connection: ConnectionView): boolean {
	return data.viewer.admin || connection.ownerUserId === data.viewer.userId;
}

function connectionList(data: ServerPageData): Markup {
	const rows = data.connections.length
		? h`<div class="rows">${data.connections.map(
				(connection) =>
					h`<div class="row connection-row">${connectionMark(connection.kind)}<div class="row-main"><div class="row-title"><span class="truncate">${connection.name}</span>${connectionKindBadge(connection.kind)}${scopeBadge(connection.scope)}</div><div class="row-sub">${connectionKindLabel(connection.kind)} · ${connection.summary}</div></div><div class="row-actions"><a class="btn btn-outline btn-sm" href="${base(data)}/connections/${encodeURIComponent(connection.id)}">Configure</a></div></div>`,
			)}</div>`
		: h`<div class="panel-body">${emptyState({
				icon: "link",
				title: "No connections yet",
				description: "Add a Discord guild, an iMessage number, or an MCP URL to give the agent somewhere to talk.",
				action: h`<a class="btn btn-primary btn-sm" href="${base(data)}/connections/new">${icon("plus")} Add connection</a>`,
			})}</div>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Channels",
		description: "Discord, iMessage, and MCP URLs that can reach this agent. Shared connections belong to the server; personal ones belong to you.",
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

/** The Shared or Personal choice, fixed to Personal for a member who is not an admin. */
function scopeChoice(data: ServerPageData): Markup {
	if (!data.viewer.admin) {
		return h`<div class="field"><div class="label">Who is it for?</div><label class="check"><input type="radio" name="scope" value="personal" checked> Personal — only you, through the identities linked to your account.</label><label class="check"><input type="radio" value="shared" disabled> Shared — added by an admin for the whole server.</label><p class="hint">Only an admin can add a shared connection, so this one is yours.</p></div>`;
	}

	return h`<div class="field"><div class="label">Who is it for?</div><label class="check"><input type="radio" name="scope" value="shared" checked> Shared — the server's connection; the Access rules decide who may talk.</label><label class="check"><input type="radio" name="scope" value="personal"> Personal — only you, through the identities linked to your account.</label></div>`;
}

function identityHint(): Markup {
	return h`<p class="hint">People are recognised through the identities linked to their accounts. Link yours at <a href="/console/account">your account</a>.</p>`;
}

function connectionNew(data: ServerPageData): Markup {
	const type = data.connectionType;
	const back = backLink(base(data) + "/connections", "All channels");
	let body: Markup;

	if (type === "discord") {
		body = data.viewer.admin
			? h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-discord">${brandIcon("discord")}</span><div><div class="provider-name">Discord</div><div class="provider-meta">Add a guild you manage</div></div></div></div><div class="panel-body stack-sm"><p class="hint">Discord connections are shared for now: they serve the whole server, and the Access rules decide who may talk. Discord shows only the servers you can manage.</p><form method="post" action="${base(data)}/connections/discord"><button class="btn btn-primary btn-block" type="submit">Connect Discord</button></form></div></section>`
			: h`<section class="panel"><div class="panel-body">${emptyState({
					icon: "shield",
					title: "Discord is shared",
					description: "A Discord guild serves the whole server, so an admin connects it. You can add a personal iMessage number or MCP URL instead.",
					action: h`<a class="btn btn-outline btn-sm" href="${base(data)}/connections/new">Choose another type</a>`,
				})}</div></section>`;
	} else if (type === "imessage") {
		body = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-imessage">${brandIcon("imessage")}</span><div><div class="provider-name">iMessage</div><div class="provider-meta">A SendBlue account and number</div></div></div></div><div class="panel-body"><form method="post" action="${base(data)}/connections/imessage/add" class="form-grid"><div class="field"><label class="label" for="imessageName">Name</label><input class="input" id="imessageName" name="name" placeholder="Personal iMessage" autocomplete="off"></div>${scopeChoice(data)}<div class="field"><label class="label" for="apiKeyId">SendBlue API key id</label><input class="input" id="apiKeyId" name="apiKeyId" required autocomplete="off"></div><div class="field"><label class="label" for="apiSecret">SendBlue API secret</label><input class="input" id="apiSecret" name="apiSecret" type="password" required autocomplete="off"></div><div class="field"><label class="label" for="fromNumber">SendBlue number</label><input class="input" id="fromNumber" name="fromNumber" placeholder="+15551234567" required></div>${identityHint()}<p class="hint">The webhook URL is shown after the connection is created.</p><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Add iMessage</button></div></form></div></section>`;
	} else if (type === "mcp") {
		body = data.conversations.length === 0
			? h`<section class="panel"><div class="panel-body">${emptyState({ icon: "message", title: "Attach a conversation first", description: "An MCP URL targets an existing conversation. Add a Discord channel or iMessage number first." })}</div></section>`
			: h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-mcp">${brandIcon("mcp")}</span><div><div class="provider-name">MCP URL</div><div class="provider-meta">A bearer URL for another agent</div></div></div>${scopeBadge("shared")}</div><div class="panel-body"><form method="post" action="${base(data)}/connections/trigger/add" class="form-grid"><div class="form-grid two"><div class="field"><label class="label" for="triggerName">Name</label><input class="input" id="triggerName" name="name" placeholder="Laptop" required maxlength="80" autocomplete="off"></div><div class="field"><label class="label" for="triggerChannel">Conversation</label><select class="select" id="triggerChannel" name="channelId" required>${data.conversations.map((conversation) => option(conversation.channelId, (conversation.name ?? conversation.channelId) + " · " + providerName(conversation.provider)))}</select></div></div><p class="hint">MCP prompt URLs are shared. The URL speaks as the person who created it, with this conversation's rules, and anyone with it can prompt the conversation.</p><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Create MCP URL</button></div></form></div></section>`;
	} else {
		const discordNote = data.viewer.admin
			? ""
			: h`<div class="panel-body"><p class="hint">Discord guilds are shared, so an admin adds them. You can add a personal iMessage number or MCP URL.</p></div>`;
		body = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Connection types</div><div class="panel-desc">Choose what this server should be reachable through.</div></div></div><div class="rows">${data.viewer.admin ? connectionTypeRow({ href: base(data) + "/connections/new?type=discord", brand: "discord", kind: "discord", name: "Discord", description: "Connect a guild the bot can see. Shared with the server.", action: "Add" }) : ""}${connectionTypeRow({ href: base(data) + "/connections/new?type=imessage", brand: "imessage", kind: "imessage", name: "iMessage", description: "Connect a SendBlue account and number.", action: "Add" })}${connectionTypeRow({ href: base(data) + "/connections/new?type=mcp", brand: "mcp", kind: "mcp", name: "MCP URL", description: "Let another agent prompt a conversation as you.", action: "Add" })}</div>${discordNote}</section>`;
	}

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Channels",
		title: type === "discord" ? "Add Discord" : type === "imessage" ? "Add iMessage" : type === "mcp" ? "Add MCP URL" : "Add connection",
		description: type ? "Configure the new connection before it starts receiving." : "Choose what to connect to this server.",
		back,
	})}${data.error ? alert("destructive", data.error) : ""}${body}</div>`;
}

function connectionDetail(data: ServerPageData): Markup {
	const connection = data.connection;

	if (!connection) return h`${emptyState({ icon: "link", title: "Connection not found", description: "It may have been removed." })}`;
	const back = backLink(base(data) + "/connections", "All channels");
	const editable = canChange(data, connection);
	const owner = ownerName(data, connection);
	const namePanel = connection.id.startsWith("legacy-") || !editable
		? h``
		: panel({
				title: "Name",
				description: "How this connection is labelled in the console.",
				body: h`<form method="post" action="${base(data)}/connections/rename" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="field field-narrow"><label class="label" for="connectionName">Name</label><input class="input" id="connectionName" name="name" value="${connection.name}" required maxlength="80"></div><div class="form-actions"><button class="btn btn-primary" type="submit">Save name</button></div></form>`,
			});
	const scopeToggle = data.viewer.admin && connection.kind !== "mcp"
		? h`<div class="panel-body"><form method="post" action="${base(data)}/connections/scope" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="field field-narrow"><label class="label" for="connectionScope">Scope</label><select class="select" id="connectionScope" name="scope">${option("shared", "Shared", connection.scope === "shared")}${option("personal", "Personal", connection.scope === "personal")}</select><p class="hint">Shared: the server's connection, governed by the Access rules. Personal: only the owner's linked identities are heard.</p></div><div class="form-actions"><button class="btn btn-outline btn-sm" type="submit">Save scope</button></div></form></div>`
		: "";
	const ownership = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Ownership</div><div class="panel-desc">${connection.scope === "personal" ? "A personal connection only answers the owner's linked identities." : "A shared connection belongs to the server; the Access rules decide who may talk."}</div></div>${scopeBadge(connection.scope)}</div><div class="rows"><div class="row"><span class="mark">${icon("users")}</span><div class="row-main"><div class="row-title">Added by</div><div class="row-sub">${owner}</div></div></div></div>${scopeToggle}</section>`;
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
					h`<div class="row">${providerMark("discord")}<div class="row-main"><div class="row-title"><span class="truncate">${conversation.name ?? conversation.channelId}</span>${providerBadge("discord")}</div><div class="row-sub"><span class="mono">${conversation.channelId}</span>${conversation.sessionID ? " · session ready" : ""}</div></div>${data.viewer.admin ? h`<div class="row-actions"><form method="post" action="${base(data)}/connections/detach"><input type="hidden" name="channelId" value="${conversation.channelId}"><button class="btn-link danger" type="submit">Disconnect</button></form></div>` : ""}</div>`,
				)}</div>`
			: h`<div class="panel-body">${emptyState({ icon: "message", title: "No channels attached", description: "Connect a text channel to give the agent a conversation in this guild." })}</div>`;
		const attach = data.viewer.admin
			? directory.channels.length
				? h`<div class="panel-body"><form method="post" action="${base(data)}/connections/attach" class="form-grid"><input type="hidden" name="connectionId" value="${connection.id}"><div class="form-grid two"><div class="field"><label class="label" for="discordChannel">Channel</label><select class="select" id="discordChannel" name="channelId" required>${directory.channels.map((channel) => option(channel.id, "#" + (channel.name ?? channel.id)))}</select></div><div class="field"><label class="label" for="discordChannelName">Name</label><input class="input" id="discordChannelName" name="name" placeholder="Optional"></div></div><div class="form-actions"><button class="btn btn-outline" type="submit">Connect channel</button></div></form></div>`
				: h`<div class="panel-body"><p class="hint">No text channels are visible. Grant the bot permission to view channels.</p></div>`
			: h`<div class="panel-body"><p class="hint">An admin attaches channels to this guild.</p></div>`;
		details = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-discord">${brandIcon("discord")}</span><div><div class="provider-name">${connection.discord?.guildName ?? connection.discord?.guildId ?? "Discord"}</div><div class="provider-meta">Guild ${connection.discord?.guildId ?? ""}</div></div></div>${data.viewer.admin ? h`<a class="btn btn-outline btn-sm" href="/install?guild=${connection.discord?.guildId ?? ""}">Grant permissions</a>` : ""}</div>${data.viewer.admin ? h`<div class="panel-body stack-sm"><p class="hint">Reconnect to choose a different guild or refresh this connection's installer.</p><form method="post" action="${base(data)}/connections/discord"><button class="btn btn-outline" type="submit">Reconnect Discord</button></form></div>` : ""}</section><section class="panel"><div class="panel-head"><div><div class="panel-title">Channels</div><div class="panel-desc">Each channel becomes its own conversation and OpenCode project.</div></div><span class="badge">${channels.length}</span></div>${channelRows}${attach}</section>`;
	} else if (connection.kind === "imessage") {
		details = editable
			? h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-imessage">${brandIcon("imessage")}</span><div><div class="provider-name">${connection.imessage?.fromNumber}</div><div class="provider-meta">SendBlue account</div></div></div>${scopeBadge(connection.scope)}</div><div class="panel-body"><form method="post" action="${base(data)}/connections/imessage/update" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="field"><label class="label" for="apiKeyId">SendBlue API key id</label><input class="input" id="apiKeyId" name="apiKeyId" placeholder="Leave blank to keep the current key" autocomplete="off"></div><div class="field"><label class="label" for="apiSecret">SendBlue API secret</label><input class="input" id="apiSecret" name="apiSecret" type="password" placeholder="Leave blank to keep the current secret" autocomplete="off"></div><div class="field"><label class="label" for="fromNumber">SendBlue number</label><input class="input" id="fromNumber" name="fromNumber" value="${connection.imessage?.fromNumber ?? ""}" required></div>${identityHint()}${connection.scope === "personal" ? h`<p class="hint">Only your linked identities reach this number.</p>` : ""}<div class="form-actions"><button class="btn btn-primary" type="submit">Save settings</button></div></form>${connection.imessage?.webhookUrl ? h`<div class="field" style="margin-top:14px"><div class="label">Webhook URL</div><span class="code-block">${connection.imessage.webhookUrl}</span><p class="hint">Paste this into SendBlue's receive webhook.</p></div>` : ""}</div></section>`
			: h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-imessage">${brandIcon("imessage")}</span><div><div class="provider-name">${connection.imessage?.fromNumber}</div><div class="provider-meta">SendBlue account</div></div></div>${scopeBadge(connection.scope)}</div><div class="panel-body"><p class="hint">The owner, or an admin, can change this number. People are recognised through the identities linked to their accounts.</p></div></section>`;
	} else {
		const trigger = connection.trigger;
		details = editable
			? h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-mcp">${brandIcon("mcp")}</span><div><div class="provider-name">MCP URL</div><div class="provider-meta">Prompts ${trigger?.channelName ?? trigger?.channelId ?? ""}</div></div></div>${scopeBadge("shared")}</div><div class="panel-body"><form method="post" action="${base(data)}/connections/trigger/update" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="form-grid two"><div class="field"><label class="label" for="triggerName">Name</label><input class="input" id="triggerName" name="name" value="${connection.name}" required maxlength="80"></div><div class="field"><label class="label" for="triggerChannel">Conversation</label><select class="select" id="triggerChannel" name="channelId" required>${data.conversations.map((conversation) => option(conversation.channelId, (conversation.name ?? conversation.channelId) + " · " + providerName(conversation.provider), conversation.channelId === trigger?.channelId))}</select></div></div><div class="form-actions"><button class="btn btn-primary" type="submit">Save trigger</button></div></form><div class="field" style="margin-top:14px"><div class="label">MCP URL</div><label class="sr-only" for="triggerUrl">MCP URL</label><input class="input mono" id="triggerUrl" value="${trigger?.url ?? ""}" readonly spellcheck="false"><p class="hint">A bearer URL: anyone with it can prompt this conversation, and it speaks as ${owner}. Treat it like a password.</p></div></div></section>`
			: h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-mcp">${brandIcon("mcp")}</span><div><div class="provider-name">MCP URL</div><div class="provider-meta">Prompts ${trigger?.channelName ?? trigger?.channelId ?? ""}</div></div></div>${scopeBadge("shared")}</div><div class="panel-body"><p class="hint">The URL is shown to its creator and to admins. Anyone with it can prompt the conversation, and it speaks as ${owner}.</p></div></section>`;
		removeLabel = "Remove MCP URL";
	}

	const remove = editable
		? h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Remove</div><div class="panel-desc">${connection.kind === "discord" ? "Detaches every channel in this guild and unroutes its messages." : connection.kind === "imessage" ? "Stops this number from reaching the agent. The SendBlue account is not changed." : "Revokes the URL immediately."}</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/connections/remove"><input type="hidden" name="id" value="${connection.id}"><button class="btn btn-danger" type="submit">${icon("trash")} ${removeLabel}</button></form></div></section>`
		: h``;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Channel",
		title: connection.name,
		description: connection.summary,
		meta: h`${connectionKindBadge(connection.kind)}${scopeBadge(connection.scope)}`,
		back,
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${namePanel}${ownership}${details}${remove}</div>`;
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

function scopeOf(value: string, fallback: ConnectionScope): ConnectionScope {
	return value === "shared" || value === "personal" ? value : fallback;
}

/** Load a connection and refuse a change the poster may not make. */
async function ownedConnection(input: ActionInput): Promise<ConnectionView> {
	const target = fromWorker(input.env, input.origin).server(input.id);
	const connection = await target.connectionView(field(input.fields, "id"));

	if (!connection) throw botError("That connection does not exist.");
	if (!input.access.admin && connection.ownerUserId !== input.user.id) {
		throw botError("You can only change a connection you added.");
	}

	return connection;
}

function required(input: { readonly fields: Record<string, string> }, name: string, message: string): string {
	const value = field(input.fields, name).trim();

	if (!value) throw botError(message);

	return value;
}

export const actions: ActionMap = {
	"connections/trigger/add": async ({ env, id, origin, fields, user }) => {
		const name = required({ fields }, "name", "Give the MCP URL a name.");

		await fromWorker(env, origin).server(id).addTrigger(name, required({ fields }, "channelId", "Choose a conversation."), user.id);

		return { ok: "MCP URL created." };
	},
	"connections/trigger/remove": async (input) => {
		const connection = await ownedConnection(input);

		await fromWorker(input.env, input.origin).server(input.id).removeConnection(connection.id);

		return { ok: "MCP URL removed." };
	},
	"connections/trigger/update": async (input) => {
		const connection = await ownedConnection(input);
		const name = required(input, "name", "Give the MCP URL a name.");

		await fromWorker(input.env, input.origin).server(input.id).updateTrigger(
			connection.id,
			name,
			required(input, "channelId", "Choose a conversation."),
		);

		return { ok: "MCP URL updated." };
	},
	"connections/attach": async ({ env, id, origin, fields, access }) => {
		if (!access.admin) throw botError("Only an admin can attach a channel.");

		await fromWorker(env, origin).server(id).attach(
			field(fields, "connectionId"),
			field(fields, "channelId"),
			field(fields, "name") || undefined,
		);

		return { ok: "Conversation connected." };
	},
	"connections/detach": async ({ env, id, origin, fields, access }) => {
		if (!access.admin) throw botError("Only an admin can detach a channel.");

		await fromWorker(env, origin).server(id).detach(field(fields, "channelId"));

		return { ok: "Conversation disconnected." };
	},
	"connections/rename": async (input) => {
		const connection = await ownedConnection(input);

		await fromWorker(input.env, input.origin).server(input.id).renameConnection(
			connection.id,
			required(input, "name", "Give the connection a name."),
		);

		return { ok: "Connection renamed." };
	},
	"connections/remove": async (input) => {
		const connection = await ownedConnection(input);

		await fromWorker(input.env, input.origin).server(input.id).removeConnection(connection.id);

		return { ok: "Connection removed." };
	},
	"connections/scope": async ({ env, id, origin, fields, access }) => {
		if (!access.admin) throw botError("Only an admin can change a connection's scope.");

		await fromWorker(env, origin).server(id).setConnectionScope(field(fields, "id"), scopeOf(field(fields, "scope"), "shared"));

		return { ok: "Connection scope saved." };
	},
	"connections/imessage/add": async ({ env, id, origin, fields, user, access }) => {
		const apiKeyId = required({ fields }, "apiKeyId", "Add the SendBlue API key id.");
		const apiSecret = required({ fields }, "apiSecret", "Add the SendBlue API secret.");
		const fromNumber = required({ fields }, "fromNumber", "Add the SendBlue number.");
		const scope = access.admin ? scopeOf(field(fields, "scope"), "shared") : "personal";

		await fromWorker(env, origin).server(id).addImessageConnection({
			name: field(fields, "name") || undefined,
			apiKeyId,
			apiSecret,
			fromNumber,
			ownerUserId: user.id,
			scope,
		});

		return { ok: "iMessage connected." };
	},
	"connections/imessage/update": async (input) => {
		const connection = await ownedConnection(input);

		await fromWorker(input.env, input.origin).server(input.id).updateImessageConnection(connection.id, {
			name: field(input.fields, "name") || undefined,
			apiKeyId: field(input.fields, "apiKeyId") || undefined,
			apiSecret: field(input.fields, "apiSecret") || undefined,
			fromNumber: field(input.fields, "fromNumber") || undefined,
		});

		return { ok: "iMessage settings saved." };
	},
	"connections/discord": async ({ env, id, origin, user, access }) => {
		if (!access.admin) throw botError("Only an admin can connect a Discord server.");

		return { external: await authorizeUrl(env, origin, id, user.id) };
	},
};

/** Personal actions a non-admin member may run. Each handler checks the poster owns what it changes. */
export const memberActions: ReadonlySet<string> = new Set<string>([
	"connections/imessage/add",
	"connections/imessage/update",
	"connections/rename",
	"connections/remove",
	"connections/trigger/add",
	"connections/trigger/remove",
	"connections/trigger/update",
]);
