/**
 * The server console: one page per section, all server-rendered.
 *
 * Actions are ordinary form posts handled by `routes.ts`. Each section reads
 * the same server status, then asks only for the lists it shows.
 */

import type { ServerPolicy } from "../core/policy.ts";
import type { PublicLink } from "../core/schema.ts";
import type { ServerConfiguration } from "../server/configuration.ts";
import type { Automation, DiscordDirectory } from "../server/do.ts";
import type { Conversation, PendingOAuth, PublicTrigger } from "../server/models.ts";
import { icon } from "./icons.ts";
import { h } from "./markup.ts";
import type { Markup } from "./markup.ts";
import { alert, appShell, badge, emptyState, option, sectionLabel, serverHref } from "./pages.ts";
import type { ServerSection } from "./pages.ts";

export interface ServerPageData {
	readonly email: string;
	readonly id: string;
	readonly name: string;
	readonly model: string;
	readonly ready: boolean;
	readonly conversations: readonly Conversation[];
	readonly messaging: {
		readonly discord?: { readonly guildId: string; readonly guildName?: string };
		readonly imessage?: { readonly fromNumber: string };
		readonly webhookUrl?: string;
	};
	readonly providers: ReadonlyArray<{ readonly integrationID: string; readonly method: string }>;
	readonly links: readonly PublicLink[];
	readonly mcp: ReadonlyArray<{ readonly name: string; readonly status: string; readonly error?: string }>;
	readonly policy: ServerPolicy;
	/** The bound guild's channels and roles; empty until Discord is connected. */
	readonly discord: DiscordDirectory;
	readonly models: ReadonlyArray<{ readonly id: string; readonly name: string }>;
	readonly automations: readonly Automation[];
	readonly oauth?: PendingOAuth;
	readonly configuration: ServerConfiguration;
	readonly triggers: readonly PublicTrigger[];
	readonly section: ServerSection;
	readonly error?: string;
	readonly ok?: string;
}

function base(data: ServerPageData): string {
	return "/console/servers/" + encodeURIComponent(data.id);
}

function masthead(input: {
	eyebrow: string;
	title: string;
	description: string;
	actions?: Markup;
	meta?: Markup;
}): Markup {
	return h`<header class="masthead"><div class="masthead-main"><div class="eyebrow">${input.eyebrow}</div><h1>${input.title}</h1><p class="lede">${input.description}</p>${input.meta ? h`<div class="meta">${input.meta}</div>` : ""}</div>${input.actions ? h`<div class="masthead-actions">${input.actions}</div>` : ""}</header>`;
}

function panel(input: {
	title: string;
	description?: string;
	action?: Markup;
	body: Markup;
	footer?: Markup;
	flush?: boolean;
}): Markup {
	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">${input.title}</div>${input.description ? h`<div class="panel-desc">${input.description}</div>` : ""}</div>${input.action ? h`<div class="panel-action">${input.action}</div>` : ""}</div>${input.flush ? input.body : h`<div class="panel-body">${input.body}</div>`}${input.footer ? h`<div class="panel-foot">${input.footer}</div>` : ""}</section>`;
}

function stat(label: string, value: string | number, hint?: string): Markup {
	return h`<div class="stat"><div class="stat-label">${label}</div><div class="stat-value">${value}</div>${hint ? h`<div class="stat-hint truncate">${hint}</div>` : ""}</div>`;
}

function codeChip(value: string): Markup {
	return h`<span class="code-chip">${value}</span>`;
}

function providerName(provider: string): string {
	return provider === "discord" ? "Discord" : provider === "imessage" ? "iMessage" : provider;
}

function providerMark(provider: string): Markup {
	return h`<span class="mark mark-${provider}">${icon(provider === "discord" ? "discord" : "imessage")}</span>`;
}

function providerBadge(provider: string): Markup {
	return provider === "discord" ? badge("Discord", "info") : badge("iMessage", "ok");
}

function statusBadge(status: string): Markup {
	const value = status.toLowerCase();
	const label = status.charAt(0).toUpperCase() + status.slice(1);

	if (value === "connected" || value === "ready" || value === "active" || value === "running") {
		return badge(label, "ok", true);
	}
	if (value === "paused" || value === "pending" || value === "starting") return badge(label, "warn", true);
	if (value === "error" || value === "failed" || value === "unavailable") return badge(label, "danger", true);

	return badge(label, "default", true);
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
	const guild = data.messaging.discord;
	const imessage = data.messaging.imessage;
	const inference = data.providers.length > 0 || data.ready;
	const steps = [
		{
			done: Boolean(guild || imessage),
			title: "Connect a surface",
			description: "Discord, iMessage, or an MCP trigger is how people and agents reach it.",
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

	const setup = incomplete
		? panel({
				title: "Set up your agent",
				description: "Three steps and it can answer in a real conversation.",
				flush: true,
				body: h`<div class="checklist">${steps.map((step, index) =>
					h`<div class="check-item${step.done ? " done" : ""}"><span class="check-mark" aria-hidden="true">${step.done ? icon("check") : index + 1}</span><div class="row-main"><div class="row-title">${step.title}</div><div class="row-sub">${step.description}</div></div><div class="row-actions">${step.done ? badge("Done", "ok") : h`<a class="btn btn-outline btn-sm" href="${step.href}">${step.action}</a>`}</div></div>`,
				)}</div>`,
			})
		: "";

	const conversations = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Conversations</div><div class="panel-desc">Where the agent can be reached.</div></div><a class="btn-link" href="${serverHref(data.id, "connections")}">Manage ${icon("arrow-right")}</a></div>${data.conversations.length ? conversationRows(data) : h`<div class="panel-body">${emptyState({ icon: "message", title: "No conversations yet", description: "Connect Discord or iMessage to begin.", action: h`<a class="btn btn-outline btn-sm" href="${serverHref(data.id, "connections")}">Open connections</a>` })}</div>`}</section>`;

	const agent = panel({
		title: "Agent",
		description: "Inference, tools, and the model behind this server.",
		flush: true,
		body: h`<div class="rows"><a class="row row-link" href="${serverHref(data.id, "inference")}"><span class="mark mark-model">${icon("sparkles")}</span><span class="row-main"><span class="row-title">Model</span><span class="row-sub">${data.model ? codeChip(data.model) : "Not chosen yet"}</span></span>${icon("arrow-right", "row-arrow")}</a><a class="row row-link" href="${serverHref(data.id, "inference")}"><span class="mark">${icon("key")}</span><span class="row-main"><span class="row-title">Inference</span><span class="row-sub">${data.providers.length ? data.providers.length + " provider" + (data.providers.length === 1 ? "" : "s") + " connected" : data.ready ? "Using the deployment's provider" : "No provider connected"}</span></span>${icon("arrow-right", "row-arrow")}</a><a class="row row-link" href="${serverHref(data.id, "mcp")}"><span class="mark">${icon("plug")}</span><span class="row-main"><span class="row-title">MCP servers</span><span class="row-sub">${data.links.length} linked · ${data.mcp.length} in the agent</span></span>${icon("arrow-right", "row-arrow")}</a><a class="row row-link" href="${serverHref(data.id, "connections")}"><span class="mark">${icon("link")}</span><span class="row-main"><span class="row-title">Connections</span><span class="row-sub">${data.conversations.length} conversation${data.conversations.length === 1 ? "" : "s"} · ${data.triggers.length} trigger${data.triggers.length === 1 ? "" : "s"}</span></span>${icon("arrow-right", "row-arrow")}</a><a class="row row-link" href="${serverHref(data.id, "configuration")}"><span class="mark">${icon("code")}</span><span class="row-main"><span class="row-title">Configuration</span><span class="row-sub">${data.configuration.plugins.length} plugin${data.configuration.plugins.length === 1 ? "" : "s"} · OpenCode config</span></span>${icon("arrow-right", "row-arrow")}</a></div>`,
	});

	const automations = data.automations.length
		? h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Automations</div><div class="panel-desc">${activeAutomations} active of ${data.automations.length}.</div></div><a class="btn-link" href="${serverHref(data.id, "automations")}">Manage ${icon("arrow-right")}</a></div>${automationsRows(data, 3)}</section>`
		: "";

	const content = h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Overview",
		description: "One agent, its workspace, and every conversation it can reach.",
		meta: data.model ? codeChip(data.model) : badge("No model", "warn"),
		actions: h`<a class="btn btn-outline" href="${serverHref(data.id, "connections")}">${icon("link")} Connections</a><a class="btn btn-primary" href="${serverHref(data.id, "inference")}">${icon("sparkles")} Inference</a>`,
	})}${data.error ? alert("error", data.error) : ""}${data.ok ? alert("ok", data.ok) : ""}${setup}<div class="stats">${stat("Conversations", data.conversations.length, data.conversations.length ? "Across Discord and iMessage" : "None attached")}${stat("MCP servers", data.links.length, data.mcp.length + " in the agent")}${stat("Triggers", data.triggers.length, data.triggers.length ? "MCP prompt URLs" : "None created")}${stat("Automations", data.automations.length, activeAutomations + " active")}</div><div class="split">${conversations}<div class="stack">${agent}${automations}</div></div></div>`;

	return content;
}

function connections(data: ServerPageData): Markup {
	const guild = data.messaging.discord;
	const configured = data.messaging.imessage !== undefined;
	const discordChannels = guild && data.discord.channels.length;

	const discordPanel = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-discord">${icon("discord")}</span><div><div class="provider-name">Discord</div><div class="provider-meta">${guild ? "Connected to " + (guild.guildName ?? guild.guildId) : "No server connected"}</div></div></div>${guild ? badge("Connected", "ok", true) : badge("Not connected")}</div><div class="panel-body stack-sm">${guild ? h`<p class="hint">Add the bot to a Discord server you manage. Only servers you can manage are listed. <a href="/install?guild=${guild.guildId}">Grant missing permissions</a>.</p>` : h`<p class="hint">Add Eryn to a Discord server you manage. Discord shows only the servers you can manage.</p>`}<form method="post" action="${base(data)}/connections/discord"><button class="btn ${guild ? "btn-outline" : "btn-primary"} btn-block" type="submit">${guild ? "Connect a different server" : "Connect Discord"}</button></form>${discordChannels ? h`<form method="post" action="${base(data)}/connections/attach" class="form-grid"><input type="hidden" name="provider" value="discord"><div class="field"><label class="label" for="discordChannel">Connect a channel</label><select class="select" id="discordChannel" name="channelId" required>${data.discord.channels.map((channel) => option(channel.id, "#" + (channel.name ?? channel.id)))}</select></div><div class="field"><label class="label" for="discordChannelName">Name</label><input class="input" id="discordChannelName" name="name" placeholder="Optional"></div><button class="btn btn-outline btn-block" type="submit">Connect channel</button></form>` : guild ? h`<p class="hint">No text channels are visible. Grant the bot permission to view channels.</p>` : ""}</div></section>`;

	const imessagePanel = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-imessage">${icon("imessage")}</span><div><div class="provider-name">iMessage</div><div class="provider-meta">${configured ? "Sending from " + data.messaging.imessage?.fromNumber : "SendBlue is not configured"}</div></div></div>${configured ? badge("Configured", "ok", true) : badge("Not configured")}</div><div class="panel-body stack-sm">${configured ? alert("ok", "iMessage is ready. New senders are blocked until you grant a role in Access.") : ""}<form method="post" action="${base(data)}/connections/imessage" class="form-grid"><div class="field"><label class="label" for="apiKeyId">SendBlue API key id</label><input class="input" id="apiKeyId" name="apiKeyId" required autocomplete="off"></div><div class="field"><label class="label" for="apiSecret">SendBlue API secret</label><input class="input" id="apiSecret" name="apiSecret" type="password" required autocomplete="off"></div><div class="form-grid two"><div class="field"><label class="label" for="fromNumber">SendBlue number</label><input class="input" id="fromNumber" name="fromNumber" placeholder="+15551234567" required></div><div class="field"><label class="label" for="ownerNumber">Owner number</label><input class="input" id="ownerNumber" name="ownerNumber" placeholder="+15557654321" required></div></div><p class="hint">Only the owner number acts with owner permissions.</p><button class="btn btn-outline btn-block" type="submit">Save SendBlue keys</button></form>${data.messaging.webhookUrl ? h`<div class="field"><div class="label">Webhook URL</div><span class="code-block">${data.messaging.webhookUrl}</span><p class="hint">Paste this into SendBlue's receive webhook.</p></div>` : ""}<details class="disclosure"><summary>${icon("chevron-right")} Connect a phone number</summary><div class="disclosure-body"><form method="post" action="${base(data)}/connections/attach" class="form-grid"><input type="hidden" name="provider" value="imessage"><div class="field"><label class="label" for="phone">Number</label><input class="input" id="phone" name="channelId" placeholder="+15557654321" required></div><div class="field"><label class="label" for="phoneName">Name</label><input class="input" id="phoneName" name="name" placeholder="Optional"></div><button class="btn btn-outline btn-sm" type="submit">Connect conversation</button></form></div></details></div></section>`;

	const triggerRows = data.triggers.length
		? h`<div class="rows">${data.triggers.map(
				(trigger) =>
					h`<div class="row"><span class="mark">${icon("bolt")}</span><div class="row-main"><div class="row-title"><span class="truncate">${trigger.name}</span><span class="badge">${trigger.channelName ?? trigger.channelId}</span></div><div class="row-sub">Created ${new Date(trigger.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</div><details class="disclosure trigger-url"><summary>${icon("chevron-right")} MCP URL</summary><div class="disclosure-body"><label class="sr-only" for="trigger-${trigger.id}">MCP URL for ${trigger.name}</label><input class="input mono" id="trigger-${trigger.id}" value="${trigger.url}" readonly spellcheck="false"><p class="hint">A bearer URL: anyone with it can prompt this conversation. Treat it like a password.</p></div></details></div><div class="row-actions"><form method="post" action="${base(data)}/connections/trigger/remove"><input type="hidden" name="id" value="${trigger.id}"><button class="btn-link danger" type="submit">Remove</button></form></div></div>`,
			)}</div>`
		: h`<div class="panel-body">${emptyState({
				icon: "bolt",
				title: "No prompt triggers",
				description: "Create an MCP URL for another agent, a script, or a teammate. It prompts one conversation and returns the reply.",
			})}</div>`;

	const triggerCreate =
		data.conversations.length === 0
			? h`<div class="panel-body">${emptyState({
					icon: "message",
					title: "Attach a conversation first",
					description: "A trigger targets an existing Discord or iMessage conversation. Attach one, then create its URL here.",
				})}</div>`
			: h`<div class="panel-body"><form method="post" action="${base(data)}/connections/trigger/add" class="form-grid"><div class="form-grid two"><div class="field"><label class="label" for="triggerName">Name</label><input class="input" id="triggerName" name="name" placeholder="Laptop" required maxlength="80" autocomplete="off"></div><div class="field"><label class="label" for="triggerChannel">Conversation</label><select class="select" id="triggerChannel" name="channelId" required>${data.conversations.map((conversation) =>
				option(conversation.channelId, (conversation.name ?? conversation.channelId) + " · " + providerName(conversation.provider)),
			)}</select></div></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Create trigger</button><span class="hint">The URL is shown once created.</span></div></form></div>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Connections",
		description: "Every surface and external agent that can reach this server.",
	})}${data.error ? alert("error", data.error) : ""}${data.ok ? alert("ok", data.ok) : ""}<div class="grid-2">${discordPanel}${imessagePanel}</div><section class="panel"><div class="panel-head"><div><div class="panel-title">Conversations</div><div class="panel-desc">Each channel or number gets its own project and session.</div></div><span class="badge">${data.conversations.length}</span></div>${conversationRows(data, (conversation) =>
		h`<form method="post" action="${base(data)}/connections/detach"><input type="hidden" name="channelId" value="${conversation.channelId}"><button class="btn-link danger" type="submit">Disconnect</button></form>`,
	)}</section><section class="panel"><div class="panel-head"><div><div class="panel-title">MCP triggers</div><div class="panel-desc">Bearer URLs that let another agent prompt one conversation.</div></div><span class="badge">${data.triggers.length}</span></div>${triggerRows}${triggerCreate}</section>${alert(
		"warn",
		"Anyone with a trigger URL can prompt its conversation with owner-level tools. Treat the URL like a password. Messaging tools such as send_message are blocked for trigger turns; the caller receives the agent's final text instead.",
	)}</div>`;
}

function access(data: ServerPageData): Markup {
	const profiles = data.policy.profiles;
	const allRoles = [
		...data.discord.roles,
		...data.policy.roles
			.filter((role) => !data.discord.roles.some((discord) => discord.id === role.roleId))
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
	})}${data.error ? alert("error", data.error) : ""}${data.ok ? alert("ok", data.ok) : ""}${alert("info", "Whoever connected Discord, and the iMessage owner number, always have full access. Everyone else starts blocked until you map a role to a profile.")}<form method="post" action="${base(data)}/access/save" class="stack"><section class="panel"><div class="panel-head"><div><div class="panel-title">Default access</div><div class="panel-desc">Applied to anyone whose roles are not mapped below.</div></div></div><div class="panel-body"><div class="field field-narrow"><label class="label" for="defaultProfile">Default profile</label><select class="select" id="defaultProfile" name="defaultProfile">${profiles.map((profile) => option(profile.id, profile.name, data.policy.defaultProfileId === profile.id))}</select></div></div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Discord roles</div><div class="panel-desc">One profile per role. Overrides refine it for that role only.</div></div><span class="badge">${allRoles.length}</span></div><div>${roleRows}</div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Conversation overrides</div><div class="panel-desc">Sparse JSON applied after the role merge for one conversation.</div></div><span class="badge">${data.conversations.length}</span></div><div class="panel-body">${channelRows}</div></section><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("check")} Save access</button><span class="hint">Changes apply to the next message.</span></div></form></div>`;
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
	})}${data.error ? alert("error", data.error) : ""}${data.ok ? alert("ok", data.ok) : ""}<section class="panel"><div class="panel-head"><div><div class="panel-title">All automations</div><div class="panel-desc">Creation stays with the agent; this page is for oversight.</div></div><span class="badge">${data.automations.length}</span></div><div class="rows">${rows}</div></section></div>`;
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

	const consolePanel = h`<section class="panel"><div class="panel-head"><div class="provider-head"><span class="mark mark-model">${icon("sparkles")}</span><div><div class="provider-name">OpenCode Console</div><div class="provider-meta">${opencode ? "Connected · inference and remote MCP servers" : "One sign-in for providers and remote MCP"}</div></div></div>${opencode ? badge("Connected", "ok", true) : badge("Not connected")}</div><div class="panel-body stack-sm">${opencode ? h`<form method="post" action="${base(data)}/inference/disconnect"><input type="hidden" name="integrationID" value="opencode"><button class="btn btn-outline btn-sm" type="submit">Disconnect</button></form>` : h`<form method="post" action="${base(data)}/inference/oauth/start"><input type="hidden" name="integrationID" value="opencode"><input type="hidden" name="methodID" value="device"><button class="btn btn-primary" type="submit">Connect with OpenCode Console</button></form><p class="hint">Signs in with Console, then loads its inference providers and remote MCP servers.</p>`}</div></section>`;

	const providersPanel = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Providers</div><div class="panel-desc">Everything the agent may use for inference.</div></div><span class="badge">${data.providers.length}</span></div>${others.length ? h`<div class="rows">${others.map((provider) =>
		h`<div class="row"><span class="mark">${icon("key")}</span><div class="row-main"><div class="row-title"><span class="mono">${provider.integrationID}</span><span class="badge">${provider.method}</span></div><div class="row-sub">Credential sealed with the deployment key.</div></div><div class="row-actions"><form method="post" action="${base(data)}/inference/disconnect"><input type="hidden" name="integrationID" value="${provider.integrationID}"><button class="btn-link danger" type="submit">Remove</button></form></div></div>`,
	)}</div>` : h`<div class="panel-body">${emptyState({ icon: "key", title: "No other providers", description: "Connect Console above, or add a provider key below.", action: h`<a class="btn btn-outline btn-sm" href="#another-provider">Add a provider</a>` })}</div>`}</section>`;

	const modelPanel = h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Model</div><div class="panel-desc">Chosen per server and passed to the embedded host.</div></div>${data.model ? codeChip(data.model) : badge("Not chosen", "warn")}</div><div class="panel-body"><form method="post" action="${base(data)}/inference/model" class="form-grid"><div class="field"><label class="label" for="model">Model</label>${data.models.length ? h`<select class="select" id="model" name="model">${data.models.map((model) => option(model.id, model.name + " (" + model.id + ")", data.model === model.id))}</select>` : h`<input class="input" id="model" name="model" value="${data.model}" required placeholder="provider/model">`}<p class="hint">The catalogue is populated once a provider is connected.</p></div><button class="btn btn-primary" type="submit">Save model</button></form></div></section>`;

	const another = h`<section class="panel" id="another-provider"><div class="panel-head"><div><div class="panel-title">Connect another provider</div><div class="panel-desc">OAuth or a key, for providers Console does not manage.</div></div></div><div class="panel-body"><details class="disclosure"><summary>${icon("chevron-right")} Connect with OAuth</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/oauth/start" class="form-grid"><div class="form-grid two"><div class="field"><label class="label" for="oauthIntegration">Integration id</label><input class="input" id="oauthIntegration" name="integrationID" placeholder="opencode" required></div><div class="field"><label class="label" for="oauthMethod">Method id</label><input class="input" id="oauthMethod" name="methodID" placeholder="oauth"></div></div><button class="btn btn-outline btn-sm" type="submit">Connect with OAuth</button></form></div></details><details class="disclosure"><summary>${icon("chevron-right")} Connect with an API key</summary><div class="disclosure-body"><form method="post" action="${base(data)}/inference/connect" class="form-grid"><div class="field"><label class="label" for="integrationID">Integration id</label><input class="input" id="integrationID" name="integrationID" placeholder="opencode" required></div><div class="field"><label class="label" for="key">API key</label><input class="input" id="key" name="key" type="password" required autocomplete="off"></div><button class="btn btn-outline btn-sm" type="submit">Connect with a key</button></form></div></details></div></section>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Inference",
		description: "The model that answers, and the credentials the host may use to reach it.",
	})}${data.error ? alert("error", data.error) : ""}${data.ok ? alert("ok", data.ok) : ""}${oauthCard(data)}<div class="grid-2">${consolePanel}${modelPanel}</div>${providersPanel}${another}</div>`;
}

function mcp(data: ServerPageData): Markup {
	const agentRows = data.mcp.length
		? h`<div class="rows">${data.mcp.map(
				(server) =>
					h`<div class="row"><span class="mark">${icon("plug")}</span><div class="row-main"><div class="row-title"><span class="truncate">${server.name}</span>${statusBadge(server.status)}</div>${server.error ? h`<div class="row-sub">${server.error}</div>` : h`<div class="row-sub">Connection reported by the embedded host.</div>`}</div></div>`,
			)}</div>`
		: h`<div class="panel-body">${emptyState({ icon: "plug", title: "Nothing connected yet", description: "The agent has not loaded an MCP connection. Link a server below." })}</div>`;

	const linkRows = data.links.length
		? data.links.map(
				(link) =>
					h`<div class="row"><span class="mark">${icon("link")}</span><div class="row-main"><div class="row-title"><span class="truncate">${link.name}</span>${link.elicitation ? badge(link.elicitation, "default") : ""}</div><div class="row-sub">${link.url}</div></div><div class="row-actions"><form method="post" action="${base(data)}/links/test"><input type="hidden" name="id" value="${link.id}"><button class="btn btn-ghost btn-sm" type="submit">Test</button></form><form method="post" action="${base(data)}/links/remove"><input type="hidden" name="id" value="${link.id}"><button class="btn-link danger" type="submit">Remove</button></form></div></div>`,
			)
		: h`<div class="panel-body">${emptyState({
				icon: "link",
				title: "No linked servers",
				description: "Add a remote MCP server to give the agent more tools. OAuth is discovered when a server asks for it.",
			})}</div>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "MCP servers",
		description: "Remote tools the agent can call, and the connections the host has actually loaded.",
	})}${data.error ? alert("error", data.error) : ""}${data.ok ? alert("ok", data.ok) : ""}<div class="split"><section class="panel"><div class="panel-head"><div><div class="panel-title">Linked servers</div><div class="panel-desc">Configured on this server. Test a link or remove it.</div></div><span class="badge">${data.links.length}</span></div>${linkRows}</section><section class="panel"><div class="panel-head"><div><div class="panel-title">In the agent</div><div class="panel-desc">What the embedded host last reported.</div></div><span class="badge">${data.mcp.length}</span></div>${agentRows}</section></div><section class="panel"><div class="panel-head"><div><div class="panel-title">Add a server</div><div class="panel-desc">A name, a URL, and optionally a bearer token.</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/links/add" class="form-grid"><div class="form-grid two"><div class="field"><label class="label" for="linkName">Name</label><input class="input" id="linkName" name="name" placeholder="github" required autocomplete="off"></div><div class="field"><label class="label" for="linkUrl">URL</label><input class="input" id="linkUrl" name="url" type="url" placeholder="https://example.com/mcp" required></div></div><div class="form-grid two"><div class="field"><label class="label" for="linkElicitation">Approvals</label><select class="select" id="linkElicitation" name="elicitation"><option value="chat">In this chat</option><option value="browser">Browser</option><option value="agent">Agent</option><option value="off">Off</option></select></div><div class="field"><label class="label" for="linkToken">Bearer token</label><input class="input" id="linkToken" name="token" type="password" autocomplete="off" placeholder="Optional"></div></div><button class="btn btn-primary" type="submit">${icon("plus")} Add server</button></form></div></section></div>`;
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
	})}${data.error ? alert("error", data.error) : ""}${data.ok ? alert("ok", data.ok) : ""}${alert(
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
		body: h`<div class="rows"><div class="row"><span class="mark">${icon("servers")}</span><div class="row-main"><div class="row-title">Server id</div><div class="row-sub"><span class="mono">${data.id}</span></div></div></div><div class="row"><span class="mark">${icon("sparkles")}</span><div class="row-main"><div class="row-title">Agent</div><div class="row-sub">${data.ready ? "Running" : "Idle"} · ${data.model || "No model chosen"}</div></div>${data.ready ? badge("Running", "ok", true) : badge("Idle")}</div><div class="row"><span class="mark">${icon("message")}</span><div class="row-main"><div class="row-title">Workspace</div><div class="row-sub">${data.conversations.length} conversation project${data.conversations.length === 1 ? "" : "s"} plus the shared server files.</div></div></div></div>`,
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
	})}${data.error ? alert("error", data.error) : ""}${data.ok ? alert("ok", data.ok) : ""}${general}${details}${files}</div>`;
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

	return appShell({
		title: data.section === "overview" ? data.name : data.name + " · " + sectionLabel(data.section),
		email: data.email,
		server: { id: data.id, name: data.name },
		section: data.section,
		content: RENDERERS[data.section](data),
		refresh: data.oauth ? 5 : undefined,
		refreshUrl: data.oauth ? oauthCheckUrl : undefined,
	});
}
