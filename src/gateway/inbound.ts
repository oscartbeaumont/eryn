/**
 * What the bot does with the events its Discord gateway connection delivers.
 *
 * It holds no connection and lives in no object: the relay that does hold the
 * connection (see `./relay.ts`) creates one per run and hands it every event.
 * Messages go to the server that bound the guild, looked up in D1.
 */

import { log } from "../config.ts";
import { InboundMessageSchema, asConnectionId, asConversationId, asGuildId } from "../core/schema.ts";
import { describeError } from "../errors.ts";
import type { discordRest } from "../discord/api.ts";
import { guildBinding } from "../discord/guilds.ts";
import { handleInteraction } from "../discord/interactions.ts";
import type { Peers } from "../platform/clients.ts";
import type {
	DiscordChannel,
	DiscordInteraction,
	DiscordGuildCreate,
	DiscordMessage,
	DiscordSocketHandlers,
} from "../discord/socket.ts";

/** The commands this build registers. */
export const COMMANDS = [
	{
		type: 1,
		name: "eryn",
		description: "Eryn",
		options: [
			{ type: 1, name: "setup", description: "Open this server's settings" },
			{ type: 1, name: "stop", description: "Stop the current run" },
			{ type: 1, name: "compact", description: "Compact this conversation" },
			{ type: 1, name: "connect", description: "Connect your accounts to this server's MCP servers" },
			{ type: 1, name: "link", description: "Link your Discord account to your Eryn account" },
			{ type: 1, name: "unlink", description: "Unlink your Discord account from your Eryn account" },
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

export class DiscordInbound {
	private readonly running = new Set<Promise<void>>();

	private readonly env: Env;
	private readonly rest: ReturnType<typeof discordRest>;
	private readonly botUserId: string;
	private readonly peers: Peers;
	private readonly origin: string | undefined;

	constructor(env: Env, rest: ReturnType<typeof discordRest>, botUserId: string, peers: Peers, origin: string | undefined) {
		this.env = env;
		this.rest = rest;
		this.botUserId = botUserId;
		this.peers = peers;
		this.origin = origin;
	}

	readonly handlers: DiscordSocketHandlers = {
		onMessage: (message) => this.track(() => this.onMessage(message)),
		onInteraction: (interaction) => this.track(() => this.onInteraction(interaction)),
		onGuild: (guild) => this.track(() => this.onGuild(guild)),
		onGuildUpdate: (guild) => this.track(() => this.onGuild(guild)),
		onThreadCreate: (thread) => this.track(() => this.onChannel(thread)),
		onChannelUpdate: (channel) => this.track(() => this.onChannel(channel)),
		onChannelDelete: () => undefined,
	};

	/** Wait for every event still being handed on, such as a message on its way to a server. */
	async settled(): Promise<void> {
		while (this.running.size > 0) await Promise.allSettled(this.running);
	}

	private track(run: () => Promise<void>): void {
		const task = run().catch((error: unknown) => log("gateway", describeError(error)));

		this.running.add(task);
		void task.finally(() => this.running.delete(task));
	}

	private async onMessage(message: DiscordMessage): Promise<void> {
		if (isBot(message) || !message.guild_id) return;

		const binding = await guildBinding(this.env, message.guild_id);

		if (!binding) return;
		const { serverId, connectionId } = binding;
		const mentioned = (message.mentions ?? []).some((user) => user.id === this.botUserId);
		const text = message.content ?? "";

		if (!mentioned && !text.trim() && (message.attachments?.length ?? 0) === 0) return;
		const channelName = await this.channelName(message.guild_id, message.channel_id);
		const outbound = InboundMessageSchema.make({
			id: message.id,
			provider: "discord",
			connectionId: connectionId ? asConnectionId(connectionId) : undefined,
			guildId: asGuildId(message.guild_id),
			channel: asConversationId(message.channel_id),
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

	/** An interaction delivered over the socket, when no endpoint is configured. */
	private async onInteraction(interaction: DiscordInteraction): Promise<void> {
		await handleInteraction(this.env, interaction, { origin: this.origin, server: (serverId) => this.server(serverId) });
	}

	private server(serverId: string) {
		return this.peers.server(serverId);
	}
}
