/** The connections section: the list, the add flow, and each connection's detail page. */

import type { ConnectionScope } from "../../core/schema.ts";
import { asRoleId } from "../../core/schema.ts";
import { authorizeUrl } from "../../discord/oauth.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import type { ConnectionView } from "../../server/do.ts";
import type { Conversation } from "../../server/models.ts";
import { alert, badge, card, emptyState } from "../components.ts";
import { brandIcon, icon } from "../icons.ts";
import type { BrandName } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option, serverHref } from "../pages.ts";
import { publicId } from "../slug.ts";
import { ruleEditor, ruleList, roleOptions, rulesOf } from "./rules.ts";
import { base, detailShell, masthead, panel, providerBadge, providerMark, providerName } from "./shared.ts";
import type { ActionInput, ActionMap, SectionData, SectionRequest, SectionScope, ServerPageData } from "./shared.ts";

function connectionKindBadge(kind: ConnectionView["kind"]): Markup {
	if (kind === "discord") return badge("Discord", "discord");
	if (kind === "imessage") return badge("iMessage", "success");
	if (kind === "webhook") return badge("Webhook", "warning");

	return badge("MCP trigger", "brand");
}

function connectionMark(kind: ConnectionView["kind"]): BrandName {
	return kind;
}

/** The Discord guild's logo when it has one, otherwise the kind's mark. */
function connectionIcon(data: ServerPageData, connection: ConnectionView, extraClass = ""): Markup {
	const guildId = connection.discord?.guildId;
	const iconHash = connection.discord?.guildIcon;
	const extra = extraClass ? " " + extraClass : "";

	if (guildId && iconHash) {
		return h`<span class="mark mark-discord guild-mark${extra}" aria-hidden="true"><img class="guild-logo" src="https://cdn.discordapp.com/icons/${guildId}/${iconHash}.png?size=64" alt="" width="30" height="30" loading="lazy"></span>`;
	}

	return h`<span class="mark mark-${connection.kind}${extra}">${brandIcon(connectionMark(connection.kind))}</span>`;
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

/** A shared connection's fallback role, falling back to the server default when it sets none. */
function fallbackRoleName(data: ServerPageData, connection: ConnectionView): string {
	return connection.fallbackRoleId ? roleName(data, connection.fallbackRoleId) : defaultRoleName(data);
}

/** Who may talk through a connection, in one line. */
function accessSummary(data: ServerPageData, connection: ConnectionView): string {
	const owner = ownerName(data, connection);

	if (connection.scope === "personal") return "Only " + owner;
	if (connection.trigger) return "Speaks as " + owner;
	if (connection.kind === "imessage") {
		return "Members' linked numbers · everyone else: " + fallbackRoleName(data, connection);
	}

	const mapped = connection.discord?.roleMappings.length ?? 0;
	const roles = mapped === 0 ? "No role mappings" : mapped + " role mapping" + (mapped === 1 ? "" : "s");

	return roles + " · @everyone: " + fallbackRoleName(data, connection);
}

/** A short line for the connection list, without repeating the title. */
function connectionSubtitle(data: ServerPageData, connection: ConnectionView): string {
	const kind = connectionKindLabel(connection.kind);

	if (connection.trigger) return kind + " · " + connection.summary;

	return kind + " · " + accessSummary(data, connection);
}

/** Only an admin, or the person who added a personal connection, may change it. */
function canChange(data: ServerPageData, connection: ConnectionView): boolean {
	return data.viewer.admin || connection.ownerUserId === data.viewer.userId;
}

function detailPath(data: ServerPageData, connection: ConnectionView): string {
	return base(data) + "/connections/" + encodeURIComponent(publicId(connection.id));
}

/** The connection's name, with a Discord note beside it when it has one. */
function connectionTitle(connection: ConnectionView): Markup {
	if (connection.kind !== "discord") return h`<span class="truncate">${connection.name}</span>`;
	const note = connection.discord?.note;
	const name = connection.discord?.guildName ?? connection.name;

	return h`<span class="truncate">${name}</span>${note ? h`<span class="row-note-italic">(${note})</span>` : ""}`;
}

function connectionList(data: ServerPageData): Markup {
	const rows = data.connections.length
		? h`<section class="panel"><div class="rows">${data.connections.map(
				(connection) =>
					h`<a class="row row-link connection-row" href="${detailPath(data, connection)}">${connectionIcon(data, connection)}<div class="row-main"><div class="row-title">${connectionTitle(connection)}${connectionKindBadge(connection.kind)}${scopeBadge(connection.scope)}</div><div class="row-sub">${connectionSubtitle(data, connection)}</div></div>${icon("arrow-right", "row-arrow")}</a>`,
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
	return h`<a class="row row-link connection-row" href="${input.href}"><span class="mark mark-${input.kind}">${brandIcon(connectionMark(input.kind))}</span><span class="row-main"><span class="row-title"><span class="truncate">${input.name}</span></span><span class="row-sub">${input.description}</span></span>${icon("arrow-right", "row-arrow")}</a>`;
}

/** The create form shared by MCP triggers and webhooks. */
function triggerForm(data: ServerPageData, kind: "mcp" | "webhook"): Markup {
	if (kind === "mcp" && data.conversations.length === 0) {
		return h`<section class="panel"><div class="panel-body">${emptyState({ icon: "message", title: "Connect a conversation first", description: "An MCP trigger prompts an existing conversation. Add a Discord channel or iMessage number first." })}</div></section>`;
	}

	const label = connectionKindLabel(kind);
	const canCreate = kind === "webhook";
	const meta = kind === "webhook" ? "A secret URL anything can POST to" : "An MCP endpoint for another agent";
	const hint = kind === "webhook"
		? "Webhooks are shared. Each POST starts a turn that speaks as you, with your role. The body is the prompt: plain text, or JSON with a text field. Leave the conversation empty to create a new one for every request."
		: "MCP triggers are shared. Another agent connects to the URL as an MCP server and its prompts speak as you, with your role.";

	return h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-${kind}">${brandIcon(kind)}</span><div><h2 class="provider-name">${label}</h2><div class="provider-meta">${meta}</div></div></div>${scopeBadge("shared")}</div><div class="panel-body"><form method="post" action="${base(data)}/connections/trigger/add" class="form-grid"><input type="hidden" name="kind" value="${kind}"><div class="form-grid two"><div class="field"><label class="label" for="triggerName">Name</label><input class="input" id="triggerName" name="name" placeholder="${kind === "webhook" ? "GitHub issues" : "Laptop"}" required maxlength="80" autocomplete="off" aria-describedby="triggerName-hint"></div><div class="field"><label class="label" for="triggerChannel">Conversation</label><select class="select" id="triggerChannel" name="channelId"${canCreate ? "" : " required"} aria-describedby="triggerName-hint">${canCreate ? option("", "A new conversation for each request") : ""}${data.conversations.map((conversation) => option(conversation.channelId, (conversation.name ?? conversation.channelId) + " · " + providerName(conversation.provider)))}</select></div></div><p class="hint" id="triggerName-hint">${hint} Anyone with the URL can use it.</p><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Create ${kind === "webhook" ? "webhook" : "MCP trigger"}</button></div></form></div></section>`;
}

/** The Shared or Personal choice, fixed to Personal for a member who is not an admin. */
function scopeChoice(data: ServerPageData): Markup {
	if (!data.viewer.admin) {
		return h`<fieldset class="field"><legend class="label">Who is it for?</legend><label class="check"><input type="radio" name="scope" value="personal" checked aria-describedby="scope-hint"> Personal — only you, through the identities linked to your account.</label><label class="check"><input type="radio" name="scope" value="shared" disabled> Shared — added by an admin for the whole server.</label><p class="hint" id="scope-hint">Only an admin can add a shared connection, so this one is yours.</p></fieldset>`;
	}

	return h`<fieldset class="field"><legend class="label">Who is it for?</legend><label class="check"><input type="radio" name="scope" value="shared" checked> Shared — the server's connection; its Who can talk here settings decide who may talk.</label><label class="check"><input type="radio" name="scope" value="personal"> Personal — only you, through the identities linked to your account.</label></fieldset>`;
}

function identityHint(): Markup {
	return h`<p class="hint">People are recognised through the identities linked to their accounts. To link your number, text <code>link</code> to it once it is connected.</p>`;
}

function connectionNew(data: ServerPageData): Markup {
	const type = data.connectionType;
	let body: Markup;

	if (type === "discord") {
		body = data.viewer.admin
			? h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-discord">${brandIcon("discord")}</span><div><h2 class="provider-name">Discord</h2><div class="provider-meta">Add a server you manage</div></div></div></div><div class="panel-body stack-sm"><p class="hint">Discord connections are shared for now: they serve the whole server, and its Who can talk here settings decide who may talk. Discord shows only the servers you can manage.</p><form method="post" action="${base(data)}/connections/discord"><button class="btn btn-primary btn-block" type="submit">Connect Discord</button></form></div></section>`
			: h`<section class="panel"><div class="panel-body">${emptyState({
					icon: "shield",
					title: "Discord is shared",
					description: "A Discord server serves the whole team, so an admin connects it. You can add a personal iMessage number instead.",
					action: h`<a class="btn btn-outline btn-sm" href="${base(data)}/connections/new">Choose another type</a>`,
				})}</div></section>`;
	} else if (type === "imessage") {
		body = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-imessage">${brandIcon("imessage")}</span><div><h2 class="provider-name">iMessage</h2><div class="provider-meta">A SendBlue account and number</div></div></div></div><div class="panel-body"><form method="post" action="${base(data)}/connections/imessage/add" class="form-grid"><div class="field"><label class="label" for="imessageName">Name</label><input class="input" id="imessageName" name="name" placeholder="Personal iMessage" autocomplete="off"></div>${scopeChoice(data)}<div class="field"><label class="label" for="apiKeyId">SendBlue API key id</label><input class="input" id="apiKeyId" name="apiKeyId" required autocomplete="off"></div><div class="field"><label class="label" for="apiSecret">SendBlue API secret</label><input class="input" id="apiSecret" name="apiSecret" type="password" required autocomplete="off"></div><div class="field"><label class="label" for="fromNumber">SendBlue number</label><input class="input" id="fromNumber" name="fromNumber" type="tel" inputmode="tel" placeholder="+15551234567" required autocomplete="off"></div>${identityHint()}<p class="hint">The webhook URL is shown after the connection is created.</p><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Add iMessage</button></div></form></div></section>`;
	} else if (type === "mcp" || type === "webhook") {
		body = triggerForm(data, type);
	} else {
		body = h`<section class="panel"><div class="rows">${data.viewer.admin ? connectionTypeRow({ href: base(data) + "/connections/new?type=discord", kind: "discord", name: "Discord", description: "A server the bot can see. Shared with the team." }) : ""}${connectionTypeRow({ href: base(data) + "/connections/new?type=imessage", kind: "imessage", name: "iMessage", description: "A SendBlue account and number." })}${connectionTypeRow({ href: base(data) + "/connections/new?type=mcp", kind: "mcp", name: "MCP trigger", description: "An MCP server URL that lets another agent prompt a conversation." })}${connectionTypeRow({ href: base(data) + "/connections/new?type=webhook", kind: "webhook", name: "Webhook", description: "A secret URL that starts a turn whenever something POSTs to it." })}</div></section>`;
	}

	const title = type === "discord" ? "Add Discord" : type === "imessage" ? "Add iMessage" : type === "mcp" ? "Add MCP trigger" : type === "webhook" ? "Add webhook" : "Add connection";

	return detailShell(
		data,
		{
			section: "connections",
			title,
			description: type ? "Configure the new connection before it starts receiving." : "Choose what to connect to this server.",
		},
		body,
	);
}

/** The scope select and owner line, admin-only, shared by Discord and iMessage. */
function scopeSettings(data: ServerPageData, connection: ConnectionView, owner: string): Markup {
	const form = data.viewer.admin && !connection.trigger
		? h`<form method="post" action="${base(data)}/connections/scope" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="field field-narrow"><label class="label" for="connectionScope">Scope</label><select class="select" id="connectionScope" name="scope" aria-describedby="connectionScope-hint">${option("shared", "Shared", connection.scope === "shared")}${option("personal", "Personal", connection.scope === "personal")}</select><p class="hint" id="connectionScope-hint">Shared: the server's connection, governed by Who can talk here. Personal: only the owner's linked identities are heard.</p></div><div class="form-actions"><button class="btn btn-outline btn-sm" type="submit">Save scope</button></div></form>`
		: "";

	return h`${form}<p class="hint">Added by ${owner}.</p>`;
}

/** The fallback role form for a shared connection, admin-only. */
function fallbackRoleForm(data: ServerPageData, connection: ConnectionView, returnTo: string): Markup {
	if (!data.viewer.admin) return h``;
	const fieldId = "connectionFallback-" + encodeURIComponent(connection.id);

	return h`<form method="post" action="${base(data)}/connections/fallback-role" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><input type="hidden" name="returnTo" value="${returnTo}"><div class="field field-narrow"><label class="label" for="${fieldId}">Fallback role</label><select class="select" id="${fieldId}" name="roleId" aria-describedby="${fieldId}-hint">${option("", "Use the server default", !connection.fallbackRoleId)}${roleOptions(data.policy, connection.fallbackRoleId ?? "")}</select><p class="hint" id="${fieldId}-hint">Applies to speakers on this connection who match no other role. Leave it on the server default to follow ${defaultRoleName(data)}.</p></div><div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">${icon("check")} Save fallback role</button></div></form>`;
}

/** A link to a role's editor on the Access page. */
function roleLink(data: ServerPageData, roleId: string): Markup {
	const role = data.policy.roles.find((entry) => entry.id === roleId);

	return h`<a class="role-link" href="${serverHref(data.id, "access")}#role-${encodeURIComponent(roleId)}">${role?.name ?? "No role"}</a>`;
}

/** A shared Discord server's access: the @everyone fallback and its Discord role mappings. */
function discordAccess(data: ServerPageData, connection: ConnectionView, returnTo: string): Markup {
	const guildId = connection.discord?.guildId;

	if (!guildId) {
		return panel({
			title: "Who can talk here",
			description: "The rules that decide who may reach the agent through this connection.",
			body: h`<p class="hint">The Discord server's roles could not be read. Reconnect Discord to refresh them.</p>`,
		});
	}

	const admin = data.viewer.admin;
	const roles = (data.discordDirectories[connection.id]?.roles ?? []).filter((role) => role.id !== guildId);
	const names = new Map(roles.map((role) => [role.id, role.name ?? role.id]));
	const mappings = connection.discord?.roleMappings ?? [];
	const mappedIds = new Set(mappings.map((mapping) => mapping.discordRoleId as string));
	const available = roles.filter((role) => !mappedIds.has(role.id));
	const fallbackCard = card({
		title: "@everyone",
		description: "The fallback role for everyone in the Discord server who matches no mapped role below. It overrides the server default for this connection.",
		action: badge("Discord", "discord"),
		body: admin
			? fallbackRoleForm(data, connection, returnTo)
			: h`<p class="hint">Everyone in this Discord server who matches no role below speaks with ${fallbackRoleName(data, connection)}. An admin can change this.</p>`,
	});
	const rows = mappings.length
		? h`<div class="rows">${mappings.map((mapping) => {
				const label = names.get(mapping.discordRoleId) ?? mapping.label ?? mapping.discordRoleId;
				const remove = admin
					? h`<form method="post" action="${base(data)}/connections/discord-role/remove"><input type="hidden" name="connectionId" value="${connection.id}"><input type="hidden" name="returnTo" value="${returnTo}"><input type="hidden" name="discordRoleId" value="${mapping.discordRoleId}"><button class="btn-link danger" type="submit" aria-label="Remove ${label} mapping">Remove</button></form>`
					: h``;

				return h`<div class="row"><span class="mark">${icon("users")}</span><div class="row-main"><div class="row-title"><span class="truncate">${label}</span></div><div class="row-sub">Speaks with ${roleLink(data, mapping.roleId)}.</div></div><div class="row-actions">${remove}</div></div>`;
			})}</div>`
		: h`<div class="panel-body"><p class="hint">No Discord roles mapped yet.${admin ? " Add one below." : ""}</p></div>`;
	const add = admin
		? available.length
			? h`<div class="panel-body"><form method="post" action="${base(data)}/connections/discord-role/add" class="form-grid"><input type="hidden" name="connectionId" value="${connection.id}"><input type="hidden" name="returnTo" value="${returnTo}"><div class="form-grid two"><div class="field"><label class="label" for="discordRole">Discord role</label><select class="select" id="discordRole" name="discordRoleId" required>${available.map((role) => option(role.id, role.name ?? role.id))}</select></div><div class="field"><label class="label" for="discordRoleEryn">Eryn role</label><select class="select" id="discordRoleEryn" name="roleId" required>${roleOptions(data.policy, data.policy.roles.find((role) => role.id === "guest")?.id ?? "")}</select></div></div><div class="form-actions"><button class="btn btn-outline btn-sm" type="submit">${icon("plus")} Add role</button></div></form></div>`
			: h`<div class="panel-body"><p class="hint">${roles.length ? "Every role in this Discord server has a mapping. Remove one to change it." : "The bot cannot see this server's roles right now. Reconnect Discord to refresh them."}</p></div>`
		: h``;

	return h`<div class="stack">${fallbackCard}${card({
		title: "Roles",
		description: "Give a Discord role its own Eryn role. Membership still wins, and the highest-priority matching role is used.",
		action: badge(String(mappings.length)),
		flush: true,
		body: h`${rows}${add}`,
	})}</div>`;
}

/** The access card for an iMessage number or trigger. Discord has its own role-based cards. */
function accessCard(data: ServerPageData, connection: ConnectionView, owner: string, returnTo: string): Markup {
	let body: Markup;

	if (connection.kind === "imessage") {
		const shared = connection.scope !== "personal";
		const who = shared
			? h`<p class="hint">Members reach this number from numbers they have linked by texting <code>link</code> to it; anyone else gets ${fallbackRoleName(data, connection)} (<a href="${serverHref(data.id, "access")}">Access</a>).${data.viewer.admin ? "" : " An admin can change this fallback role."}</p>`
			: h`<p class="hint">Only the numbers linked to ${owner} reach this number.</p>`;

		body = h`<div class="stack-sm">${who}${shared ? fallbackRoleForm(data, connection, returnTo) : ""}${scopeSettings(data, connection, owner)}</div>`;
	} else {
		const conversation = data.conversations.find((entry) => entry.channelId === connection.trigger?.channelId);
		const target = conversation?.name ?? connection.trigger?.channelName ?? connection.trigger?.channelId ?? "a new conversation for each request";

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

	if (connection.kind === "webhook" && !connection.trigger?.channelId) {
		return data.conversations.filter(
			(conversation) => conversation.provider === "webhook" && conversation.connectionId === connection.id,
		);
	}

	const channelId = connection.trigger?.channelId;

	return channelId ? data.conversations.filter((conversation) => conversation.channelId === channelId) : [];
}

/** One conversation's rule overrides, collapsed, on the connection that owns it. */
function conversationRules(data: ServerPageData, conversation: Conversation, returnTo = ""): Markup {
	const rules = conversation.rules ?? [];
	const hintId = "conversation-rules-hint-" + encodeURIComponent(conversation.channelId);
	const body = data.viewer.admin
		? h`<form method="post" action="${base(data)}/connections/conversation-rules" class="form-grid"><input type="hidden" name="channelId" value="${conversation.channelId}">${returnTo ? h`<input type="hidden" name="returnTo" value="${returnTo}">` : ""}<fieldset class="field"><legend class="label">Rules</legend>${ruleEditor(rules, hintId)}<p class="hint" id="${hintId}">Applied after the speaker's role. Clear every action to remove this conversation's rules.</p></fieldset><div class="form-actions"><button class="btn btn-primary btn-sm" type="submit" aria-label="Save rules for ${conversation.name ?? conversation.channelId}">${icon("check")} Save rules</button></div></form>`
		: ruleList(rules);

	return h`<details class="disclosure"><summary>${icon("chevron-right")}<span>Rules (${rules.length})</span><span class="sr-only"> for ${conversation.name ?? conversation.channelId}</span></summary><div class="disclosure-body">${body}</div></details>`;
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
						? h`<form method="post" action="${base(data)}/connections/detach"><input type="hidden" name="channelId" value="${conversation.channelId}"><button class="btn-link danger" type="submit" aria-label="Disconnect ${conversation.name ?? conversation.channelId}">Disconnect</button></form>`
						: h``,
				),
			)}</div>`
		: "";
	const empties: Record<ConnectionView["kind"], Markup> = {
		discord: h`<div class="panel-body">${emptyState({ icon: "message", title: "No conversations yet", description: "Connect a Discord channel to give the agent a place to talk in this server." })}</div>`,
		imessage: h`<div class="panel-body">${emptyState({ icon: "message", title: "No conversations yet", description: "Conversations appear here when someone texts this number." })}</div>`,
		mcp: h`<div class="panel-body">${emptyState({ icon: "message", title: "No target conversation", description: "The conversation this MCP trigger points at may have been removed." })}</div>`,
		webhook: h`<div class="panel-body">${emptyState({ icon: "message", title: "No conversations yet", description: "Conversations appear here when something POSTs to this webhook." })}</div>`,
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
				: connection.kind === "webhook" && !connection.trigger?.channelId
					? "Conversations this webhook created from its requests."
					: "The conversation this URL prompts.",
		action: badge(String(items.length)),
		body: h`${items.length ? rows : empties[connection.kind]}${attach}`,
	});
}

/** The name form for an iMessage connection. */
function nameForm(data: ServerPageData, connection: ConnectionView, editable: boolean): Markup {
	if (!editable) return h`<p class="hint">The owner, or an admin, can rename this connection.</p>`;
	if (connection.id.startsWith("legacy-")) return h``;

	return h`<form method="post" action="${base(data)}/connections/rename" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="field field-narrow"><label class="label" for="connectionName">Name</label><input class="input" id="connectionName" name="name" value="${connection.name}" required maxlength="80"></div><div class="form-actions"><button class="btn btn-primary" type="submit">Save name</button></div></form>`;
}

/** The top of a Discord connection page: the guild, its note, and the actions that manage it, in one card. */
function discordConnectionHeader(data: ServerPageData, connection: ConnectionView, editable: boolean, owner: string): Markup {
	const guildId = connection.discord?.guildId ?? "";
	const note = connection.discord?.note ?? "";
	const title = connection.discord?.guildName ?? connection.name;
	const admin = data.viewer.admin;
	const noteControl = editable
		? h`<form method="post" action="${base(data)}/connections/note" class="conn-note-form"><input type="hidden" name="id" value="${connection.id}"><input type="hidden" name="returnTo" value="${detailPath(data, connection)}"><label class="label" for="connectionNote">Note</label><input class="input" id="connectionNote" name="note" value="${note}" placeholder="Add a note, e.g. Engineering team" maxlength="120"><button class="btn btn-primary btn-sm" type="submit">Save note</button></form>`
		: h`<div class="conn-note-static"><span class="label">Note</span><span class="${note ? "conn-note-value" : "faint"}">${note || "No note set"}</span><span class="hint">The owner, or an admin, can change this note.</span></div>`;
	const tools = admin
		? h`<div class="conn-hero-tools"><a class="btn btn-outline btn-sm" href="/install?guild=${guildId}">${icon("shield")} Grant permissions</a><form method="post" action="${base(data)}/connections/discord"><button class="btn btn-outline btn-sm" type="submit">${icon("refresh")} Reconnect Discord</button></form></div>`
		: h`<div class="conn-hero-tools"><span class="hint">An admin can reconnect Discord and grant permissions.</span></div>`;

	return h`<div class="conn-head"><a class="page-back" href="${serverHref(data.id, "connections")}">${icon("arrow-right", "flip")} Connections</a><section class="conn-hero"><div class="conn-hero-top">${connectionIcon(data, connection, "conn-hero-mark")}<div class="conn-hero-info"><div class="conn-hero-title"><h1>${title}</h1></div><div class="conn-hero-meta">${connectionKindBadge(connection.kind)}${scopeBadge(connection.scope)}${guildId ? h`<span class="code-chip">${guildId}</span>` : ""}<span class="conn-hero-owner">Added by ${owner}.</span></div></div><div class="conn-hero-actions">${guildId ? h`<a class="btn btn-outline btn-sm" href="https://discord.com/channels/${guildId}" target="_blank" rel="noreferrer">${icon("external")} Open Discord</a>` : ""}</div></div><div class="conn-hero-bar">${noteControl}${tools}</div></section></div>`;
}

/** iMessage settings: the name, the SendBlue credentials, and the receive URL. */
function imessageSettings(data: ServerPageData, connection: ConnectionView, editable: boolean): Markup {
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
		body: h`<div class="stack-sm">${nameForm(data, connection, editable)}<form method="post" action="${base(data)}/connections/imessage/update" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><div class="field"><label class="label" for="apiKeyId">SendBlue API key id</label><input class="input" id="apiKeyId" name="apiKeyId" placeholder="Leave blank to keep the current key" autocomplete="off"></div><div class="field"><label class="label" for="apiSecret">SendBlue API secret</label><input class="input" id="apiSecret" name="apiSecret" type="password" placeholder="Leave blank to keep the current secret" autocomplete="off"></div><div class="field"><label class="label" for="fromNumber">SendBlue number</label><input class="input" id="fromNumber" name="fromNumber" type="tel" inputmode="tel" value="${number}" required autocomplete="off"></div>${identityHint()}<div class="form-actions"><button class="btn btn-primary" type="submit">Save settings</button></div></form>${webhook ? h`<div class="field"><div class="label">Webhook URL</div><span class="code-block">${webhook}</span><p class="hint">Paste this into SendBlue's receive webhook.</p></div>` : ""}</div>`,
	});
}

/**
 * The personal MCP servers a trigger's turns can use.
 *
 * In a conversation, Eryn asks someone to connect an account when a tool
 * needs it and waits. A webhook or an MCP trigger is one request with nobody
 * there to press a button, so it runs as its owner, and the owner connects
 * their accounts here before the trigger needs them.
 */
function triggerAccountsCard(data: ServerPageData, connection: ConnectionView, owner: string): Markup {
	const accounts = connection.trigger?.personalAccounts ?? [];

	if (accounts.length === 0) return h``;
	const mine = connection.trigger?.ownerUserId === data.viewer.userId;
	const rows = accounts.map((account) => {
		const href = base(data) + "/mcp/" + encodeURIComponent(publicId(account.linkId));
		const action = account.connected
			? badge("Connected", "success")
			: mine
				? h`<a class="btn btn-outline btn-sm" href="${href}">${icon("link")} Connect</a>`
				: badge("Not connected", "warning");

		return h`<div class="row"><div class="row-main"><div class="row-title"><span class="truncate">${account.title}</span></div></div><div class="row-actions">${action}</div></div>`;
	});
	const who = mine ? "your" : owner + "'s";

	return panel({
		title: "Personal MCP servers",
		description:
			"This " +
			(connection.kind === "webhook" ? "webhook" : "MCP trigger") +
			" runs as " +
			owner +
			", so personal MCP servers use " +
			who +
			" accounts. Nobody is there to sign in during a request, so connect them here first.",
		body: h`<div class="rows">${rows}</div>`,
	});
}

/** A trigger's settings: its name, its target, and the URL that reaches it. */
function triggerSettings(data: ServerPageData, connection: ConnectionView, editable: boolean, owner: string): Markup {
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
		? h`<div class="field"><label class="label" for="triggerUrl">Webhook URL</label><input class="input mono" id="triggerUrl" value="${url}" readonly spellcheck="false" aria-describedby="triggerUrl-hint"><p class="hint" id="triggerUrl-hint">POST plain text, or JSON with a <code>text</code> field, to start a turn. It answers 202 straight away; the agent replies in the conversation if it needs to. Add <code>title</code> or <code>name</code> to a JSON body to name a conversation this webhook creates. Anyone with the URL can use it, so treat it like a password.</p><pre class="pre">curl -X POST -H 'content-type: application/json' \\\n  -d '{"title":"Deploy failed","text":"Summarise the latest deploy"}' \\\n  '${url}'</pre></div>`
		: h`<div class="field"><label class="label" for="triggerUrl">MCP URL</label><input class="input mono" id="triggerUrl" value="${url}" readonly spellcheck="false" aria-describedby="triggerUrl-hint"><p class="hint" id="triggerUrl-hint">Add this to another agent as a remote MCP server. Anyone with it can prompt this conversation, and it speaks as ${owner} with their role. Treat it like a password.</p></div>`;
	const createOption = connection.kind === "webhook" ? option("", "A new conversation for each request", !trigger?.channelId) : "";

	return panel({
		title: "Settings",
		description: "The conversation this " + label + " reaches.",
		body: h`<div class="stack-sm"><form method="post" action="${base(data)}/connections/trigger/update" class="form-grid"><input type="hidden" name="id" value="${connection.id}"><input type="hidden" name="returnTo" value="${detailPath(data, connection)}"><div class="form-grid two"><div class="field"><label class="label" for="triggerName">Name</label><input class="input" id="triggerName" name="name" value="${connection.name}" required maxlength="80"></div><div class="field"><label class="label" for="triggerChannel">Conversation</label><select class="select" id="triggerChannel" name="channelId"${connection.kind === "webhook" ? "" : " required"}>${createOption}${data.conversations.map((conversation) => option(conversation.channelId, (conversation.name ?? conversation.channelId) + " · " + providerName(conversation.provider), conversation.channelId === trigger?.channelId))}</select></div></div><div class="form-actions"><button class="btn btn-primary" type="submit">Save</button></div></form>${urlField}</div>`,
	});
}

function connectionDetail(data: ServerPageData): Markup {
	const connection = data.connection;

	if (!connection) {
		return h`<div class="page-enter stack">${emptyState({ icon: "link", title: "Connection not found", description: "It may have been removed." })}</div>`;
	}

	const editable = canChange(data, connection);
	const owner = ownerName(data, connection);
	const returnTo = detailPath(data, connection);
	const guildId = connection.discord?.guildId;
	const title = connection.kind === "discord"
		? (connection.discord?.guildName ?? connection.name)
		: connection.name;
	const description = connection.kind === "discord"
		? (connection.discord?.note ?? "Discord server")
		: connection.kind === "imessage"
			? connection.imessage?.fromNumber ?? "iMessage"
			: connection.summary;
	const meta = connection.kind === "discord"
		? h`${connectionKindBadge(connection.kind)}${scopeBadge(connection.scope)}${guildId ? h`<span class="code-chip">${guildId}</span>` : ""}`
		: h`${connectionKindBadge(connection.kind)}${scopeBadge(connection.scope)}`;
	let removeLabel = "Remove connection";

	if (connection.trigger) removeLabel = "Remove " + connectionKindLabel(connection.kind);

	const remove = editable
		? h`<section class="panel card-danger"><div class="panel-head"><div><h2 class="panel-title">Danger zone</h2><div class="panel-desc">${connection.kind === "discord" ? "Detaches every conversation in this server and unroutes its messages." : connection.kind === "imessage" ? "Stops this number from reaching the agent. The SendBlue account is not changed." : "Revokes the URL immediately."}</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/connections/remove"><input type="hidden" name="id" value="${connection.id}"><button class="btn btn-danger" type="submit">${icon("trash")} ${removeLabel}</button></form></div></section>`
		: h``;
	const access = connection.kind === "discord"
		? connection.scope === "shared"
			? discordAccess(data, connection, returnTo)
			: panel({
					title: "Who can talk here",
					description: "The rules that decide who may reach the agent through this connection.",
					body: h`<p class="hint">Only the Discord account linked to ${owner} is heard.</p>${scopeSettings(data, connection, owner)}`,
				})
		: accessCard(data, connection, owner, returnTo);
	const settings = connection.kind === "discord"
		? ""
		: connection.kind === "imessage"
			? imessageSettings(data, connection, editable)
			: triggerSettings(data, connection, editable, owner);

	return detailShell(
		data,
		{
			section: "connections",
			title,
			description,
			meta,
			header: connection.kind === "discord"
				? discordConnectionHeader(data, connection, editable, owner)
				: undefined,
		},
		h`${access}${conversationsCard(data, connection, returnTo)}${settings}${connection.trigger ? triggerAccountsCard(data, connection, owner) : ""}${remove}`,
	);
}

export function connections(data: ServerPageData): Markup {
	if (data.connectionNew) return connectionNew(data);
	if (data.connection) return connectionDetail(data);

	return connectionList(data);
}

/** Give Discord connections made before the console stored a logo one chance to fetch it. */
export async function prepare({ target }: SectionRequest): Promise<void> {
	await target.refreshDiscordProfiles().catch(() => undefined);
}

export async function load({ target, status, options }: SectionScope): Promise<SectionData> {
	const [conversations, discordDirectories, current] = await Promise.all([
		target.conversations(),
		target.discordDirectories().catch(() => ({})),
		status,
	]);
	const connection = options.connectionId
		? current.connections.find(
				(entry) => entry.id === options.connectionId || publicId(entry.id) === options.connectionId,
			)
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
	"connections/trigger/add": async ({ env, id, origin, fields, user, track }) => {
		const kind = field(fields, "kind") === "webhook" ? "webhook" : "mcp";
		const name = required({ fields }, "name", "Give it a name.");
		const channelId = field(fields, "channelId").trim() || undefined;
		const trigger = await fromWorker(env, origin)
			.server(id)
			.addTrigger(name, channelId, user.id, kind);

		track("eryn_trigger_created", { kind });

		return {
			ok: kind === "webhook" ? "Webhook created." : "MCP trigger created.",
			redirect: base({ id } as ServerPageData) + "/connections/" + encodeURIComponent(publicId(trigger.id)),
		};
	},
	"connections/trigger/remove": async (input) => {
		const connection = await ownedConnection(input);

		await fromWorker(input.env, input.origin).server(input.id).removeConnection(connection.id);
		input.track("eryn_trigger_deleted");

		return { ok: "Trigger removed." };
	},
	"connections/trigger/update": async (input) => {
		const connection = await ownedConnection(input);
		const name = required(input, "name", "Give it a name.");
		const channelId = field(input.fields, "channelId").trim() || undefined;

		await fromWorker(input.env, input.origin).server(input.id).updateTrigger(connection.id, name, channelId);
		input.track("eryn_trigger_updated");

		return { ok: "Saved." };
	},
	"connections/attach": async ({ env, id, origin, fields, access, track }) => {
		if (!access.admin) throw botError("Only an admin can add a conversation.");
		const target = fromWorker(env, origin).server(id);
		const connectionId = field(fields, "connectionId");
		const connection = await target.connectionView(connectionId);

		await target.attach(connectionId, field(fields, "channelId"), field(fields, "name") || undefined);
		track("eryn_conversation_attached", { provider: connection?.kind ?? "unknown" });

		return { ok: "Conversation connected." };
	},
	"connections/detach": async ({ env, id, origin, fields, access, track }) => {
		if (!access.admin) throw botError("Only an admin can disconnect a conversation.");

		await fromWorker(env, origin).server(id).detach(field(fields, "channelId"));
		track("eryn_conversation_detached");

		return { ok: "Conversation disconnected." };
	},
	"connections/note": async (input) => {
		const connection = await ownedConnection(input);

		await fromWorker(input.env, input.origin).server(input.id).setConnectionNote(
			connection.id,
			field(input.fields, "note").trim() || undefined,
		);

		return { ok: "Note saved." };
	},
	"connections/rename": async (input) => {
		const connection = await ownedConnection(input);

		if (connection.kind === "discord") throw botError("A Discord connection uses its guild's name and a note.");

		await fromWorker(input.env, input.origin).server(input.id).renameConnection(
			connection.id,
			required(input, "name", "Give the connection a name."),
		);

		return { ok: "Connection renamed." };
	},
	"connections/remove": async (input) => {
		const connection = await ownedConnection(input);

		await fromWorker(input.env, input.origin).server(input.id).removeConnection(connection.id);
		// Hub records a messaging connection's deletion; a trigger has no Hub row.
		if (connection.trigger) input.track("eryn_trigger_deleted");

		return { ok: "Connection removed." };
	},
	"connections/scope": async ({ env, id, origin, fields, access }) => {
		if (!access.admin) throw botError("Only an admin can change a connection's scope.");

		await fromWorker(env, origin).server(id).setConnectionScope(field(fields, "id"), scopeOf(field(fields, "scope"), "shared"));

		return { ok: "Connection scope saved." };
	},
	"connections/fallback-role": async ({ env, id, origin, fields, access, track }) => {
		if (!access.admin) throw botError("Only an admin can change who can talk on a connection.");
		const role = field(fields, "roleId");
		const connectionId = field(fields, "id");

		await fromWorker(env, origin).server(id).setConnectionFallbackRole(connectionId, role ? asRoleId(role) : undefined);
		track("eryn_connection_fallback_role_updated", role ? { role } : {});

		return { ok: role ? "Fallback role saved." : "Fallback role uses the server default." };
	},
	"connections/discord-role/add": async ({ env, id, origin, fields, access, track }) => {
		if (!access.admin) throw botError("Only an admin can map a Discord role.");
		const target = fromWorker(env, origin).server(id);
		const connectionId = field(fields, "connectionId");
		const connection = await target.connectionView(connectionId);
		const guildId = connection?.discord?.guildId;

		if (!connection || !guildId) throw botError("That Discord server is no longer connected.");
		const discordRoleId = field(fields, "discordRoleId").trim();

		if (!discordRoleId || discordRoleId === (guildId as string)) throw botError("Choose a Discord role to map.");
		const roleId = field(fields, "roleId");
		const policy = await target.policy();

		if (!policy.roles.some((role) => role.id === roleId)) throw botError("Choose an Eryn role that exists.");
		const directory = (await target.discordDirectories())[connectionId];
		const role = (directory?.roles ?? []).find((entry) => entry.id === discordRoleId);

		await target.setDiscordRoleMapping(connectionId, discordRoleId, roleId, role?.name ?? discordRoleId);
		track("eryn_discord_role_mapped", { role: roleId });

		return { ok: "Discord role mapped." };
	},
	"connections/discord-role/remove": async ({ env, id, origin, fields, access, track }) => {
		if (!access.admin) throw botError("Only an admin can remove a Discord role mapping.");
		const connectionId = field(fields, "connectionId");
		const discordRoleId = field(fields, "discordRoleId").trim();

		if (!discordRoleId) throw botError("Choose a Discord role to remove.");
		await fromWorker(env, origin).server(id).removeDiscordRoleMapping(connectionId, discordRoleId);
		track("eryn_discord_role_unmapped");

		return { ok: "Discord role removed." };
	},
	"connections/conversation-rules": async ({ env, id, origin, fields, access, track }) => {
		if (!access.admin) throw botError("Only an admin can change conversation rules.");
		const channelId = field(fields, "channelId").trim();

		if (!channelId) throw botError("Choose a conversation.");
		const rules = rulesOf(fields);

		await fromWorker(env, origin).server(id).setConversationRules(channelId, rules);
		track("eryn_conversation_rules_updated", { rules: rules.length });

		return { ok: rules.length ? "Conversation rules saved." : "Conversation rules removed." };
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
	"connections/discord": async ({ env, id, origin, user, access, track }) => {
		if (!access.admin) throw botError("Only an admin can connect a Discord server.");
		const url = await authorizeUrl(env, origin, id, user.id);

		track("eryn_connection_oauth_started", { provider: "discord" });

		return { external: url };
	},
};

/** Personal actions a non-admin member may run. Each handler checks the poster owns what it changes. */
export const memberActions: ReadonlySet<string> = new Set<string>([
	"connections/imessage/add",
	"connections/imessage/update",
	"connections/note",
	"connections/rename",
	"connections/remove",
	"connections/trigger/add",
	"connections/trigger/remove",
	"connections/trigger/update",
]);
