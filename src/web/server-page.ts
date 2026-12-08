/** The server settings page: messaging, inference, MCP, and plugins. */

import { escapeHtml, errorBox, html, okBox, page, topBar } from "./pages.ts";
import type { ServerPolicy } from "../core/policy.ts";
import type { PublicLink, PublicPlugin } from "../core/schema.ts";
import type { Automation, DiscordDirectory, ServerStatus } from "../server/do.ts";
import type { Conversation, PendingOAuth } from "../server/models.ts";

export interface ServerPageData {
	readonly email: string;
	readonly id: string;
	readonly name: string;
	readonly model: string;
	readonly ready: boolean;
	readonly conversations: readonly Conversation[];
	readonly messaging: ServerStatus["messaging"];
	readonly providers: ServerStatus["providers"];
	readonly links: readonly PublicLink[];
	readonly mcp: ServerStatus["mcp"];
	readonly policy: ServerPolicy;
	/** The bound guild's channels and roles; empty until Discord is connected. */
	readonly discord: DiscordDirectory;
	readonly models: ReadonlyArray<{ readonly id: string; readonly name: string }>;
	readonly automations: readonly Automation[];
	readonly oauth?: PendingOAuth;
	readonly plugins: readonly PublicPlugin[];
	readonly error?: string;
	readonly ok?: string;
}

function section(title: string, content: string): string {
	return '<section class="card"><h2>' + escapeHtml(title) + "</h2>" + content + "</section>";
}

function option(value: string, label: string, selected = false): string {
	return (
		'<option value="' +
		escapeHtml(value) +
		'"' +
		(selected ? " selected" : "") +
		">" +
		escapeHtml(label) +
		"</option>"
	);
}

export function serverPage(data: ServerPageData): Response {
	const base = "/app/servers/" + encodeURIComponent(data.id);
	const guild = data.messaging.discord;
	const imessageConfigured = data.messaging.imessage !== undefined;

	const channelRows = data.conversations.length
		? '<ul class="items">' +
			data.conversations
				.map(
					(channel) =>
						"<li><div><code>" +
						escapeHtml(channel.channelId) +
						"</code> " +
						'<span class="faint">' +
						escapeHtml(channel.provider) +
						(channel.name ? " · " + escapeHtml(channel.name) : "") +
						'</span></div><form method="post" action="' +
						base +
						'/channels/detach" class="inline"><input type="hidden" name="channelId" value="' +
						escapeHtml(channel.channelId) +
						'"><button class="ghost" type="submit">Disconnect</button></form></li>',
				)
				.join("") +
			"</ul>"
		: '<p class="muted">No conversations connected.</p>';

	// Discord's own "add bot" screen lists only the servers this person
	// manages, and its answer is what binds the guild: nothing here lists the
	// guilds the shared bot is in.
	const discord = section(
		"Discord",
		[
			guild
				? '<p class="muted">Connected to <strong>' +
					escapeHtml(guild.guildName ?? guild.guildId) +
					'</strong>. <a href="/install?guild=' +
					encodeURIComponent(guild.guildId) +
					'">Grant missing permissions</a></p>'
				: '<p class="muted">Add Eryn to a Discord server you manage. Discord shows only the servers you can manage.</p>',
			'<form method="post" action="' + base + '/messaging/discord">',
			'<button type="submit">' + (guild ? "Connect a different server" : "Connect Discord") + "</button>",
			"</form>",
		].join(""),
	);

	const discordChannels =
		guild && data.discord.channels.length
			? '<form method="post" action="' +
				base +
				'/channels/attach">' +
				'<input type="hidden" name="provider" value="discord">' +
				'<label for="discordChannel">Connect a channel</label>' +
				'<select id="discordChannel" name="channelId" required>' +
				data.discord.channels.map((channel) => option(channel.id, "#" + (channel.name ?? channel.id))).join("") +
				"</select>" +
				'<label for="discordChannelName">Name</label>' +
				'<input id="discordChannelName" name="name" placeholder="Optional">' +
				'<button type="submit">Connect channel</button></form>'
			: "";

	const imessage = section(
		"iMessage",
		[
			'<form method="post" action="' + base + '/messaging/imessage">',
			'<label for="apiKeyId">SendBlue API key id</label>',
			'<input id="apiKeyId" name="apiKeyId" required autocomplete="off">',
			'<label for="apiSecret">SendBlue API secret</label>',
			'<input id="apiSecret" name="apiSecret" type="password" required autocomplete="off">',
			'<label for="fromNumber">SendBlue number</label>',
			'<input id="fromNumber" name="fromNumber" placeholder="+15551234567" required>',
			'<label for="ownerNumber">Your number (owner)</label>',
			'<input id="ownerNumber" name="ownerNumber" placeholder="+15557654321" required>',
			'<p class="faint">Only this number acts with owner permissions. Every other number is blocked until you grant it a role.</p>',
			'<button type="submit">Save SendBlue keys</button>',
			"</form>",
			imessageConfigured ? okBox("iMessage is configured.") : "",
			data.messaging.webhookUrl
				? '<p class="faint">Webhook URL</p><code style="word-break:break-all">' +
					escapeHtml(data.messaging.webhookUrl) +
					"</code>"
				: "",
			'<form method="post" action="' + base + '/channels/attach">',
			'<input type="hidden" name="provider" value="imessage">',
			'<label for="phone">Connect a phone number</label>',
			'<input id="phone" name="channelId" placeholder="+15557654321" required>',
			'<label for="phoneName">Name</label>',
			'<input id="phoneName" name="name" placeholder="Optional">',
			'<button type="submit">Connect conversation</button>',
			"</form>",
		].join(""),
	);

	const consoleConnected = data.providers.find((provider) => provider.integrationID === "opencode");
	const otherProviders = data.providers.filter((provider) => provider.integrationID !== "opencode");
	const providerRows = otherProviders.length
		? '<ul class="items">' +
			otherProviders
				.map(
					(provider) =>
						"<li><code>" +
						escapeHtml(provider.integrationID) +
						'</code><span class="pill">' +
						escapeHtml(provider.method) +
						'</span><form method="post" action="' +
						base +
						'/inference/disconnect" class="inline"><input type="hidden" name="integrationID" value="' +
						escapeHtml(provider.integrationID) +
						'"><button class="ghost" type="submit">Remove</button></form></li>',
				)
				.join("") +
			"</ul>"
		: "";

	const consoleCard = consoleConnected
		? '<div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:1rem"><div><strong>OpenCode Console</strong><p class="faint" style="margin:.2rem 0 0">Inference and remote MCP servers from your Console account.</p></div><form method="post" action="' +
			base +
			'/inference/disconnect" class="inline"><input type="hidden" name="integrationID" value="opencode"><button class="ghost" type="submit">Disconnect</button></form></div>'
		: '<form method="post" action="' +
			base +
			'/inference/oauth/start"><input type="hidden" name="integrationID" value="opencode"><input type="hidden" name="methodID" value="device"><button type="submit">Connect with OpenCode Console</button></form><p class="faint" style="margin:.6rem 0 0">Signs in with Console, then loads its inference providers and remote MCP servers.</p>';

	const inference = section(
		"Inference",
		[
			consoleCard,
			providerRows,
			'<form method="post" action="' + base + '/inference/model">',
			'<label for="model">Model</label>',
			data.models.length
				? '<select id="model" name="model">' +
						data.models
							.map((model) =>
								option(model.id, model.name + " (" + model.id + ")", data.model === model.id),
							)
							.join("") +
						"</select>"
				: '<input id="model" name="model" value="' + escapeHtml(data.model) + '" required>',
			'<button type="submit">Save model</button>',
			"</form>",
			'<details style="margin-top:1rem"><summary class="faint">Connect another provider</summary>',
			'<form method="post" action="' + base + '/inference/oauth/start">',
			'<label for="oauthIntegration">Integration id (OAuth)</label>',
			'<input id="oauthIntegration" name="integrationID" placeholder="opencode" required>',
			'<label for="oauthMethod">Method id</label>',
			'<input id="oauthMethod" name="methodID" placeholder="oauth">',
			'<button class="ghost" type="submit">Connect with OAuth</button>',
			"</form>",
			'<form method="post" action="' + base + '/inference/connect">',
			'<label for="integrationID">Integration id</label>',
			'<input id="integrationID" name="integrationID" placeholder="opencode" required>',
			'<label for="key">API key</label>',
			'<input id="key" name="key" type="password" required autocomplete="off">',
			'<button class="ghost" type="submit">Connect with a key</button>',
			"</form></details>",
		].join(""),
	);

	const profiles = data.policy.profiles;
	const allRoles = [
		...data.discord.roles,
		...data.policy.roles
			.filter((role) => !data.discord.roles.some((discord) => discord.id === role.roleId))
			.map((role) => ({ id: role.roleId, name: role.roleName })),
	];
	const channelOverrideRows = data.conversations
		.map((channel) => {
			const override = data.policy.channelOverrides?.[channel.channelId];
			const value = override ? JSON.stringify(override, null, 2) : "";

			return (
				'<div class="card"><strong>' +
				escapeHtml(channel.name ?? channel.channelId) +
				'</strong> <span class="faint">' +
				escapeHtml(channel.provider) +
				"</span>" +
				'<label for="channel-' +
				escapeHtml(channel.channelId) +
				'">Channel overrides (JSON, optional)</label><textarea id="channel-' +
				escapeHtml(channel.channelId) +
				'" name="channel:' +
				escapeHtml(channel.channelId) +
				'">' +
				escapeHtml(value) +
				"</textarea></div>"
			);
		})
		.join("");

	const access = section(
		"Access",
		[
			'<p class="muted">Whoever connected Discord, and the iMessage owner number, always have full access. Everyone else starts blocked until you map a role to a profile.</p>',
			'<form method="post" action="' + base + '/access/save">',
			'<label for="defaultProfile">Default profile for unmapped roles</label>',
			'<select id="defaultProfile" name="defaultProfile">',
			profiles
				.map((profile) => option(profile.id, profile.name, data.policy.defaultProfileId === profile.id))
				.join(""),
			"</select>",
			allRoles.length
				? '<div class="grid" style="margin-top:1rem">' +
					allRoles
						.map((role) => {
							const mapping = data.policy.roles.find((entry) => entry.roleId === role.id);
							const overrides = mapping?.overrides ? JSON.stringify(mapping.overrides, null, 2) : "";

							return (
								'<div class="card"><input type="hidden" name="rolename:' +
								escapeHtml(role.id) +
								'" value="' +
								escapeHtml(role.name ?? role.id) +
								'"><strong>' +
								escapeHtml(role.name ?? role.id) +
								'</strong><label for="role-' +
								escapeHtml(role.id) +
								'">Profile</label><select id="role-' +
								escapeHtml(role.id) +
								'" name="role:' +
								escapeHtml(role.id) +
								'"><option value="">Blocked</option>' +
								profiles
									.map((profile) =>
										option(
											profile.id,
											profile.name,
											mapping ? mapping.profileId === profile.id : false,
										),
									)
									.join("") +
								'</select><label for="overrides-' +
								escapeHtml(role.id) +
								'">Overrides (JSON, optional)</label><textarea id="overrides-' +
								escapeHtml(role.id) +
								'" name="overrides:' +
								escapeHtml(role.id) +
								'" placeholder="{&quot;invoke&quot;: true}">' +
								escapeHtml(overrides) +
								"</textarea></div>"
							);
						})
						.join("") +
					"</div>"
				: '<p class="faint">Connect Discord to see its roles.</p>',
			channelOverrideRows,
			'<button type="submit">Save access</button>',
			"</form>",
		].join(""),
	);

	const automationRows = data.automations.length
		? '<ul class="items">' +
			data.automations
				.map(
					(automation) =>
						"<li><div><code>" +
						escapeHtml(automation.name) +
						"</code> " +
						'<span class="faint">' +
						escapeHtml(automation.channelName ?? automation.channelId) +
						" · " +
						escapeHtml(automation.status) +
						"</span></div><div>" +
						'<form method="post" action="' +
						base +
						'/automations/toggle" class="inline"><input type="hidden" name="channelId" value="' +
						escapeHtml(automation.channelId) +
						'"><input type="hidden" name="automationID" value="' +
						escapeHtml(automation.id) +
						'"><input type="hidden" name="action" value="' +
						(automation.status === "paused" ? "resume" : "pause") +
						'"><button class="ghost" type="submit">' +
						(automation.status === "paused" ? "Resume" : "Pause") +
						"</button></form> " +
						'<form method="post" action="' +
						base +
						'/automations/remove" class="inline"><input type="hidden" name="channelId" value="' +
						escapeHtml(automation.channelId) +
						'"><input type="hidden" name="automationID" value="' +
						escapeHtml(automation.id) +
						'"><button class="ghost" type="submit">Delete</button></form>' +
						"</div></li>",
				)
				.join("") +
			"</ul>"
		: '<p class="muted">No automations. Ask Eryn to schedule something in a conversation.</p>';

	const oauthConsole = data.oauth?.integrationID === "opencode";
	const oauthCheckUrl = data.oauth
		? base +
			"/inference/oauth/check?integrationID=" +
			encodeURIComponent(data.oauth.integrationID) +
			"&attemptID=" +
			encodeURIComponent(data.oauth.attemptID)
		: undefined;
	const oauthCard = data.oauth
		? section(
				oauthConsole ? "Connect OpenCode Console" : "Finish provider sign-in",
				[
					'<p class="muted">' + escapeHtml(data.oauth.instructions) + "</p>",
					'<p><a class="button" href="' +
						escapeHtml(data.oauth.url) +
						'" target="_blank" rel="noreferrer">' +
						(oauthConsole ? "Open OpenCode Console" : "Open the provider sign-in page") +
						"</a></p>",
					data.oauth.mode === "auto" ? '<p class="faint">This page checks automatically.</p>' : "",
					'<p class="faint"><a href="' +
						escapeHtml(oauthCheckUrl ?? "#") +
						'">Check now</a></p>',
					'<details><summary class="faint">Have a code?</summary>',
					'<form method="post" action="' + base + '/inference/oauth/complete">',
					'<input type="hidden" name="integrationID" value="' + escapeHtml(data.oauth.integrationID) + '">',
					'<input type="hidden" name="attemptID" value="' + escapeHtml(data.oauth.attemptID) + '">',
					'<label for="oauthCode">Code</label>',
					'<input id="oauthCode" name="code" autocomplete="one-time-code">',
					'<button type="submit">Finish sign-in</button>',
					"</form></details>",
					'<form method="post" action="' + base + '/inference/oauth/cancel" class="inline">',
					'<input type="hidden" name="integrationID" value="' + escapeHtml(data.oauth.integrationID) + '">',
					'<input type="hidden" name="attemptID" value="' + escapeHtml(data.oauth.attemptID) + '">',
					'<button class="ghost" type="submit">Cancel</button>',
					"</form>",
				].join(""),
			)
		: "";

	const mcpState = data.mcp.length
		? '<ul class="items">' +
			data.mcp
				.map(
					(server) =>
						"<li><code>" +
						escapeHtml(server.name) +
						'</code><span class="pill">' +
						escapeHtml(server.status) +
						"</span>" +
						(server.error ? '<span class="faint">' + escapeHtml(server.error) + "</span>" : "") +
						"</li>",
				)
				.join("") +
			"</ul>"
		: "";

	const links = section(
		"MCP servers",
		[
			mcpState,
			data.links.length
				? '<ul class="items">' +
					data.links
						.map(
							(link) =>
								"<li><div><code>" +
								escapeHtml(link.name) +
								"</code> " +
								'<span class="faint">' +
								escapeHtml(link.url) +
								'</span></div><form method="post" action="' +
								base +
								'/links/remove" class="inline"><input type="hidden" name="id" value="' +
								escapeHtml(link.id) +
								'"><button class="ghost" type="submit">Remove</button></form>' +
								'<form method="post" action="' +
								base +
								'/links/test" class="inline"><input type="hidden" name="id" value="' +
								escapeHtml(link.id) +
								'"><button class="ghost" type="submit">Test</button></form></li>',
						)
						.join("") +
					"</ul>"
				: '<p class="muted">No MCP servers linked.</p>',
			'<form method="post" action="' + base + '/links/add">',
			'<label for="linkName">Name</label>',
			'<input id="linkName" name="name" placeholder="github" required>',
			'<label for="linkUrl">URL</label>',
			'<input id="linkUrl" name="url" type="url" placeholder="https://example.com/mcp" required>',
			'<label for="linkElicitation">Approvals</label>',
			'<select id="linkElicitation" name="elicitation"><option value="chat">In this chat</option><option value="browser">Browser</option><option value="agent">Agent</option><option value="off">Off</option></select>',
			'<label for="linkToken">Bearer token (optional)</label>',
			'<input id="linkToken" name="token" type="password" autocomplete="off">',
			'<button type="submit">Add server</button>',
			"</form>",
		].join(""),
	);

	const plugins = section(
		"Plugins",
		[
			data.plugins.length
				? '<ul class="items">' +
					data.plugins
						.map(
							(plugin) =>
								"<li><div><code>" +
								escapeHtml(plugin.name) +
								'</code> <span class="pill">' +
								escapeHtml(plugin.version) +
								(plugin.enabled ? "" : " · disabled") +
								'</span></div><div>' +
								'<form method="post" action="' +
								base +
								'/plugins/toggle" class="inline"><input type="hidden" name="id" value="' +
								escapeHtml(plugin.id) +
								'"><input type="hidden" name="enabled" value="' +
								(plugin.enabled ? "false" : "true") +
								'"><button class="ghost" type="submit">' +
								(plugin.enabled ? "Disable" : "Enable") +
								'</button></form> ' +
								'<form method="post" action="' +
								base +
								'/plugins/remove" class="inline"><input type="hidden" name="id" value="' +
								escapeHtml(plugin.id) +
								'"><button class="ghost" type="submit">Remove</button></form>' +
								"</div></li>",
						)
						.join("") +
					"</ul>"
				: '<p class="muted">No custom plugins.</p>',
			'<form method="post" action="' + base + '/plugins/add">',
			'<label for="pluginName">Name</label>',
			'<input id="pluginName" name="name" placeholder="notes" required>',
			'<label for="pluginCode">Module source</label>',
			'<textarea id="pluginCode" name="code" placeholder="export const tools = { ping: async () => &quot;pong&quot; }" required></textarea>',
			'<label><input type="checkbox" name="allowNetwork" value="1" style="width:auto"> Allow outbound network</label>',
			'<button type="submit">Add plugin</button>',
			"</form>",
		].join(""),
	);

	const reset = section(
		"Files",
		'<p class="muted">The server and channel workspaces live in durable storage. Reset removes every file and restores the seeded defaults. Credentials and conversation history are kept.</p>' +
			'<form method="post" action="' +
			base +
			'/reset"><button class="ghost" type="submit">Reset files</button></form>',
	);

	const body = [
		topBar({ email: data.email, back: "/app" }),
		'<main class="wrap" style="padding-top:2rem">',
		'<div class="row"><div><h1>' + escapeHtml(data.name) + "</h1>",
		'<p class="lead"><code>' + escapeHtml(data.id) + "</code> · " + (data.ready ? "agent running" : "agent idle") + "</p></div></div>",
		errorBox(data.error),
		okBox(data.ok),
		'<div class="grid" style="margin-top:1rem">',
		discord,
		imessage,
		"</div>",
		access,
		section("Conversations", channelRows),
		section("Automations", automationRows),
		discordChannels ? section("Add a Discord channel", discordChannels) : "",
		'<div class="grid" style="margin-top:1rem">',
		oauthCard,
		inference,
		links,
		"</div>",
		plugins,
		reset,
		"</main>",
		'<footer class="wrap">Eryn</footer>',
	].join("");

	return html(
		page({
			title: data.name,
			body,
			refresh: data.oauth ? 5 : undefined,
			refreshUrl: data.oauth ? oauthCheckUrl : undefined,
		}),
	);
}
