/**
 * The deployment-wide Discord gateway.
 *
 * One object holds the sharded socket and nothing else. It maps a guild to the
 * Eryn server that bound it and forwards normalised messages to that server's
 * `inbound` method. It also keeps the per-guild permission cache the Discord
 * provider asks for its speaker checks. It never builds an agent, so a socket
 * restart cannot interrupt a turn.
 */

import { KEYS, configuredOrigin, log, optional } from "../config.ts";
import { InboundMessageSchema } from "../core/schema.ts";
import { botError, describeError } from "../errors.ts";
import { discordRest } from "../discord/api.ts";
import { fromObject } from "../platform/clients.ts";
import { RpcObject } from "../platform/object.ts";
import { DiscordAuthority } from "../discord/authority.ts";
import { DiscordSocket } from "../discord/socket.ts";
import type { DiscordModal } from "../discord/components.ts";
import type {
	DiscordChannel,
	DiscordGuildCreate,
	DiscordInteraction,
	DiscordMessage,
	DiscordSocketHandlers,
} from "../discord/socket.ts";
import type { ChannelRef } from "../providers/types.ts";

/** A speaker's Discord capabilities in one channel. */
export type Capabilities = Awaited<ReturnType<DiscordAuthority["scopeCapabilities"]>>;

const KEEPALIVE_MS = 120_000;

/** Text and announcement channels: the ones a conversation can happen in. */
const TEXT_TYPES = new Set([0, 5]);

/** The commands this build registers. */
const COMMANDS = [
	{
		type: 1,
		name: "eryn",
		description: "Eryn",
		options: [
			{ type: 1, name: "setup", description: "Open this server's settings" },
			{ type: 1, name: "stop", description: "Stop the current run" },
			{ type: 1, name: "compact", description: "Compact this conversation" },
			{
				type: 1,
				name: "command",
				description: "Run an OpenCode command",
				options: [
					{ type: 3, name: "name", description: "Command name", required: true },
					{ type: 3, name: "arguments", description: "Arguments", required: false },
				],
			},
			{ type: 1, name: "commands", description: "List OpenCode commands" },
			{ type: 1, name: "policy", description: "Open access settings" },
			{ type: 1, name: "reset", description: "Open file reset settings" },
			{ type: 1, name: "help", description: "How to use Eryn" },
		],
	},
] as const;

function subOptions(interaction: DiscordInteraction) {
	return interaction.data?.options?.[0]?.options ?? [];
}

function optionValue(
	options: readonly { readonly name?: string; readonly value?: unknown }[],
	name: string,
): string | undefined {
	const value = options.find((option) => option.name === name)?.value;

	return typeof value === "string" ? value : undefined;
}

function isBot(message: DiscordMessage): boolean {
	return message.author?.bot === true || message.webhook_id !== undefined;
}

function attachmentsOf(message: DiscordMessage) {
	// A reply often asks about the screenshot in the message above, so the
	// referenced files count too.
	const files = [...(message.attachments ?? []), ...(message.referenced_message?.attachments ?? [])];
	const seen = new Set<string>();

	return files.flatMap((file) => {
		const url = file.url ?? file.proxy_url;

		if (!url || seen.has(url)) return [];
		seen.add(url);

		return [{ url, name: file.filename, contentType: file.content_type, size: file.size }];
	});
}

export class Gateway extends RpcObject {
	private readonly token: string;
	private readonly rest: ReturnType<typeof discordRest>;
	private socket: DiscordSocket | undefined;
	private botUserId: string | undefined;
	private commandsRegistered = false;
	private active = 0;

	constructor(state: DurableObjectState, env: Env) {
		super(state, env);
		this.token = optional(env, "DISCORD_BOT_TOKEN") ?? "";
		this.rest = discordRest(this.token);
		void state.blockConcurrencyWhile(() => this.keepAlive());
	}

	private readonly handlers: DiscordSocketHandlers = {
		onMessage: (message) => this.track(() => this.onMessage(message)),
		onInteraction: (interaction) => this.track(() => this.onInteraction(interaction)),
		onGuild: (guild) => this.track(() => this.onGuild(guild)),
		onGuildUpdate: (guild) => this.track(() => this.onGuild(guild)),
		onThreadCreate: (thread) => this.track(() => this.onChannel(thread)),
		onChannelUpdate: (channel) => this.track(() => this.onChannel(channel)),
		onChannelDelete: () => undefined,
	};

	private track(run: () => Promise<void>): void {
		this.active += 1;
		void run()
			.catch((error: unknown) => log("gateway", describeError(error)))
			.finally(() => {
				this.active -= 1;
			});
	}

	override async alarm(): Promise<void> {
		if (this.restartPending) {
			// A message being forwarded finishes before the socket goes.
			if (this.active > 0) return await this.ctx.storage.setAlarm(Date.now() + 5_000);

			return await super.alarm();
		}

		await this.keepAlive();
	}

	/** Make sure the socket is up. The Worker's cron calls this. */
	async wake(): Promise<{ connected: boolean; guilds: number }> {
		await this.keepAlive();
		const index = await this.ctx.storage.list<string>({ prefix: KEYS.guildIndex });

		return { connected: this.socket?.open ?? false, guilds: index.size };
	}

	/** One interaction the Worker verified. */
	async interaction(interaction: DiscordInteraction): Promise<void> {
		await this.knownOrigin();
		await this.onInteraction(interaction);
	}

	/** Route a guild's messages to one Eryn server connection. */
	async register(guildId: string, serverId: string, connectionId: string): Promise<void> {
		const owner = await this.ctx.storage.get<string>(KEYS.guildIndex + guildId);

		if (owner && owner !== serverId) throw botError("That Discord server is already connected to another Eryn server.");
		await this.ctx.storage.put(KEYS.guildIndex + guildId, serverId);
		await this.ctx.storage.put(KEYS.guildConnection + guildId, connectionId);
		await this.ensureCommands();
	}

	/** Stop routing a guild after its connection is removed. */
	async unregister(guildId: string): Promise<void> {
		await this.ctx.storage.delete(KEYS.guildIndex + guildId);
		await this.ctx.storage.delete(KEYS.guildConnection + guildId);
	}

	/**
	 * What a member may do in one channel of a guild, or undefined when the
	 * channel is not in that guild: a channel elsewhere is not this server's to
	 * grant, whatever the member may do there.
	 */
	async authority(guildId: string, userId: string, channelId: string): Promise<Capabilities | undefined> {
		const channel = await this.rest.channel(channelId).catch(() => undefined);

		if (channel?.guild_id !== guildId) return undefined;

		return await this.authorityFor(guildId).scopeCapabilities(userId, channel);
	}

	/** The text channels or active threads in a guild that a member can see. */
	async visible(guildId: string, userId: string, kind: "channels" | "threads"): Promise<ChannelRef[]> {
		const listed =
			kind === "channels"
				? (await this.rest.guildChannels(guildId)).filter((channel) => TEXT_TYPES.has(channel.type ?? 0))
				: await this.rest.activeThreads(guildId);
		const visible = await this.authorityFor(guildId).filterVisible(userId, listed);

		return visible.map((channel) => ({ id: channel.id, name: channel.name ?? "" }));
	}

	/** The permission cache for one guild, shared by every check against it. */
	private authorityFor(guildId: string): DiscordAuthority {
		let authority = this.authorities.get(guildId);

		if (!authority) {
			authority = new DiscordAuthority(this.rest, guildId);
			this.authorities.set(guildId, authority);
		}

		return authority;
	}

	/** Whether the person who ran a slash command holds a capability here. */
	private async mayManage(
		interaction: DiscordInteraction,
		guildId: string,
		capability: "manage" | "send",
	): Promise<boolean> {
		const actor = interaction.member?.user?.id ?? interaction.user?.id;
		const channelId = interaction.channel_id;

		if (!actor || !channelId) return false;
		const channel = await this.rest.channel(channelId).catch(() => undefined);

		if (!channel) return false;
		const capabilities = await this.authorityFor(guildId).scopeCapabilities(actor, channel);

		return capabilities[capability];
	}

	private async keepAlive(): Promise<void> {
		if (this.restartPending) return;
		if (!this.token) return;

		if (!this.socket) {
			try {
				const me = await this.rest.me();

				this.botUserId = me.id;
				const shards = await this.rest.gatewayShards().catch(() => 1);

				this.socket = new DiscordSocket(this.token, (message) => log("gateway", message), this.handlers, shards);
				this.socket.ensure();
				log("gateway", "signed in as " + (me.username ?? me.id));
			} catch (error) {
				log("gateway", "could not start: " + describeError(error));
			}
		} else {
			// Cloudflare drops an outbound WebSocket after 15 minutes, and the
			// object becomes evictable with it. Recycle on our own schedule so
			// no message falls into the gap.
			if (this.socket.stale) this.socket.recycle();
			else this.socket.ensure();
		}

		await this.ensureCommands();
		await this.ctx.storage.setAlarm(Date.now() + (this.socket?.open ? KEEPALIVE_MS : 10_000));
	}

	private async ensureCommands(): Promise<void> {
		if (this.commandsRegistered || !this.botUserId) return;

		try {
			const registered = (await this.rest.listCommands(this.botUserId)) ?? [];
			const current = JSON.stringify(
				registered.map((command) => ({
					name: command.name,
					description: command.description,
					options: command.options,
				})),
			);
			const desired = JSON.stringify(COMMANDS);

			if (current !== desired) {
				await this.rest.overwriteCommands(this.botUserId, COMMANDS);
				log("gateway", "registered the /eryn command");
			}

			this.commandsRegistered = true;
		} catch (error) {
			log("gateway", "could not register commands: " + describeError(error));
		}
	}

	// --- Inbound ---------------------------------------------------------------

	private async onMessage(message: DiscordMessage): Promise<void> {
		if (isBot(message) || !message.guild_id || !this.botUserId) return;

		const serverId = await this.ctx.storage.get<string>(KEYS.guildIndex + message.guild_id);

		if (!serverId) return;
		const connectionId = await this.ctx.storage.get<string>(KEYS.guildConnection + message.guild_id);
		const mentioned = (message.mentions ?? []).some((user) => user.id === this.botUserId);
		const text = message.content ?? "";

		if (!mentioned && !text.trim() && (message.attachments?.length ?? 0) === 0) return;
		const channelName = await this.channelName(message.guild_id, message.channel_id);
		const outbound = InboundMessageSchema.make({
			id: message.id,
			provider: "discord",
			connectionId,
			guildId: message.guild_id,
			channel: message.channel_id,
			author: {
				id: message.author?.id ?? "unknown",
				name: message.member?.nick ?? message.author?.global_name ?? message.author?.username ?? "unknown",
				handle: message.author?.username,
				bot: message.author?.bot === true,
				roles: await this.rolesFor(message.guild_id, message.author?.id ?? ""),
			},
			text: mentioned ? text.replaceAll(new RegExp("<@!?" + this.botUserId + ">", "g"), "").trim() : text,
			attachments: attachmentsOf(message),
			mentions: (message.mentions ?? []).map((user) => ({
				id: user.id,
				name: user.global_name ?? user.username ?? user.id,
				handle: user.username,
				bot: user.bot === true,
			})),
			replyTo: message.message_reference?.message_id,
			createdAt: Date.now(),
			addressed: mentioned,
			channelName,
		});

		await this.server(serverId).inbound(outbound);
	}

	private channelNames = new Map<string, string>();

	private readonly roleCache = new Map<string, { expires: number; roles: string[] }>();
	private readonly authorities = new Map<string, DiscordAuthority>();

	/** The member's role ids, cached briefly so a conversation does not cost a REST call per message. */
	private async rolesFor(guildId: string, userId: string): Promise<string[]> {
		const key = guildId + ":" + userId;
		const cached = this.roleCache.get(key);

		if (cached && cached.expires > Date.now()) return cached.roles;

		try {
			const member = await this.rest.guildMember(guildId, userId);
			const roles = member?.roles ?? [];

			this.roleCache.set(key, { expires: Date.now() + 60_000, roles });

			return roles;
		} catch {
			return [];
		}
	}

	private async channelName(guildId: string, channelId: string): Promise<string | undefined> {
		const cached = this.channelNames.get(channelId);

		if (cached) return cached;

		try {
			const channel = await this.rest.channel(channelId);
			const name = channel?.name;

			if (name) this.channelNames.set(channelId, name);

			return name;
		} catch {
			return undefined;
		}
	}

	private async onGuild(guild: DiscordGuildCreate): Promise<void> {
		if (guild.unavailable) return;
		log("gateway", "in guild " + guild.id + (guild.name ? " (" + guild.name + ")" : ""));
	}

	private async onChannel(channel: DiscordChannel): Promise<void> {
		if (channel.name) this.channelNames.set(channel.id, channel.name);
	}

	private async onInteraction(interaction: DiscordInteraction): Promise<void> {
		if (interaction.type === 3) return await this.onComponent(interaction);
		if (interaction.type === 5) return await this.onModal(interaction);
		if (interaction.type !== 2) return;
		const guildId = interaction.guild_id;
		const name = interaction.data?.name;

		if (name !== "eryn" || !guildId) return;
		const sub = interaction.data?.options?.[0]?.name ?? "help";
		const serverId = await this.ctx.storage.get<string>(KEYS.guildIndex + guildId);
		const origin = configuredOrigin(this.env) ?? this.origin;

		if (sub === "setup") {
			const target = serverId
				? (origin ? origin + "/console/servers/" + serverId : "(Open the Eryn site to finish setup.)")
				: origin
					? origin + "/console"
					: "(Open the Eryn site to create a server.)";

			await this.rest.interactionReply(
				interaction.id,
				interaction.token,
				serverId
					? "Configure this server at " + target
					: "Connect this Discord server by creating an Eryn server at " + target,
			);

			return;
		}

		if (sub === "compact") {
			if (!(await this.mayManage(interaction, guildId, "manage"))) {
				return await this.rest.interactionReply(
					interaction.id,
					interaction.token,
					"Your Discord permissions do not allow compacting this conversation.",
				);
			}

			if (serverId && interaction.channel_id) await this.server(serverId).compact(interaction.channel_id);
			await this.rest.interactionReply(interaction.id, interaction.token, "Compacting this conversation.");

			return;
		}

		if (sub === "command") {
			if (!(await this.mayManage(interaction, guildId, "manage"))) {
				return await this.rest.interactionReply(
					interaction.id,
					interaction.token,
					"Your Discord permissions do not allow running commands here.",
				);
			}

			const commandName = optionValue(subOptions(interaction), "name");
			const argumentsText = optionValue(subOptions(interaction), "arguments") ?? "";

			if (!serverId || !commandName || !interaction.channel_id) {
				await this.rest.interactionReply(interaction.id, interaction.token, "Name the command to run.");

				return;
			}

			const started = await this.server(serverId)
				.command(interaction.channel_id, commandName, argumentsText)
				.catch(() => false);

			await this.rest.interactionReply(
				interaction.id,
				interaction.token,
				started ? "Running " + commandName + "." : "That command could not be started.",
			);

			return;
		}

		if (sub === "commands") {
			if (!serverId || !interaction.channel_id) {
				await this.rest.interactionReply(interaction.id, interaction.token, "Connect this server first.");

				return;
			}

			const commands = await this.server(serverId).commands(interaction.channel_id);
			const text = commands.length
				? commands.map((command) => "/eryn command " + command.name).join("\n")
				: "No commands in this project.";

			await this.rest.interactionReply(interaction.id, interaction.token, text);

			return;
		}

		if (sub === "policy" || sub === "reset") {
			const target = serverId && origin ? origin + "/console/servers/" + serverId : "(Open the Eryn site.)";

			await this.rest.interactionReply(
				interaction.id,
				interaction.token,
				"Configure " + sub + " at " + target,
			);

			return;
		}

		if (sub === "stop") {
			if (!(await this.mayManage(interaction, guildId, "send"))) {
				return await this.rest.interactionReply(
					interaction.id,
					interaction.token,
					"Your Discord permissions do not allow stopping runs here.",
				);
			}

			if (serverId && interaction.channel_id) await this.server(serverId).interrupt(interaction.channel_id);
			await this.rest.interactionReply(interaction.id, interaction.token, "Stopped.");

			return;
		}

		await this.rest.interactionReply(
			interaction.id,
			interaction.token,
			"Eryn is configured from the web app, not with slash commands. Use /eryn setup for a link.",
		);
	}

	/** A button on an approval message. */
	private async onComponent(interaction: DiscordInteraction): Promise<void> {
		const customId = interaction.data?.custom_id ?? "";

		if (customId.startsWith("form:")) {
			return await this.onFormButton(interaction, customId.slice("form:".length));
		}

		const prefix = "approval:";

		if (!customId.startsWith(prefix)) return;
		const [, id, decision] = customId.slice(prefix.length).split(":");

		if (!id || (decision !== "once" && decision !== "always" && decision !== "block")) return;

		const guildId = interaction.guild_id;
		const serverId = guildId
			? await this.ctx.storage.get<string>(KEYS.guildIndex + guildId)
			: undefined;
		const userId = interaction.member?.user?.id ?? interaction.user?.id;

		if (!serverId) {
			await this.rest.interactionReply(interaction.id, interaction.token, "This approval is no longer connected.");

			return;
		}

		await this.server(serverId).approval(id, decision, userId);
		await this.rest.interactionDeferUpdate(interaction.id, interaction.token);
	}

	/** The "Fill form" button opens a Discord modal. */
	private async onFormButton(interaction: DiscordInteraction, approvalId: string): Promise<void> {
		const guildId = interaction.guild_id;
		const serverId = guildId
			? await this.ctx.storage.get<string>(KEYS.guildIndex + guildId)
			: undefined;

		if (!serverId) {
			await this.rest.interactionReply(interaction.id, interaction.token, "This form is no longer connected.");

			return;
		}

		const definition = await this.server(serverId).formDefinition(approvalId);
		const fields = definition?.fields ?? [];

		if (!definition || fields.length === 0 || fields.length > 5) {
			await this.rest.interactionReply(interaction.id, interaction.token, "This form is no longer available.");

			return;
		}

		const inputs = fields.map((field) => ({
			type: 4 as const,
			custom_id: field.key,
			label: (field.title ?? field.key).slice(0, 45) || "Answer",
			style: field.type === "string" ? (2 as const) : (1 as const),
			required: field.required,
			max_length: field.type === "string" ? 4_000 : 100,
		}));
		const modal: DiscordModal = {
			custom_id: "form:" + approvalId,
			title: definition.title.slice(0, 45),
			components: inputs.map((input) => ({ type: 1, components: [input] })),
		};

		await this.rest.interactionModal(interaction.id, interaction.token, modal);
	}

	/** A submitted form modal. */
	private async onModal(interaction: DiscordInteraction): Promise<void> {
		const customId = interaction.data?.custom_id ?? "";

		if (!customId.startsWith("form:")) return;
		const approvalId = customId.slice("form:".length);
		const guildId = interaction.guild_id;
		const serverId = guildId
			? await this.ctx.storage.get<string>(KEYS.guildIndex + guildId)
			: undefined;

		if (!serverId) return;
		const values: Record<string, string> = {};

		for (const row of interaction.data?.components ?? []) {
			for (const component of row.components ?? []) {
				if (typeof component.custom_id === "string" && typeof component.value === "string") {
					values[component.custom_id] = component.value;
				}
			}
		}

		const userId = interaction.member?.user?.id ?? interaction.user?.id;

		await this.server(serverId).formSubmit(approvalId, values, userId);
		await this.rest.interactionDeferUpdate(interaction.id, interaction.token);
	}

	private server(serverId: string) {
		return fromObject(this.env, configuredOrigin(this.env) ?? this.origin).server(serverId);
	}
}
