/** The connections section: the list, the add flow, and each connection's detail page. */

import type { ConnectionScope } from "../../core/schema.ts";
import { authorizeUrl } from "../../discord/oauth.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import type { ConnectionView } from "../../server/do.ts";
import type { Conversation } from "../../server/models.ts";
import { alert, badge, backLink, emptyState } from "../components.ts";
import { brandIcon, icon } from "../icons.ts";
import type { BrandName } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option, serverHref } from "../pages.ts";
import { roleMappingForm } from "./members.ts";
import { conversationRules } from "./roles.ts";
import { base, masthead, panel, providerBadge, providerMark, providerName } from "./shared.ts";
import type { ActionInput, ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

function connectionKindBadge(kind: ConnectionView["kind"]): Markup {
	if (kind === "discord") return badge("Discord", "info");
	if (kind === "imessage") return badge("iMessage", "success");
	if (kind === "webhook") return badge("Webhook", "warning");

	return badge("MCP trigger", "brand");
}

function connectionBrand(kind: ConnectionView["kind"]): BrandName {
	return kind;
}

function connectionMark(kind: ConnectionView["kind"]): Markup {
	return h`<span class="mark mark-${kind}">${brandIcon(connectionBrand(kind))}</span>`;
}

function connectionKindLabel(kind: ConnectionView["kind"]): string {
	return kind === "discord" ? "Discord" : kind === "imessage" ? "iMessage" : kind === "webhook" ? "Webhook" : "MCP trigger";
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

/** The role a membership gives its holder, as a name. */
function roleName(data: ServerPageData, roleId: string | undefined): string {
	return data.policy.roles.find((role) => role.id === roleId)?.name ?? "No role";
}

function defaultRoleName(data: ServerPageData): string {
	return roleName(data, data.policy.defaultRoleId);
}

/** The owner's membership role, for a trigger that speaks as them. */
function ownerRoleName(data: ServerPageData, connection: ConnectionView): string {
	return roleName(
		data,
		data.policy.members.find((member) => member.userId === connection.ownerUserId)?.roleId,
	);
}

/** The Discord roles mapped for one guild, as "Discord role → Eryn role" pairs. */
function discordMappings(data: ServerPageData, connection: ConnectionView): readonly string[] {
	const guildId = connection.discord?.guildId;

	if (!guildId) return [];
	const prefix = "discord-role:" + guildId + ":";
	const names = new Map(
		(data.discordDirectories[connection.id]?.roles ?? []).map((role) => [role.id, role.name ?? role.id]),
	);

	return data.policy.assignments
		.filter((assignment) => assignment.subject.startsWith(prefix))
		.map((assignment) => {
			const roleId = assignment.subject.slice(prefix.length);
			const discordRole = names.get(roleId) ?? assignment.label ?? roleId;

			return discordRole + " → " + roleName(data, assignment.roleId);
		});
}

/** Who may talk through a connection, in one line. */
function accessSummary(data: ServerPageData, connection: ConnectionView): string {
	const owner = ownerName(data, connection);

	if (connection.scope === "personal") return "Personal · only " + owner;
	if (connection.trigger) return "Speaks as " + owner;
	if (connection.kind === "imessage") {
		return "Members' linked numbers · everyone else: " + defaultRoleName(data);
	}

	const mappings = discordMappings(data, connection);
	const fallback = "everyone else: " + defaultRoleName(data);

	return mappings.length ? mappings.join(", ") + " · " + fallback : "Members only · " + fallback;
}

/** Only an admin, or the person who added a personal connection, may change it. */
function canChange(data: ServerPageData, connection: ConnectionView): boolean {
	return data.viewer.admin || connection.ownerUserId === data.viewer.userId;
}

function detailPath(data: ServerPageData, connection: ConnectionView): string {
	return base(data) + "/connections/" + encodeURIComponent(connection.id);
}

function connectionList(data: ServerPageData): Markup {
	const rows = data.connections.length
		? h`<section class="panel"><div class="rows">${data.connections.map(
				(connection) =>
					h`<div class="row connection-row">${connectionMark(connection.kind)}<div class="row-main"><div class="row-title"><span class="truncate">${connection.name}</span>${connectionKindBadge(connection.kind)}${scopeBadge(connection.scope)}</div><div class="row-sub">${connectionKindLabel(connection.kind)} · ${connection.summary}</div><div class="row-sub">${accessSummary(data, connection)}</div></div><div class="row-actions"><a class="btn btn-outline btn-sm" href="${detailPath(data, connection)}">Open</a></div></div>`,
			)}</div></section>`
		: emptyState({
				icon: "link",
				title: "No connections yet",
				description: "Add one to give the agent somewhere to talk.",
			});

	return h`<div class="page-enter stack">${masthead({
		title: "Connections",
		description: "Where this agent can be reached: Discord, iMessage, MCP triggers and webhooks.",
		actions: h`<a class="btn btn-primary" href="${base(data)}/connections/new">${icon("plus")} Add connection</a>`,
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${rows}</div>`;
}

/** One connection type on the add page. The whole row is the link. */
function connectionTypeRow(input: {
	href: string;
	kind: ConnectionView["kind"];
	name: string;
	description: string;
}): Markup {
	return h`<a class="row row-link connection-row" href="${input.href}"><span class="mark mark-${input.kind}">${brandIcon(connectionBrand(input.kind))}</span><span class="row-main"><span class="row-title"><span class="truncate">${input.name}</span></span><span class="row-sub">${input.description}</span></span>${icon("arrow-right", "row-arrow")}</a>`;
}

/** The create form shared by MCP triggers and webhooks. */
function triggerForm(data: ServerPageData, kind: "mcp" | "webhook"): Markup {
	if (data.conversations.length === 0) {
		return h`<section class="panel"><div class="panel-body">${emptyState({ icon: "message", title: "Connect a conversation first", description: "A trigger prompts an existing conversation. Add a Discord channel or iMessage number first." })}</div></section>`;
	}

	const label = connectionKindLabel(kind);
	const meta = kind === "webhook" ? "A secret URL anything can POST to" : "An MCP endpoint for another agent";
	const hint = kind === "webhook"
		? "Webhooks are shared. Each POST starts a turn in this conversation that speaks as you, with your role. The body is the prompt: plain text, or JSON with a text field."
		: "MCP triggers are shared. Another agent connects to the URL as an MCP server and its prompts speak as you, with your role.";

	return h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-${kind}">${brandIcon(kind)}</span><div><div class="provider-name">${label}</div><div class="provider-meta">${meta}</div></div></div>${scopeBadge("shared")}</div><div class="panel-body"><form method="post" action="${base(data)}/connections/trigger/add" class="form-grid"><input type="hidden" name="kind" value="${kind}"><div class="form-grid two"><div class="field"><label class="label" for="triggerName">Name</label><input class="input" id="triggerName" name="name" placeholder="${kind === "webhook" ? "GitHub issues" : "Laptop"}" required maxlength="80" autocomplete="off"></div><div class="field"><label class="label" for="triggerChannel">Conversation</label><select class="select" id="triggerChannel" name="channelId" required>${data.conversations.map((conversation) => option(conversation.channelId, (conversation.name ?? conversation.channelId) + " · " + providerName(conversation.provider)))}</select></div></div><p class="hint">${hint} Anyone with the URL can use it.</p><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Create ${kind === "webhook" ? "webhook" : "MCP trigger"}</button></div></form></div></section>`;
}

/** The Shared or Personal choice, fixed to Personal for a member who is not an admin. */
function scopeChoice(data: ServerPageData): Markup {
	if (!data.viewer.admin) {
		return h`<div class="field"><div class="label">Who is it for?</div><label class="check"><input type="radio" name="scope" value="personal" checked> Personal — only you, through the identities linked to your account.</label><label class="check"><input type="radio" value="shared" disabled> Shared — added by an admin for the whole server.</label><p class="hint">Only an admin can add a shared connection, so this one is yours.</p></div>`;
	}

	return h`<div class="field"><div class="label">Who is it for?</div><label class="check"><input type="radio" name="scope" value="shared" checked> Shared — the server's connection; its Who can talk here settings decide who may talk.</label><label class="check"><input type="radio" name="scope" value="personal"> Personal — only you, through the identities linked to your account.</label></div>`;
}

function identityHint(): Markup {
	return h`<p class="hint">People are recognised through the identities linked to their accounts. Link yours at <a href="/console/account">your account</a>.</p>`;
}

function connectionNew(data: ServerPageData): Markup {
	const type = data.connectionType;
	const back = backLink(base(data) + "/connections", "Connections");
	let body: Markup;

	if (type === "discord") {
		body = data.viewer.admin
			? h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-discord">${brandIcon("discord")}</span><div><div class="provider-name">Discord</div><div class="provider-meta">Add a server you manage</div></div></div></div><div class="panel-body stack-sm"><p class="hint">Discord connections are shared for now: they serve the whole server, and its Who can talk here settings decide who may talk. Discord shows only the servers you can manage.</p><form method="post" action="${base(data)}/connections/discord"><button class="btn btn-primary btn-block" type="submit">Connect Discord</button></form></div></section>`
			: h`<section class="panel"><div class="panel-body">${emptyState({
					icon: "shield",
					title: "Discord is shared",
					description: "A Discord server serves the whole team, so an admin connects it. You can add a personal iMessage number instead.",
					action: h`<a class="btn btn-outline btn-sm" href="${base(data)}/connections/new">Choose another type</a>`,
				})}</div></section>`;
	} else if (type === "imessage") {
		body = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-imessage">${brandIcon("imessage")}</span><div><div class="provider-name">iMessage</div><div class="provider-meta">A SendBlue account and number</div></div></div></div><div class="panel-body"><form method="post" action="${base(data)}/connections/imessage/add" class="form-grid"><div class="field"><label class="label" for="imessageName">Name</label><input class="input" id="imessageName" name="name" placeholder="Personal iMessage" autocomplete="off"></div>${scopeChoice(data)}<div class="field"><label class="label" for="apiKeyId">SendBlue API key id</label><input class="input" id="apiKeyId" name="apiKeyId" required autocomplete="off"></div><div class="field"><label class="label" for="apiSecret">SendBlue API secret</label><input class="input" id="apiSecret" name="apiSecret" type="password" required autocomplete="off"></div><div class="field"><label class="label" for="fromNumber">SendBlue number</label><input class="input" id="fromNumber" name="fromNumber" placeholder="+15551234567" required></div>${identityHint()}<p class="hint">The webhook URL is shown after the connection is created.</p><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Add iMessage</button></div></form></div></section>`;
	} else if (type === "mcp" || type === "webhook") {
		body = triggerForm(data, type);
	} else {
		const discordNote = data.viewer.admin
			? ""
			: h`<div class="panel-body"><p class="hint">Discord servers are shared, so an admin adds them.</p></div>`;
		body = h`<section class="panel"><div class="rows">${data.viewer.admin ? connectionTypeRow({ href: base(data) + "/connections/new?type=discord", kind: "discord", name: "Discord", description: "A server the bot can see. Shared with the team." }) : ""}${connectionTypeRow({ href: base(data) + "/connections/new?type=imessage", kind: "imessage", name: "iMessage", description: "A SendBlue account and number." })}${connectionTypeRow({ href: base(data) + "/connections/new?type=mcp", kind: "mcp", name: "MCP trigger", description: "An MCP server URL that lets another agent prompt a conversation." })}${connectionTypeRow({ href: base(data) + "/connections/new?type=webhook", kind: "webhook", name: "Webhook", description: "A secret URL that starts a turn whenever something POSTs to it." })}</div>${discordNote}</section>`;
	}

	return h`<div class="page-enter stack">${masthead({
		title: type === "discord" ? "Add Discord" : type === "imessage" ? "Add iMessage" : type === "mcp" ? "Add MCP trigger" : type === "webhook" ? "Add webhook" : "Add connection",
		description: type ? "Configure the new connection before it starts receiving." : "Choose what to connect to this server.",
		back,
	})}${data.error ? alert("destructive", data.error) : ""}${body}</div>`;
}

/** The scope select and owner line, admin-only, shared by Discord and iMessage. */
function scopeSettings(data: ServerPageData, connection: ConnectionView, owner: string): Markup {
	const form = data.viewer.admin && !connection.trigger
		? h`<form method="post" action="${base(data)}/connections/scope" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="field field-narrow"><label class="label" for="connectionScope">Scope</label><select class="select" id="connectionScope" name="scope">${option("shared", "Shared", connection.scope === "shared")}${option("personal", "Personal", connection.scope === "personal")}</select><p class="hint">Shared: the server's connection, governed by Who can talk here. Personal: only the owner's linked identities are heard.</p></div><div class="form-actions"><button class="btn btn-outline btn-sm" type="submit">Save scope</button></div></form>`
		: "";

	return h`${form}<p class="hint">Added by ${owner}.</p>`;
}

/** The access card: who may talk through this connection, and the per-guild role mapping. */
function accessCard(data: ServerPageData, connection: ConnectionView, returnTo: string): Markup {
	const owner = ownerName(data, connection);
	const sharedSettings = scopeSettings(data, connection, owner);
	let body: Markup;

	if (connection.kind === "discord") {
		const mapping = connection.scope === "shared" ? roleMappingForm(data, connection, returnTo) : h``;
		const who = connection.scope === "personal"
			? h`<p class="hint">Only the Discord account linked to ${owner} is heard.</p>`
			: h`<p class="hint">Members always speak with their own role. Everyone else gets ${defaultRoleName(data)} — change it in <a href="${serverHref(data.id, "permissions")}">Permissions</a>.</p>`;

		body = h`<div class="stack-sm">${mapping}${who}${sharedSettings}</div>`;
	} else if (connection.kind === "imessage") {
		const who = connection.scope === "personal"
			? h`<p class="hint">Only the numbers linked to ${owner} reach this number.</p>`
			: h`<p class="hint">Members reach this number from the numbers linked on their <a href="/console/account">Account page</a>; anyone else gets ${defaultRoleName(data)} (<a href="${serverHref(data.id, "permissions")}">Permissions</a>).</p>`;

		body = h`<div class="stack-sm">${who}${sharedSettings}</div>`;
	} else {
		const conversation = data.conversations.find((entry) => entry.channelId === connection.trigger?.channelId);
		const target = conversation?.name ?? connection.trigger?.channelName ?? connection.trigger?.channelId ?? "the conversation";

		body = h`<div class="stack-sm"><p class="hint">Anyone with the URL can ${connection.kind === "webhook" ? "POST to" : "prompt"} ${target}, and it speaks as ${owner} with their role (${ownerRoleName(data, connection)}).</p></div>`;
	}

	return panel({
		title: "Who can talk here",
		description: "The rules that decide who may reach the agent through this connection.",
		body,
	});
}

/** The conversations that belong to one connection. */
function conversationsFor(data: ServerPageData, connection: ConnectionView): readonly Conversation[] {
	if (connection.kind === "discord") {
		return data.conversations.filter(
			(conversation) =>
				conversation.provider === "discord" &&
				(conversation.connectionId === connection.id ||
					(!conversation.connectionId && connection.id === "legacy-discord")),
		);
	}

	if (connection.kind === "imessage") {
		const only = data.connections.filter((entry) => entry.kind === "imessage").length === 1;

		return data.conversations.filter(
			(conversation) =>
				conversation.provider === "imessage" &&
				(conversation.connectionId === connection.id || (!conversation.connectionId && only)),
		);
	}

	const channelId = connection.trigger?.channelId;

	return channelId ? data.conversations.filter((conversation) => conversation.channelId === channelId) : [];
}

function conversationRow(data: ServerPageData, conversation: Conversation, returnTo: string, trailing: Markup = h``): Markup {
	return h`<div class="row">${providerMark(conversation.provider)}<div class="row-main"><div class="row-title"><span class="truncate">${conversation.name ?? conversation.channelId}</span>${providerBadge(conversation.provider)}</div><div class="row-sub"><span class="mono">${conversation.channelId}</span>${conversation.sessionID ? " · session ready" : ""}</div>${conversationRules(data, conversation, returnTo)}</div><div class="row-actions">${trailing}</div></div>`;
}

/** The Conversations card: each conversation owns its per-conversation rules. */
function conversationsCard(data: ServerPageData, connection: ConnectionView, returnTo: string): Markup {
	const items = conversationsFor(data, connection);
	const rows = items.length
		? h`<div class="rows">${items.map((conversation) =>
				conversationRow(
					data,
					conversation,
					returnTo,
					connection.kind === "discord" && data.viewer.admin
						? h`<form method="post" action="${base(data)}/connections/detach"><input type="hidden" name="channelId" value="${conversation.channelId}"><button class="btn-link danger" type="submit">Disconnect</button></form>`
						: h``,
				),
			)}</div>`
		: "";
	const empties: Record<ConnectionView["kind"], Markup> = {
		discord: h`<div class="panel-body">${emptyState({ icon: "message", title: "No conversations yet", description: "Connect a Discord channel to give the agent a place to talk in this server." })}</div>`,
		imessage: h`<div class="panel-body">${emptyState({ icon: "message", title: "No conversations yet", description: "Conversations appear here when someone texts this number." })}</div>`,
		mcp: h`<div class="panel-body">${emptyState({ icon: "message", title: "No target conversation", description: "The conversation this MCP trigger points at may have been removed." })}</div>`,
		webhook: h`<div class="panel-body">${emptyState({ icon: "message", title: "No target conversation", description: "The conversation this webhook points at may have been removed." })}</div>`,
	};
	const directory = data.discordDirectories[connection.id] ?? { channels: [], roles: [] };
	const attach = connection.kind === "discord" && data.viewer.admin
		? directory.channels.length
			? h`<div class="panel-body"><form method="post" action="${base(data)}/connections/attach" class="form-grid"><input type="hidden" name="connectionId" value="${connection.id}"><div class="form-grid two"><div class="field"><label class="label" for="discordChannel">Discord channel</label><select class="select" id="discordChannel" name="channelId" required>${directory.channels.map((channel) => option(channel.id, "#" + (channel.name ?? channel.id)))}</select></div><div class="field"><label class="label" for="discordChannelName">Name</label><input class="input" id="discordChannelName" name="name" placeholder="Optional"></div></div><div class="form-actions"><button class="btn btn-outline" type="submit">Add conversation</button></div></form></div>`
			: h`<div class="panel-body"><p class="hint">No text channels are visible. Grant the bot permission to view channels.</p></div>`
		: "";

	return panel({
		title: "Conversations",
		description: connection.kind === "discord"
			? "Each Discord channel becomes its own conversation and OpenCode project."
			: connection.kind === "imessage"
				? "Threads that reach this number, each with its own rules."
				: "The conversation this URL prompts.",
		action: badge(String(items.length)),
		body: h`${items.length ? rows : empties[connection.kind]}${attach}`,
	});
}

/** The name form, shared by Discord and iMessage settings. */
function nameForm(data: ServerPageData, connection: ConnectionView, editable: boolean): Markup {
	if (!editable) return h`<p class="hint">The owner, or an admin, can rename this connection.</p>`;
	if (connection.id.startsWith("legacy-")) return h``;

	return h`<form method="post" action="${base(data)}/connections/rename" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="field field-narrow"><label class="label" for="connectionName">Name</label><input class="input" id="connectionName" name="name" value="${connection.name}" required maxlength="80"></div><div class="form-actions"><button class="btn btn-primary" type="submit">Save name</button></div></form>`;
}

/** Provider settings: reconnect and permissions, SendBlue credentials, or the trigger's URL. */
function settingsCard(data: ServerPageData, connection: ConnectionView, editable: boolean, owner: string): Markup {
	if (connection.kind === "discord") {
		const guildId = connection.discord?.guildId ?? "";
		const admin = data.viewer.admin;

		return panel({
			title: "Settings",
			description: "The Discord server behind this connection.",
			action: admin ? h`<a class="btn btn-outline btn-sm" href="/install?guild=${guildId}">Grant permissions</a>` : h``,
			body: h`<div class="stack-sm">${nameForm(data, connection, editable)}${admin ? h`<p class="hint">Reconnect to choose a different server or refresh this connection's installer.</p><form method="post" action="${base(data)}/connections/discord"><button class="btn btn-outline" type="submit">Reconnect Discord</button></form>` : h`<p class="hint">An admin can reconnect Discord.</p>`}</div>`,
		});
	}

	if (connection.kind === "imessage") {
		const number = connection.imessage?.fromNumber ?? "";
		const webhook = connection.imessage?.webhookUrl;

		if (!editable) {
			return panel({
				title: "Settings",
				description: "The SendBlue number behind this connection.",
				body: h`<div class="stack-sm"><p class="hint">The owner, or an admin, can change this number. People are recognised through the identities linked to their accounts.</p>${webhook ? h`<div class="field"><div class="label">Webhook URL</div><span class="code-block">${webhook}</span><p class="hint">Paste this into SendBlue's receive webhook.</p></div>` : ""}</div>`,
			});
		}

		return panel({
			title: "Settings",
			description: "The SendBlue number behind this connection.",
			body: h`<div class="stack-sm">${nameForm(data, connection, editable)}<form method="post" action="${base(data)}/connections/imessage/update" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="field"><label class="label" for="apiKeyId">SendBlue API key id</label><input class="input" id="apiKeyId" name="apiKeyId" placeholder="Leave blank to keep the current key" autocomplete="off"></div><div class="field"><label class="label" for="apiSecret">SendBlue API secret</label><input class="input" id="apiSecret" name="apiSecret" type="password" placeholder="Leave blank to keep the current secret" autocomplete="off"></div><div class="field"><label class="label" for="fromNumber">SendBlue number</label><input class="input" id="fromNumber" name="fromNumber" value="${number}" required></div>${identityHint()}<div class="form-actions"><button class="btn btn-primary" type="submit">Save settings</button></div></form>${webhook ? h`<div class="field" style="margin-top:14px"><div class="label">Webhook URL</div><span class="code-block">${webhook}</span><p class="hint">Paste this into SendBlue's receive webhook.</p></div>` : ""}</div>`,
		});
	}

	const trigger = connection.trigger;
	const label = connectionKindLabel(connection.kind);

	if (!editable) {
		return panel({
			title: "Settings",
			description: "The conversation this " + label + " reaches.",
			body: h`<div class="stack-sm"><p class="hint">The URL is shown to its creator and to admins. Anyone with it can prompt the conversation, and it speaks as ${owner} with their role.</p></div>`,
		});
	}

	const url = trigger?.url ?? "";
	const urlField = connection.kind === "webhook"
		? h`<div class="field" style="margin-top:14px"><label class="label" for="triggerUrl">Webhook URL</label><input class="input mono" id="triggerUrl" value="${url}" readonly spellcheck="false"><p class="hint">POST plain text, or JSON with a <code>text</code> field, to start a turn. It answers 202 straight away; the agent replies in the conversation if it needs to. Anyone with the URL can use it, so treat it like a password.</p><pre class="pre">curl -X POST -H 'content-type: application/json' \\\n  -d '{"text":"Summarise the latest deploy"}' \\\n  '${url}'</pre></div>`
		: h`<div class="field" style="margin-top:14px"><label class="label" for="triggerUrl">MCP URL</label><input class="input mono" id="triggerUrl" value="${url}" readonly spellcheck="false"><p class="hint">Add this to another agent as a remote MCP server. Anyone with it can prompt this conversation, and it speaks as ${owner} with their role. Treat it like a password.</p></div>`;

	return panel({
		title: "Settings",
		description: "The conversation this " + label + " reaches.",
		body: h`<div class="stack-sm"><form method="post" action="${base(data)}/connections/trigger/update" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="form-grid two"><div class="field"><label class="label" for="triggerName">Name</label><input class="input" id="triggerName" name="name" value="${connection.name}" required maxlength="80"></div><div class="field"><label class="label" for="triggerChannel">Conversation</label><select class="select" id="triggerChannel" name="channelId" required>${data.conversations.map((conversation) => option(conversation.channelId, (conversation.name ?? conversation.channelId) + " · " + providerName(conversation.provider), conversation.channelId === trigger?.channelId))}</select></div></div><div class="form-actions"><button class="btn btn-primary" type="submit">Save</button></div></form>${urlField}</div>`,
	});
}

function connectionDetail(data: ServerPageData): Markup {
	const connection = data.connection;

	if (!connection) return h`${emptyState({ icon: "link", title: "Connection not found", description: "It may have been removed." })}`;
	const back = backLink(base(data) + "/connections", "Connections");
	const editable = canChange(data, connection);
	const owner = ownerName(data, connection);
	const returnTo = detailPath(data, connection);
	let removeLabel = "Remove connection";

	if (connection.trigger) removeLabel = "Remove " + connectionKindLabel(connection.kind);

	const remove = editable
		? h`<section class="panel card-danger"><div class="panel-head"><div><div class="panel-title">Danger zone</div><div class="panel-desc">${connection.kind === "discord" ? "Detaches every conversation in this server and unroutes its messages." : connection.kind === "imessage" ? "Stops this number from reaching the agent. The SendBlue account is not changed." : "Revokes the URL immediately."}</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/connections/remove"><input type="hidden" name="id" value="${connection.id}"><button class="btn btn-danger" type="submit">${icon("trash")} ${removeLabel}</button></form></div></section>`
		: h``;

	return h`<div class="page-enter stack">${masthead({
		title: connection.name,
		description: connection.summary,
		meta: h`${connectionKindBadge(connection.kind)}${scopeBadge(connection.scope)}`,
		back,
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${accessCard(data, connection, returnTo)}${conversationsCard(data, connection, returnTo)}${settingsCard(data, connection, editable, owner)}${remove}</div>`;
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
		const kind = field(fields, "kind") === "webhook" ? "webhook" : "mcp";
		const name = required({ fields }, "name", "Give it a name.");
		const trigger = await fromWorker(env, origin).server(id).addTrigger(name, required({ fields }, "channelId", "Choose a conversation."), user.id, kind);

		return {
			ok: kind === "webhook" ? "Webhook created." : "MCP trigger created.",
			redirect: base({ id } as ServerPageData) + "/connections/" + encodeURIComponent(trigger.id),
		};
	},
	"connections/trigger/remove": async (input) => {
		const connection = await ownedConnection(input);

		await fromWorker(input.env, input.origin).server(input.id).removeConnection(connection.id);

		return { ok: "Trigger removed." };
	},
	"connections/trigger/update": async (input) => {
		const connection = await ownedConnection(input);
		const name = required(input, "name", "Give it a name.");

		await fromWorker(input.env, input.origin).server(input.id).updateTrigger(
			connection.id,
			name,
			required(input, "channelId", "Choose a conversation."),
		);

		return { ok: "Saved." };
	},
	"connections/attach": async ({ env, id, origin, fields, access }) => {
		if (!access.admin) throw botError("Only an admin can add a conversation.");

		await fromWorker(env, origin).server(id).attach(
			field(fields, "connectionId"),
			field(fields, "channelId"),
			field(fields, "name") || undefined,
		);

		return { ok: "Conversation connected." };
	},
	"connections/detach": async ({ env, id, origin, fields, access }) => {
		if (!access.admin) throw botError("Only an admin can disconnect a conversation.");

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