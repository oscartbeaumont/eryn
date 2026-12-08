/**
 * The messaging data plane.
 *
 * Hub is the only object that knows how a conversation is addressed. It stores
 * provider configuration, the access policy, conversation bindings, and a
 * replayable event log, and it serves the MCP event stream the agent
 * subscribes to. Every surface-specific action goes through a
 * {@link MessagingProvider}, so nothing here checks which surface a
 * conversation is on. It never builds an OpenCode host, so a tool call cannot
 * re-enter the object that is waiting on it.
 */

import { Schema } from "effect";

import { capture } from "../analytics.ts";
import type { AnalyticsValue } from "../analytics.ts";
import { KEYS, log } from "../config.ts";
import { cursor as newCursor, newId } from "../core/ids.ts";
import {
	ChannelBindingSchema,
	InboundMessageSchema,
	MessagingConfigSchema,
	MessagingConnectionSchema,
} from "../core/schema.ts";
import type {
	Attachment,
	ChannelBinding,
	InboundMessage,
	MessagingConfig,
	MessagingConnection,
	ProviderKind,
} from "../core/schema.ts";
import { recordStore } from "../core/store.ts";
import {
	PrincipalRecordSchema,
	ServerPolicySchema,
	canUseChannel,
	defaultPolicy,
	ownerPermissions,
	permissionsFor,
} from "../core/policy.ts";
import type { PermissionSet, PrincipalRecord, ServerPolicy } from "../core/policy.ts";
import type { RecordStore } from "../core/store.ts";
import { RpcObject } from "../platform/object.ts";
import { discordProvider } from "../providers/discord.ts";
import { imessageProvider, sameNumber } from "../providers/imessage.ts";
import type { Capability, ChannelRef, MessageAction, MessagingProvider } from "../providers/types.ts";
import { BotError, botError, classifyError, describeError } from "../errors.ts";

/** A frame on the raw SSE stream Hub serves to the Worker's MCP route. */
type Frame =
	| { type: "active"; cursor: string | null; truncated: boolean }
	| { type: "event"; eventId: string; name: string; timestamp: string; data: unknown; cursor: string }
	| { type: "heartbeat"; cursor: string | null };

interface RecordedEvent {
	readonly cursor: string;
	readonly eventId: string;
	readonly name: string;
	readonly timestamp: string;
	readonly data: unknown;
}

interface Subscriber {
	readonly channel: string | undefined;
	readonly write: (frame: Frame) => void;
	ready: boolean;
	pending: Frame[];
}

/** The conversation and speaker behind a tool call, when it came from a turn. */
interface Turn {
	readonly channel?: string;
	readonly speaker?: PrincipalRecord;
}

export interface SendInput {
	/** Empty to send to the turn's own conversation. */
	readonly channel: string;
	readonly text: string;
	readonly attachments?: readonly Attachment[];
	readonly replyTo?: string;
	readonly actions?: readonly MessageAction[];
}

/** Everything the agent can ask a surface to do beyond sending a message. */
export type HubAction =
	| "react"
	| "edit"
	| "remove"
	| "pin"
	| "startThread"
	| "archiveThread"
	| "joinThread"
	| "leaveThread"
	| "listChannels"
	| "listThreads"
	| "joinChannel"
	| "leaveChannel";

export interface ActInput {
	readonly action: HubAction;
	readonly channel?: string;
	readonly thread?: string;
	readonly messageId?: string;
	readonly emoji?: string;
	readonly text?: string;
	readonly title?: string;
}

export interface ActResult {
	/** A listing, for `listChannels` and `listThreads`. */
	readonly channels?: readonly ChannelRef[];
	/** The new conversation, for `startThread`. */
	readonly channel?: string;
}

/** The non-secret iMessage fields the console may show. */
export interface PublicImessageConnection {
	readonly fromNumber: string;
	readonly ownerNumber?: string;
	/** Present for connections created after multi-connection support. */
	readonly webhookToken?: string;
}

/** What the settings page may show about a connection: no API secrets. */
export interface PublicMessagingConnection {
	readonly id: string;
	readonly kind: ProviderKind;
	readonly name: string;
	readonly createdAt: number;
	readonly discord?: { readonly guildId: string; readonly guildName?: string };
	readonly imessage?: PublicImessageConnection;
}

/** A connection removed from a server, with the conversations it owned. */
export interface RemovedMessagingConnection {
	readonly kind: ProviderKind;
	readonly channels: readonly string[];
	readonly guildId?: string;
}

/** The capability each action needs from the speaker, on surfaces that check. */
const NEEDS: Partial<Record<HubAction, Capability>> = {
	react: "react",
	edit: "manage",
	remove: "manage",
	pin: "manage",
	startThread: "createThread",
	archiveThread: "manage",
	joinThread: "read",
	leaveThread: "read",
	joinChannel: "read",
	leaveChannel: "manage",
};

/** How long a message is kept for replay. */
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

const HEARTBEAT_MS = 20_000;

const encoder = new TextEncoder();

function frameText(frame: Frame): Uint8Array {
	return encoder.encode(`data: ${JSON.stringify(frame)}\n\n`);
}

function newBinding(
	provider: ProviderKind,
	connectionId: string | undefined,
	externalId: string,
	source: ChannelBinding["source"],
	name?: string,
): ChannelBinding {
	return { provider, connectionId, externalId, name, source, enabled: true, createdAt: Date.now() };
}

const LEGACY_DISCORD = "legacy-discord";
const LEGACY_IMESSAGE = "legacy-imessage";

export class Hub extends RpcObject {
	private readonly serverId: string;
	private readonly store: RecordStore;
	private readonly subscribers = new Set<Subscriber>();

	constructor(state: DurableObjectState, env: Env) {
		super(state, env);
		this.serverId = state.id.name ?? "";
		this.store = recordStore(state.storage, env.ENCRYPTION_KEY);
		state.storage.sql.exec(
			`CREATE TABLE IF NOT EXISTS event (
				seq INTEGER PRIMARY KEY AUTOINCREMENT,
				cursor TEXT NOT NULL UNIQUE,
				channel TEXT NOT NULL,
				payload TEXT NOT NULL,
				created INTEGER NOT NULL
			)`,
		);
		state.storage.sql.exec("CREATE INDEX IF NOT EXISTS event_channel ON event (channel, seq)");
		// Only arm when nothing is scheduled. Re-arming on every cold start
		// pushes the retention sweep into the future forever.
		void state.storage.getAlarm().then((at) => (at === null ? state.storage.setAlarm(Date.now() + DAY_MS) : undefined));
	}

	/** Coarse product analytics for this server; never blocks the call. */
	private track(event: string, properties: Record<string, AnalyticsValue> = {}): void {
		this.ctx.waitUntil(capture(this.env, event, properties, { serverId: this.serverId }));
	}

	// --- Conversations --------------------------------------------------------

	private async binding(externalId: string): Promise<ChannelBinding | undefined> {
		return await this.store.plain(KEYS.channel + externalId, ChannelBindingSchema);
	}

	private async putBinding(binding: ChannelBinding): Promise<void> {
		await this.store.putPlain(KEYS.channel + binding.externalId, ChannelBindingSchema, binding);
	}

	/** Bind a conversation from the settings page. */
	async bind(connectionId: string, externalId: string, name?: string): Promise<ChannelBinding> {
		const connection = await this.connection(connectionId);

		if (!connection) throw botError("Connect that surface before adding its conversations.");
		const surface = await this.providerForConnection(connection);

		// The bot token is deployment-wide, so a channel id alone proves nothing:
		// a surface that can say which channels belong to this server must agree.
		const lookup = surface.operations.lookup;
		const found = lookup ? await lookup(externalId).catch(() => undefined) : { id: externalId };

		if (!found) throw botError("That conversation is not part of this server's connected workspace.");
		const existing = await this.binding(externalId);
		const binding: ChannelBinding = existing
			? {
					...existing,
					connectionId: connection.id,
					provider: connection.kind,
					name: name ?? existing.name,
					enabled: true,
				}
			: newBinding(connection.kind, connection.id, externalId, "manual", name ?? found.name);

		await this.putBinding(binding);

		return binding;
	}

	async unbind(externalId: string): Promise<void> {
		await this.store.remove(KEYS.channel + externalId);
	}

	/** Every bound conversation, oldest first. */
	async channels(): Promise<ChannelBinding[]> {
		const bindings = await this.store.listPlain(KEYS.channel, ChannelBindingSchema);

		return bindings.sort((a, b) => a.createdAt - b.createdAt);
	}

	/** The conversation an OpenCode session is working in. */
	async sessionChannel(sessionID: string): Promise<string | undefined> {
		return await this.ctx.storage.get<string>(KEYS.channelSession + sessionID);
	}

	/** Remember which conversation a session works in, so a tool call can default to it. */
	async rememberSession(sessionID: string, channel: string): Promise<void> {
		await this.ctx.storage.put(KEYS.channelSession + sessionID, channel);
	}

	// --- Policy and turn context ----------------------------------------------

	/** The access policy. Hub owns it because every inbound message is checked here. */
	async policy(): Promise<ServerPolicy> {
		return (await this.store.plain(KEYS.policy, ServerPolicySchema)) ?? defaultPolicy();
	}

	async setPolicy(policy: ServerPolicy): Promise<void> {
		await this.store.putPlain(KEYS.policy, ServerPolicySchema, policy);
	}

	/**
	 * The principal for a session: the speaker frozen when its turn started.
	 *
	 * Reading the channel's latest speaker instead would let whoever posts next
	 * in the channel change the permissions of a turn already running.
	 */
	async context(sessionID: string): Promise<PrincipalRecord | undefined> {
		const channel = await this.sessionChannel(sessionID);

		if (!channel) return undefined;

		return (
			(await this.store.plain(KEYS.sessionPrincipal + sessionID, PrincipalRecordSchema)) ??
			(await this.store.plain(KEYS.principal + channel, PrincipalRecordSchema))
		);
	}

	/** Freeze the channel's current speaker as the principal for this session's turn. */
	async bindPrincipal(sessionID: string, channel: string): Promise<void> {
		const principal = await this.store.plain(KEYS.principal + channel, PrincipalRecordSchema);

		if (principal) await this.store.putPlain(KEYS.sessionPrincipal + sessionID, PrincipalRecordSchema, principal);
	}

	/**
	 * A trigger turn speaks as the owner who created the URL.
	 *
	 * Messaging tools stay blocked: the caller reads the assistant's final text
	 * from the trigger tool result, not from a Discord or iMessage message.
	 */
	async bindTriggerPrincipal(
		sessionID: string,
		channel: string,
		triggerId: string,
		triggerName: string,
	): Promise<void> {
		const permissions: PermissionSet = {
			invoke: true,
			channels: [channel],
			tools: { "*": "allow", send_message: "block", eryn_send_message: "block" },
			mcp: { "*": "allow", send_message: "block", eryn_send_message: "block" },
			crossChannel: "block",
			admin: false,
		};

		await this.store.putPlain(KEYS.sessionPrincipal + sessionID, PrincipalRecordSchema, {
			channel,
			authorId: "trigger:" + triggerId,
			name: triggerName,
			roles: [],
			permissions,
			updatedAt: Date.now(),
		});
		await this.ctx.storage.put(KEYS.triggerSession + sessionID, { channel, triggerId });
	}

	/** Remove a trigger turn's frozen principal once the turn is over. */
	async clearTriggerPrincipal(sessionID: string, triggerId: string): Promise<void> {
		const current = await this.ctx.storage.get<{ readonly channel: string; readonly triggerId: string }>(
			KEYS.triggerSession + sessionID,
		);

		// A newer trigger or a real message may already own this session.
		if (!current || current.triggerId !== triggerId) return;
		await this.store.remove(KEYS.sessionPrincipal + sessionID);
		await this.ctx.storage.delete(KEYS.triggerSession + sessionID);
	}

	/**
	 * A real message ends any trigger authority in that conversation. The next
	 * turn then resolves through the channel's current speaker again.
	 */
	private async clearTriggerPrincipals(channel: string): Promise<void> {
		const prefix = KEYS.triggerSession;
		const entries = await this.ctx.storage.list<{ readonly channel: string; readonly triggerId: string }>({
			prefix,
		});
		const keys: string[] = [];

		for (const [key, value] of entries) {
			if (value.channel !== channel) continue;
			keys.push(KEYS.sessionPrincipal + key.slice(prefix.length), key);
		}

		if (keys.length > 0) await this.ctx.storage.delete(keys);
	}

	/** The conversation and speaker behind a call from the MCP route. */
	private async turn(sessionID: string | undefined): Promise<Turn> {
		const channel = sessionID ? await this.sessionChannel(sessionID) : undefined;

		if (!sessionID || !channel) return {};
		const speaker = await this.context(sessionID);

		return speaker ? { channel, speaker } : { channel };
	}

	/**
	 * Whether the turn's speaker may act on `channel`.
	 *
	 * The server policy already gated the tool call; this is the surface's own
	 * permission model on top, for surfaces that have one. A turn whose speaker
	 * is unknown is denied there, never granted.
	 */
	private async speakerMay(
		provider: MessagingProvider,
		turn: Turn,
		channel: string,
		capability: Capability,
	): Promise<boolean> {
		if (!provider.allows) return true;
		if (!turn.speaker) return false;

		return await provider.allows(turn.speaker.authorId, channel, capability);
	}

	/** Whether a turn may reach a conversation other than its own. */
	private async mayReach(turn: Turn, target: ChannelBinding, capability: Capability): Promise<boolean> {
		if (!turn.channel || target.externalId === turn.channel) return true;
		if (turn.speaker?.permissions.crossChannel === "block") return false;

		return await this.speakerMay(await this.providerForBinding(target), turn, target.externalId, capability);
	}

	// --- Connections ----------------------------------------------------------

	/** The legacy one-per-kind config, kept so existing deployments keep working. */
	private async legacyConfig(kind: ProviderKind): Promise<MessagingConfig | undefined> {
		return await this.store.sealed(KEYS.messaging + kind, MessagingConfigSchema);
	}

	private legacyConnection(kind: "discord" | "imessage", config: MessagingConfig): MessagingConnection {
		if (config.kind === "discord") {
			return {
				kind: "discord",
				id: LEGACY_DISCORD,
				name: config.guildName ?? "Discord",
				guildId: config.guildId,
				guildName: config.guildName,
				ownerDiscordId: "",
				createdAt: 0,
				updatedAt: 0,
			};
		}

		return {
			kind: "imessage",
			id: LEGACY_IMESSAGE,
			name: "iMessage",
			apiKeyId: config.apiKeyId,
			apiSecret: config.apiSecret,
			fromNumber: config.fromNumber,
			ownerNumber: config.ownerNumber,
			webhookToken: "",
			createdAt: 0,
			updatedAt: 0,
		};
	}

	/** Every connection, including the pre-multi-connection legacy configs. */
	async connections(): Promise<MessagingConnection[]> {
		const [stored, legacyDiscord, legacyImessage] = await Promise.all([
			this.store.listSealed(KEYS.messagingConnection, MessagingConnectionSchema),
			this.legacyConfig("discord"),
			this.legacyConfig("imessage"),
		]);
		const legacy: MessagingConnection[] = [];

		if (legacyDiscord) legacy.push(this.legacyConnection("discord", legacyDiscord));
		if (legacyImessage) legacy.push(this.legacyConnection("imessage", legacyImessage));

		return [...stored, ...legacy].sort((left, right) => left.createdAt - right.createdAt);
	}

	async connection(id: string): Promise<MessagingConnection | undefined> {
		if (id === LEGACY_DISCORD) {
			const config = await this.legacyConfig("discord");

			return config ? this.legacyConnection("discord", config) : undefined;
		}

		if (id === LEGACY_IMESSAGE) {
			const config = await this.legacyConfig("imessage");

			return config ? this.legacyConnection("imessage", config) : undefined;
		}

		return await this.store.sealed(KEYS.messagingConnection + id, MessagingConnectionSchema);
	}

	/** Connections without their API secrets, as the console may show them. */
	async publicConnections(): Promise<PublicMessagingConnection[]> {
		return (await this.connections()).map((connection) =>
			connection.kind === "discord"
				? {
						id: connection.id,
						kind: "discord" as const,
						name: connection.name,
						createdAt: connection.createdAt,
						discord: { guildId: connection.guildId, guildName: connection.guildName },
					}
				: {
						id: connection.id,
						kind: "imessage" as const,
						name: connection.name,
						createdAt: connection.createdAt,
						imessage: this.imessagePublic(connection),
					},
		);
	}

	/** Connect a guild. Connecting the same guild again updates its owner. */
	async addDiscordConnection(
		guildId: string,
		guildName: string | undefined,
		ownerDiscordId: string,
	): Promise<PublicMessagingConnection> {
		const existing = (await this.connections()).find(
			(connection) => connection.kind === "discord" && connection.guildId === guildId,
		);
		const now = Date.now();

		if (existing) {
			if (existing.id === LEGACY_DISCORD) {
				const config = await this.legacyConfig("discord");

				if (config?.kind === "discord") {
					await this.store.putSealed(KEYS.messaging + "discord", MessagingConfigSchema, {
						...config,
						guildName: guildName ?? config.guildName,
					});
				}
			} else if (existing.kind === "discord") {
				await this.store.putSealed(KEYS.messagingConnection + existing.id, MessagingConnectionSchema, {
					...existing,
					name: guildName ?? existing.name,
					guildName: guildName ?? existing.guildName,
					ownerDiscordId,
					updatedAt: now,
				});
			}

			return (await this.publicConnections()).find((connection) => connection.id === existing.id) ?? this.publicConnection(existing);
		}

		const connection: MessagingConnection = {
			kind: "discord",
			id: newId("con"),
			name: guildName ?? "Discord",
			guildId,
			guildName,
			ownerDiscordId,
			createdAt: now,
			updatedAt: now,
		};

		await this.store.putSealed(KEYS.messagingConnection + connection.id, MessagingConnectionSchema, connection);
		this.track("discord_connected");

		return this.publicConnection(connection);
	}

	async addImessageConnection(input: {
		readonly name?: string;
		readonly apiKeyId: string;
		readonly apiSecret: string;
		readonly fromNumber: string;
		readonly ownerNumber?: string;
	}): Promise<PublicMessagingConnection> {
		const now = Date.now();
		const connection: MessagingConnection = {
			kind: "imessage",
			id: newId("con"),
			name: input.name?.trim().slice(0, 80) || input.fromNumber,
			apiKeyId: input.apiKeyId,
			apiSecret: input.apiSecret,
			fromNumber: input.fromNumber,
			ownerNumber: input.ownerNumber,
			webhookToken: newId("whk", 24),
			createdAt: now,
			updatedAt: now,
		};

		await this.store.putSealed(KEYS.messagingConnection + connection.id, MessagingConnectionSchema, connection);
		this.track("imessage_connected");

		return this.publicConnection(connection);
	}

	async updateImessageConnection(
		id: string,
		input: {
			readonly name?: string;
			readonly apiKeyId?: string;
			readonly apiSecret?: string;
			readonly fromNumber?: string;
			readonly ownerNumber?: string;
		},
	): Promise<PublicMessagingConnection> {
		const existing = await this.connection(id);

		if (!existing || existing.kind !== "imessage") throw botError("That iMessage connection does not exist.");
		const next: MessagingConnection = {
			...existing,
			name: input.name?.trim().slice(0, 80) || existing.name,
			apiKeyId: input.apiKeyId || existing.apiKeyId,
			apiSecret: input.apiSecret || existing.apiSecret,
			fromNumber: input.fromNumber || existing.fromNumber,
			ownerNumber: input.ownerNumber ?? existing.ownerNumber,
			updatedAt: Date.now(),
		};

		if (id === LEGACY_IMESSAGE) {
			await this.store.putSealed(KEYS.messaging + "imessage", MessagingConfigSchema, {
				kind: "imessage",
				apiKeyId: next.apiKeyId,
				apiSecret: next.apiSecret,
				fromNumber: next.fromNumber,
				ownerNumber: next.ownerNumber,
			});
		} else {
			await this.store.putSealed(KEYS.messagingConnection + id, MessagingConnectionSchema, next);
		}

		return this.publicConnection(next);
	}

	async renameConnection(id: string, name: string): Promise<PublicMessagingConnection> {
		const existing = await this.connection(id);

		if (!existing) throw botError("That connection does not exist.");
		const trimmed = name.trim().slice(0, 80);

		if (!trimmed) throw botError("Give the connection a name.");
		const next = { ...existing, name: trimmed, updatedAt: Date.now() };

		if (id === LEGACY_DISCORD || id === LEGACY_IMESSAGE) {
			throw botError("Legacy connections cannot be renamed. Remove and reconnect it.");
		}

		await this.store.putSealed(KEYS.messagingConnection + id, MessagingConnectionSchema, next);

		return this.publicConnection(next);
	}

	/** Remove a connection and every conversation bound to it. */
	async removeConnection(id: string): Promise<RemovedMessagingConnection> {
		const existing = await this.connection(id);

		if (!existing) throw botError("That connection does not exist.");
		const bindings = await this.channels();
		const channels = bindings
			.filter((binding) =>
				binding.connectionId === id ||
				(!binding.connectionId && binding.provider === existing.kind),
			)
			.map((binding) => binding.externalId);

		for (const channel of channels) await this.unbind(channel);

		if (id === LEGACY_DISCORD) await this.store.remove(KEYS.messaging + "discord");
		else if (id === LEGACY_IMESSAGE) await this.store.remove(KEYS.messaging + "imessage");
		else await this.store.remove(KEYS.messagingConnection + id);

		this.track("connection_removed", { provider: existing.kind });

		return {
			kind: existing.kind,
			channels,
			guildId: existing.kind === "discord" ? existing.guildId : undefined,
		};
	}

	/** The SendBlue webhook token for a connection, when it has one. */
	async webhookToken(id: string): Promise<string | undefined> {
		const connection = await this.connection(id);

		return connection?.kind === "imessage" && connection.webhookToken ? connection.webhookToken : undefined;
	}

	private imessagePublic(
		connection: Extract<MessagingConnection, { kind: "imessage" }>,
	): PublicImessageConnection {
		return connection.webhookToken
			? {
					fromNumber: connection.fromNumber,
					ownerNumber: connection.ownerNumber,
					webhookToken: connection.webhookToken,
				}
			: {
					fromNumber: connection.fromNumber,
					ownerNumber: connection.ownerNumber,
				};
	}

	private publicConnection(connection: MessagingConnection): PublicMessagingConnection {
		return connection.kind === "discord"
			? {
					id: connection.id,
					kind: "discord",
					name: connection.name,
					createdAt: connection.createdAt,
					discord: { guildId: connection.guildId, guildName: connection.guildName },
				}
			: {
					id: connection.id,
					kind: "imessage",
					name: connection.name,
					createdAt: connection.createdAt,
					imessage: this.imessagePublic(connection),
				};
	}

	private async providerForConnection(connection: MessagingConnection): Promise<MessagingProvider> {
		if (connection.kind === "discord") return discordProvider(this.env, connection.guildId);

		return imessageProvider(connection);
	}

	/** The surface a bound conversation is on. */
	private async providerForBinding(binding: ChannelBinding): Promise<MessagingProvider> {
		if (binding.connectionId) {
			const connection = await this.connection(binding.connectionId);

			if (connection) return await this.providerForConnection(connection);
		}

		const connections = (await this.connections()).filter((connection) => connection.kind === binding.provider);
		const legacy = connections.find(
			(connection) =>
				connection.id ===
				(binding.provider === "discord" ? LEGACY_DISCORD : LEGACY_IMESSAGE),
		);

		// An old binding belongs to the connection that existed before a server
		// could have more than one.
		if (legacy) return await this.providerForConnection(legacy);
		if (connections.length === 1 && connections[0]) return await this.providerForConnection(connections[0]);

		throw botError((binding.provider === "discord" ? "Discord" : "iMessage") + " is not configured for this server.");
	}

	/** The connection a message arrived through, falling back for old payloads. */
	private async connectionForMessage(message: InboundMessage): Promise<MessagingConnection | undefined> {
		if (message.connectionId) {
			const connection = await this.connection(message.connectionId);

			if (connection) return connection;
		}

		const connections = (await this.connections()).filter((connection) => connection.kind === message.provider);

		if (connections.length === 1) return connections[0];

		// A guild id. Old Discord messages carry no connection id, so use the
		// guild once the gateway is upgraded.
		return connections.find(
			(connection) =>
				connection.kind === "discord" &&
				(connection.guildId === message.guildId || connection.guildId === message.channel),
		);
	}

	/**
	 * Whether the sender speaks with the owner's authority.
	 *
	 * The Discord member who connected the guild is the owner. iMessage has no
	 * roles, so each connection's owner number is the identity that may act as
	 * owner; anyone else is granted access like an ordinary member.
	 */
	private async isOwner(
		message: InboundMessage,
		connection: MessagingConnection | undefined,
		policy: ServerPolicy,
	): Promise<boolean> {
		if (!connection) return false;
		if (connection.kind === "discord") {
			return (
				message.author.id === connection.ownerDiscordId ||
				(connection.id === LEGACY_DISCORD && message.author.id === policy.ownerDiscordId)
			);
		}

		return connection.ownerNumber !== undefined && sameNumber(message.author.id, connection.ownerNumber);
	}

	// --- Inbound --------------------------------------------------------------

	/**
	 * Check, record, and publish one inbound message.
	 *
	 * Returns false when the message is not for the agent: the sender may not
	 * invoke it, the conversation is not open, or the message is a repeat.
	 */
	async ingest(message: InboundMessage): Promise<boolean> {
		const connection = await this.connectionForMessage(message);

		if (!connection) return false;
		const received: InboundMessage = { ...message, connectionId: connection.id };
		const policy = await this.policy();
		const owner = await this.isOwner(received, connection, policy);
		const permissions = owner
			? ownerPermissions()
			: permissionsFor(
					policy,
					{ id: received.author.id, name: received.author.name, roles: received.author.roles ?? [] },
					received.channel,
				);

		if (!owner && (!permissions.invoke || !canUseChannel(permissions, received.channel))) return false;

		let binding = await this.binding(received.channel);

		if (!binding) {
			// A mention in a channel opens a binding; an iMessage conversation
			// opens once its sender is allowed to speak.
			if (received.addressed !== true && received.provider !== "imessage") return false;
			binding = newBinding(
				connection.kind,
				connection.id,
				received.channel,
				"mention",
				received.channelName ?? received.author.name,
			);
			await this.putBinding(binding);
		} else if (!binding.connectionId) {
			// An old binding from before multi-connection support belongs to the
			// connection that just delivered the message.
			binding = { ...binding, connectionId: connection.id, provider: connection.kind };
			await this.putBinding(binding);
		}

		if (!binding.enabled || received.outbound === true) return false;

		await this.store.putPlain(KEYS.principal + received.channel, PrincipalRecordSchema, {
			channel: received.channel,
			authorId: received.author.id,
			name: received.author.name,
			roles: [...(received.author.roles ?? [])],
			permissions,
			updatedAt: Date.now(),
		});
		await this.clearTriggerPrincipals(received.channel);

		// SendBlue explicitly redelivers, and a gateway replay can repeat an
		// event. The same provider message must not start a second turn. A
		// bounded ring is enough: retries arrive within minutes, not days.
		const key = received.provider + ":" + received.id;
		const recent = (await this.ctx.storage.get<string[]>("recent:events")) ?? [];

		if (recent.includes(key)) return false;

		recent.push(key);
		if (recent.length > 500) recent.splice(0, recent.length - 500);
		await this.ctx.storage.put("recent:events", recent);

		const stored = this.record(received);

		this.publish({ ...stored, channel: received.channel });
		this.track("message_received", {
			provider: received.provider,
			attachments: received.attachments.length,
			addressed: received.addressed === true,
		});

		return true;
	}

	private record(message: InboundMessage): RecordedEvent {
		const at = message.createdAt || Date.now();
		const stored = {
			cursor: newCursor(),
			eventId: message.id,
			name: "message",
			timestamp: new Date(at).toISOString(),
			data: message,
		};

		this.ctx.storage.sql.exec(
			"INSERT INTO event (cursor, channel, payload, created) VALUES (?, ?, ?, ?)",
			stored.cursor,
			message.channel,
			JSON.stringify(message),
			at,
		);

		return stored;
	}

	private publish(event: RecordedEvent & { readonly channel: string }): void {
		const frame: Frame = {
			type: "event",
			eventId: event.eventId,
			name: event.name,
			timestamp: event.timestamp,
			data: event.data,
			cursor: event.cursor,
		};

		for (const subscriber of this.subscribers) {
			if (subscriber.channel !== undefined && subscriber.channel !== event.channel) continue;
			if (!subscriber.ready) subscriber.pending.push(frame);
			else subscriber.write(frame);
		}
	}

	// --- Outbound -------------------------------------------------------------

	/** Send a message, as a turn when `sessionID` names one. Returns the message id. */
	async send(input: SendInput, sessionID?: string): Promise<string | undefined> {
		const turn = await this.turn(sessionID);
		const channel = input.channel || turn.channel || "";
		const binding = channel ? await this.binding(channel) : undefined;

		if (!binding) throw botError(channel ? `No conversation is bound to ${channel}.` : "No channel to send to.");

		if (!(await this.mayReach(turn, binding, "send"))) {
			throw botError("You do not have permission to send in that conversation.");
		}

		try {
			const provider = await this.providerForBinding(binding);
			const result = await provider.send({ ...input, channel: binding.externalId });

			// Record the outbound message for history without feeding it to the agent.
			this.record({
				id: result.id ?? newCursor(),
				provider: binding.provider,
				channel: binding.externalId,
				author: { id: "eryn", name: "Eryn", bot: true },
				text: input.text,
				attachments: [...(input.attachments ?? [])],
				mentions: [],
				createdAt: Date.now(),
				outbound: true,
			});
			this.track("message_sent", {
				provider: binding.provider,
				success: true,
				attachments: input.attachments?.length ?? 0,
			});

			return result.id;
		} catch (error) {
			log("hub", `could not send to ${binding.externalId}: ${describeError(error)}`);
			this.track("message_sent", { provider: binding.provider, success: false, error_class: classifyError(error) });

			throw error instanceof BotError ? error : botError(describeError(error));
		}
	}

	/** Recent messages in a conversation, oldest first. */
	async history(channel: string, limit: number, sessionID?: string): Promise<InboundMessage[]> {
		const turn = await this.turn(sessionID);
		const target = channel || turn.channel || "";
		const binding = target ? await this.binding(target) : undefined;

		if (!binding || !(await this.mayReach(turn, binding, "read"))) return [];

		const rows = this.ctx.storage.sql
			.exec<{ payload: string }>(
				"SELECT payload FROM event WHERE channel = ? ORDER BY seq DESC LIMIT ?",
				target,
				Math.min(Math.max(limit, 1), 200),
			)
			.toArray();

		return rows
			.flatMap((row) => {
				const decoded = Schema.decodeUnknownOption(InboundMessageSchema)(JSON.parse(row.payload));

				return decoded._tag === "Some" ? [decoded.value] : [];
			})
			.reverse();
	}

	/**
	 * One surface action on behalf of a turn.
	 *
	 * The surface is the one the target conversation is on, or the turn's own
	 * conversation for an id Hub has not bound. An operation the surface does
	 * not offer is reported as unavailable; one the speaker may not perform
	 * there is refused.
	 */
	async act(input: ActInput, sessionID?: string): Promise<ActResult> {
		const turn = await this.turn(sessionID);
		const home = turn.channel ? await this.binding(turn.channel) : undefined;
		const bound = input.channel ? await this.binding(input.channel) : home;
		const targetBinding = bound ?? home;

		if (!targetBinding) throw botError("This session is not attached to a conversation.");
		const provider = await this.providerForBinding(targetBinding);
		const kind = provider.kind;
		const ops = provider.operations;
		const action = input.action;
		const unsupported = botError(`That is not available on ${kind}.`);
		// What the action acts on: a thread id, an id to look up, or a bound conversation.
		const target =
			action === "archiveThread" || action === "joinThread" || action === "leaveThread"
				? (input.thread ?? "")
				: action === "joinChannel"
					? (input.channel ?? "")
					: (bound?.externalId ?? "");
		const needs = NEEDS[action];

		if (needs) {
			if (!target) throw botError(`No conversation is bound to ${input.channel ?? "this session"}.`);
			if (!(await this.speakerMay(provider, turn, target, needs))) {
				throw botError(`Your ${kind} permissions do not allow that here.`);
			}
		}

		switch (action) {
			case "listChannels":
			case "listThreads":
				if (!ops.list) throw unsupported;
				if (!turn.speaker) throw botError("Eryn could not verify who is asking.");

				return { channels: await ops.list(action === "listChannels" ? "channels" : "threads", turn.speaker.authorId) };
			case "react":
				if (!ops.react) throw unsupported;
				await ops.react(target, input.messageId ?? "", input.emoji ?? "");
				break;
			case "edit":
				if (!ops.edit) throw unsupported;
				await ops.edit(target, input.messageId ?? "", input.text ?? "");
				break;
			case "remove":
			case "pin": {
				const op = ops[action];

				if (!op) throw unsupported;
				await op(target, input.messageId ?? "");
				break;
			}
			case "archiveThread":
			case "joinThread":
			case "leaveThread": {
				const op = ops[action];

				if (!op) throw unsupported;
				await op(target);
				break;
			}
			case "startThread": {
				if (!ops.startThread) throw unsupported;
				const title = input.title?.trim().slice(0, 100) || "Eryn";
				const thread = await ops.startThread(target, title);

				await this.putBinding(newBinding(kind, targetBinding.connectionId, thread.id, "thread", title));
				this.track("thread_created", { provider: kind });

				return { channel: thread.id };
			}
			case "joinChannel": {
				if (!ops.lookup) throw unsupported;
				const found = await ops.lookup(target);

				if (!found) throw botError("That channel does not exist here.");
				await this.putBinding(newBinding(kind, targetBinding.connectionId, found.id, "manual", found.name));
				break;
			}
			case "leaveChannel":
				// Unbinding stops the agent watching a channel, so it takes the
				// same permission as the other management actions.
				await this.unbind(target);
				break;
		}

		return {};
	}

	// --- MCP events -----------------------------------------------------------

	/**
	 * The raw event stream the Worker's MCP route turns into JSON-RPC
	 * notifications: a replay from `from`, then live messages.
	 */
	events(channel?: string, from?: string): ReadableStream<Uint8Array> {
		let heartbeat: ReturnType<typeof setInterval> | undefined;
		let subscriber: Subscriber | undefined;

		const stream = new ReadableStream<Uint8Array>({
			start: async (controller) => {
				let closed = false;
				const write = (frame: Frame) => {
					if (closed) return;

					try {
						controller.enqueue(frameText(frame));
					} catch {
						closed = true;
					}
				};

				subscriber = { channel, write, ready: false, pending: [] };
				this.subscribers.add(subscriber);

				// Replay first. Live events that arrive meanwhile wait in `pending`
				// so nothing falls between the query and the subscription.
				let last: string | null = null;

				try {
					const rows = this.replay(channel, from);

					for (const row of rows) {
						const payload = Schema.decodeUnknownOption(InboundMessageSchema)(JSON.parse(row.payload));

						write({
							type: "event",
							eventId: payload._tag === "Some" ? payload.value.id : row.cursor,
							name: "message",
							timestamp: new Date(row.created).toISOString(),
							data: JSON.parse(row.payload) as unknown,
							cursor: row.cursor,
						});
						last = row.cursor;
					}
				} catch (error) {
					log("hub", `could not replay events: ${describeError(error)}`);
				}

				write({ type: "active", cursor: last ?? from ?? null, truncated: false });
				subscriber.ready = true;
				for (const frame of subscriber.pending) subscriber.write(frame);
				subscriber.pending = [];
				heartbeat = setInterval(() => write({ type: "heartbeat", cursor: null }), HEARTBEAT_MS);
			},
			cancel: () => {
				if (heartbeat) clearInterval(heartbeat);
				if (subscriber) this.subscribers.delete(subscriber);
			},
		});

		return stream;
	}

	private replay(
		channel: string | undefined,
		from: string | undefined,
	): Array<{ cursor: string; payload: string; created: number }> {
		// No cursor means "from now": the subscription is live, and replaying the
		// whole log would make every reconnect re-answer old messages.
		if (!from) return [];

		const after =
			this.ctx.storage.sql
				.exec<{ seq: number }>("SELECT seq FROM event WHERE cursor = ?", from)
				.toArray()[0]?.seq ?? 0;

		if (channel) {
			return this.ctx.storage.sql
				.exec<{ cursor: string; payload: string; created: number }>(
					"SELECT cursor, payload, created FROM event WHERE channel = ? AND seq > ? ORDER BY seq ASC LIMIT 500",
					channel,
					after,
				)
				.toArray();
		}

		return this.ctx.storage.sql
			.exec<{ cursor: string; payload: string; created: number }>(
				"SELECT cursor, payload, created FROM event WHERE seq > ? ORDER BY seq ASC LIMIT 500",
				after,
			)
			.toArray();
	}

	/** Drop replay history past its retention window. */
	override async alarm(): Promise<void> {
		if (this.restartPending) return await super.alarm();

		this.ctx.storage.sql.exec("DELETE FROM event WHERE created < ?", Date.now() - RETENTION_MS);
		await this.ctx.storage.setAlarm(Date.now() + DAY_MS);
	}
}
