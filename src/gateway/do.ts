/**
 * The deployment-wide Discord gateway.
 *
 * One object holds the sharded socket and nothing else: Discord allows one
 * gateway connection per shard, so this is the one thing here that must be a
 * singleton. It forwards normalised messages to the server that bound the
 * guild (looked up in D1) and never builds an agent, so a socket restart
 * cannot interrupt a turn. Slash commands, buttons, and permission checks run
 * where they are needed, not here.
 */

import { KEYS, isCloud, log, optional } from "../config.ts";
import { InboundMessageSchema, asConnectionId, asConversationId, asGuildId } from "../core/schema.ts";
import { describeError } from "../errors.ts";
import { discordRest } from "../discord/api.ts";
import { guildBinding } from "../discord/guilds.ts";
import { handleInteraction } from "../discord/interactions.ts";
import type { LegacyGuild } from "../db/legacy.ts";
import { fromObject } from "../platform/clients.ts";
import { RpcObject } from "../platform/object.ts";
import { DiscordSocket } from "../discord/socket.ts";
import type {
	DiscordChannel,
	DiscordInteraction,
	DiscordGuildCreate,
	DiscordMessage,
	DiscordSocketHandlers,
} from "../discord/socket.ts";

const KEEPALIVE_MS = 120_000;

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

	/**
	 * Make sure the socket is up. The Worker's cron calls this, and so does the
	 * D1 import before it is done, so this must not read the database.
	 */
	async wake(): Promise<{ connected: boolean }> {
		await this.keepAlive();

		return { connected: this.socket?.open ?? false };
	}

	/** The guild bindings this object used to hold, for the one-off import into D1. */
	async exportGuilds(): Promise<LegacyGuild[]> {
		const [servers, connections] = await Promise.all([
			this.ctx.storage.list<string>({ prefix: KEYS.guildIndex }),
			this.ctx.storage.list<string>({ prefix: KEYS.guildConnection }),
		]);

		return [...servers].flatMap(([key, serverId]) => {
			const guildId = key.slice(KEYS.guildIndex.length);
			const connectionId = connections.get(KEYS.guildConnection + guildId);

			return connectionId ? [{ guildId, serverId, connectionId }] : [];
		});
	}

	private async keepAlive(): Promise<void> {
		if (this.restartPending) return;

		// The hosted deployment is deprecated, and its bot no longer listens for
		// messages. Close a socket an earlier deploy opened and stop the keep-alive.
		// Slash commands still arrive over HTTP. A self-hosted deployment is unchanged.
		if (isCloud(this.env)) {
			this.socket?.stop();
			this.socket = undefined;
			await this.ctx.storage.deleteAlarm();

			return;
		}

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
		return fromObject(this.env, this.origin).server(serverId);
	}
}
