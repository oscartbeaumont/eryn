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
import type { AnalyticsEvent, AnalyticsProperties } from "../analytics.ts";
import { KEYS, log } from "../config.ts";
import { cursor as newCursor, newId } from "../core/ids.ts";
import {
	AccessPolicySchema,
	ERYN_ACTIONS,
	PrincipalSchema,
	defaultPolicy,
	defaultRole,
	evaluate,
	mayInvoke,
	resolveDiscordRole,
	resolveImessageRole,
	roleFor,
	speakerRules,
} from "../core/policy.ts";
import type { AccessPolicy, Principal, Rule } from "../core/policy.ts";
import {
	ChannelBindingSchema,
	InboundMessageSchema,
	MessagingConnectionSchema,
	asConnectionId,
	asConversationId,
	asDiscordRoleId,
	asRoleId,
} from "../core/schema.ts";
import type {
	Attachment,
	ChannelBinding,
	ConnectionId,
	ConnectionScope,
	ConversationId,
	DiscordRoleId,
	DiscordRoleMapping,
	GuildId,
	IdentityKind,
	InboundMessage,
	MessagingConnection,
	ProviderKind,
	RoleId,
} from "../core/schema.ts";
import type { RecordStore } from "../core/store.ts";
import { recordStore } from "../core/store.ts";
import { control } from "../control/index.ts";
import { RpcObject } from "../platform/object.ts";
import { discordProvider } from "../providers/discord.ts";
import { imessageProvider } from "../providers/imessage.ts";
import { webhookProvider } from "../providers/webhook.ts";
import type { Capability, ChannelRef, MessageAction, MessagingProvider } from "../providers/types.ts";
import { BotError, botError, classifyError, describeError } from "../errors.ts";

/** A frame on the raw SSE stream Hub serves to the Worker's MCP route. */
type Frame =
	| { type: "active"; cursor: string | null; truncated: boolean }
	| { type: "event"; eventId: string; name: string; timestamp: string; data: unknown; cursor: string }
	| { type: "heartbeat"; cursor: string | null };

/** One message as Hub stored it, before it is published to a watch. */
export interface RecordedEvent {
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

/** Options for an admission that needs recent history. */
export interface AdmissionOptions {
	/** How many earlier messages to read. Omit for none. */
	readonly historyLimit?: number;
}

/** A message Hub accepted and recorded, waiting to be published. */
export interface Admission {
	readonly event: RecordedEvent & { readonly channel: string };
	readonly history: readonly InboundMessage[];
	readonly conversationName: string;
}

/** What admission decided for one inbound message. */
export type AdmissionResult = { readonly status: "ignored" } | { readonly status: "admitted"; readonly admission: Admission };

/** The conversation and speaker behind a tool call, when it came from a turn. */
interface Turn {
	readonly channel?: string;
	readonly speaker?: Principal;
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
	/** The secret segment of the connection's SendBlue webhook URL. */
	readonly webhookToken: string;
}

/** What the settings page may show about a connection: no API secrets. */
export interface PublicMessagingConnection {
	readonly id: ConnectionId;
	readonly kind: ProviderKind;
	readonly name: string;
	readonly scope: ConnectionScope;
	/** The role for a shared connection's speakers who match no surface role. Falls back to the server default. */
	readonly fallbackRoleId?: RoleId;
	/** The console user who added the connection. A personal one only serves them. */
	readonly ownerUserId: string;
	readonly createdAt: number;
	readonly discord?: {
		readonly guildId: GuildId;
		readonly guildName?: string;
		readonly guildIcon?: string;
		readonly note?: string;
		readonly roleMappings: readonly DiscordRoleMapping[];
	};
	readonly imessage?: PublicImessageConnection;
}

/** A connection removed from a server, with the conversations it owned. */
export interface RemovedMessagingConnection {
	readonly kind: ProviderKind;
	readonly channels: readonly ConversationId[];
	readonly guildId?: GuildId;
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

/** How far back a stream resuming from an expired cursor replays. */
const STALE_REPLAY_MS = 10 * 60_000;

const encoder = new TextEncoder();

function frameText(frame: Frame): Uint8Array {
	return encoder.encode(`data: ${JSON.stringify(frame)}\n\n`);
}

function newBinding(
	provider: ProviderKind,
	connectionId: ConnectionId | undefined,
	externalId: ConversationId,
	source: ChannelBinding["source"],
	name?: string,
): ChannelBinding {
	return { provider, connectionId, externalId, name, source, enabled: true, createdAt: Date.now() };
}

/** The server owner's console user id, kept here because every inbound message resolves against it. */
const OWNER_KEY = "hub:owner";

/** How long a messaging identity to console user lookup is trusted. */
const IDENTITY_TTL_MS = 60_000;

export class Hub extends RpcObject {
	private readonly serverId: string;
	private readonly store: RecordStore;
	private readonly subscribers = new Set<Subscriber>();
	/** Identity to console user lookups, so a burst of messages costs one read. */
	private readonly identities = new Map<string, { readonly userId: string | undefined; readonly expires: number }>();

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
		// A message the reply gate withheld or the fast path answered stays in
		// history but was never published, so a watch replaying from its cursor
		// must not receive it. Rows from before this column were all published.
		const columns = state.storage.sql.exec<{ name: string }>("PRAGMA table_info(event)").toArray();

		if (!columns.some((column) => column.name === "published")) {
			state.storage.sql.exec("ALTER TABLE event ADD COLUMN published INTEGER NOT NULL DEFAULT 1");
		}
		// Only arm when nothing is scheduled. Re-arming on every cold start
		// pushes the retention sweep into the future forever.
		void state.storage.getAlarm().then((at) => (at === null ? state.storage.setAlarm(Date.now() + DAY_MS) : undefined));
	}

	/** Coarse product analytics for this server; never blocks the call. */
	private track<E extends AnalyticsEvent>(event: E, properties?: AnalyticsProperties<E>): void {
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
	async bind(connectionId: ConnectionId, externalId: ConversationId, name?: string): Promise<ChannelBinding> {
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

	/**
	 * Bind a conversation a webhook created. There is no surface to look it up
	 * on, so the trigger is both the owner and the only way it is addressed.
	 */
	async bindWebhook(triggerId: string, externalId: string, name: string): Promise<ChannelBinding> {
		const binding = newBinding("webhook", asConnectionId(triggerId), asConversationId(externalId), "manual", name);

		await this.putBinding(binding);

		return binding;
	}

	async unbind(externalId: string): Promise<void> {
		await this.store.remove(KEYS.channel + externalId);
	}

	/** Replace one conversation's rule overrides, or clear them. */
	async setConversationRules(externalId: string, rules: readonly Rule[] | undefined): Promise<ChannelBinding> {
		const existing = await this.binding(externalId);

		if (!existing) throw botError("That conversation is not attached anymore.");
		const binding: ChannelBinding = {
			...existing,
			rules: rules && rules.length > 0 ? [...rules] : undefined,
		};

		await this.putBinding(binding);

		return binding;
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
	/** Delete this server's messaging state when the server itself is deleted. */
	async destroy(): Promise<void> {
		await this.ctx.storage.deleteAll();
	}

	async policy(): Promise<AccessPolicy> {
		return (await this.store.plain(KEYS.policy, AccessPolicySchema)) ?? defaultPolicy();
	}

	/** Replace the policy. It is decoded first, so a malformed edit never lands. */
	async setPolicy(policy: AccessPolicy): Promise<void> {
		const decoded = Schema.decodeSync(AccessPolicySchema)(policy);

		await this.store.putPlain(KEYS.policy, AccessPolicySchema, decoded);
	}

	/**
	 * Remember the server owner's console user id.
	 *
	 * Their linked identities always speak with the owner role.
	 */
	async setOwner(userId: string): Promise<void> {
		await this.ctx.storage.put(OWNER_KEY, userId);
	}

	private async ownerId(): Promise<string | undefined> {
		return await this.ctx.storage.get<string>(OWNER_KEY);
	}

	/** Whether this instance has reconciled its owner with the registry. */
	private ownerChecked = false;

	/**
	 * The server owner, preferring the registry.
	 *
	 * A server created before Hub recorded its owner (or whose owner record was
	 * lost) still names one in D1. Check once per instance, then trust the
	 * stored key so the message path costs nothing extra.
	 */
	private async resolvedOwnerId(): Promise<string | undefined> {
		let owner = await this.ownerId();

		if (!this.ownerChecked) {
			this.ownerChecked = true;
			const registry = await control(this.env)
				.server(this.serverId)
				.catch(() => undefined);

			if (registry) {
				owner = registry.ownerId;
				await this.setOwner(owner);
			}
		}

		return owner;
	}

	/**
	 * The console user behind a messaging identity, cached for a minute.
	 *
	 * Every message asks, but the answer only changes when someone links or
	 * unlinks an identity in the console, so a minute of staleness is harmless.
	 */
	private async userFor(kind: IdentityKind, externalId: string): Promise<string | undefined> {
		const key = kind + ":" + externalId;
		const cached = this.identities.get(key);

		if (cached && cached.expires > Date.now()) return cached.userId;
		const userId = await control(this.env).userForIdentity(kind, externalId);

		// A busy deployment could otherwise hold one entry per sender forever.
		if (this.identities.size > 1_000) this.identities.clear();
		this.identities.set(key, { userId, expires: Date.now() + IDENTITY_TTL_MS });

		return userId;
	}

	/**
	 * The principal for a session: the speaker frozen when its turn started.
	 *
	 * Reading the channel's latest speaker instead would let whoever posts next
	 * in the channel change the permissions of a turn already running.
	 */
	async context(sessionID: string): Promise<Principal | undefined> {
		const channel = await this.sessionChannel(sessionID);

		if (!channel) return undefined;

		return (
			(await this.store.plain(KEYS.sessionPrincipal + sessionID, PrincipalSchema)) ??
			(await this.store.plain(KEYS.principal + channel, PrincipalSchema))
		);
	}

	/** Freeze the channel's current speaker as the principal for this session's turn. */
	async bindPrincipal(sessionID: string, channel: string): Promise<void> {
		const principal = await this.store.plain(KEYS.principal + channel, PrincipalSchema);

		if (principal) await this.store.putPlain(KEYS.sessionPrincipal + sessionID, PrincipalSchema, principal);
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
		userId?: string,
	): Promise<void> {
		const [policy, owner, binding] = await Promise.all([
			this.policy(),
			this.ownerId(),
			this.binding(channel),
		]);
		const role = userId !== undefined && userId === owner ? roleFor(policy, asRoleId("owner")) : defaultRole(policy);
		// The caller reads the answer from the tool result, so nothing may be
		// posted back into a surface, and nothing may reach another conversation.
		const rules: Rule[] = [
			{ action: "*", resource: "*", effect: "allow" },
			{ action: "eryn_send_message", resource: "*", effect: "deny" },
			{ action: ERYN_ACTIONS.crossChannel, resource: "*", effect: "deny" },
			...(binding?.rules ?? []),
		];

		await this.store.putPlain(KEYS.sessionPrincipal + sessionID, PrincipalSchema, {
			channel,
			authorId: "trigger:" + triggerId,
			name: triggerName,
			userId,
			roleId: role.id,
			rules,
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
		if (!turn.speaker) return false;
		if (evaluate([turn.speaker.rules], ERYN_ACTIONS.crossChannel, [target.externalId]) === "deny") return false;

		return await this.speakerMay(await this.providerForBinding(target), turn, target.externalId, capability);
	}

	// --- Connections ----------------------------------------------------------

	/** Every connection, oldest first. */
	async connections(): Promise<MessagingConnection[]> {
		const connections = await this.store.listSealed(KEYS.messagingConnection, MessagingConnectionSchema);

		return connections.sort((left, right) => left.createdAt - right.createdAt);
	}

	async connection(id: string): Promise<MessagingConnection | undefined> {
		return await this.store.sealed(KEYS.messagingConnection + id, MessagingConnectionSchema);
	}

	/** Connections without their API secrets, as the console may show them. */
	async publicConnections(): Promise<PublicMessagingConnection[]> {
		return (await this.connections()).map((connection) => this.publicConnection(connection));
	}

	/** Connect a guild. Connecting the same guild again updates it. */
	async addDiscordConnection(input: {
		readonly guildId: GuildId;
		readonly guildName?: string;
		readonly guildIcon?: string;
		readonly installerDiscordId?: string;
		readonly ownerUserId: string;
		readonly scope: ConnectionScope;
	}): Promise<PublicMessagingConnection> {
		const existing = (await this.connections()).find(
			(connection) => connection.kind === "discord" && connection.guildId === input.guildId,
		);
		const now = Date.now();

		if (existing && existing.kind === "discord") {
			const next: MessagingConnection = {
				...existing,
				name: input.guildName ?? existing.name,
				guildName: input.guildName ?? existing.guildName,
				guildIcon: input.guildIcon ?? existing.guildIcon,
				installerDiscordId: input.installerDiscordId ?? existing.installerDiscordId,
				ownerUserId: input.ownerUserId,
				scope: input.scope,
				updatedAt: now,
			};

			await this.store.putSealed(KEYS.messagingConnection + existing.id, MessagingConnectionSchema, next);
			this.track("eryn_connection_updated", { provider: "discord", field: "credentials" });

			return this.publicConnection(next);
		}

		const connection: MessagingConnection = {
			kind: "discord",
			id: asConnectionId(newId("con")),
			name: input.guildName ?? "Discord",
			guildId: input.guildId,
			guildName: input.guildName,
			guildIcon: input.guildIcon,
			installerDiscordId: input.installerDiscordId,
			ownerUserId: input.ownerUserId,
			scope: input.scope,
			createdAt: now,
			updatedAt: now,
		};

		await this.store.putSealed(KEYS.messagingConnection + connection.id, MessagingConnectionSchema, connection);
		this.track("eryn_connection_created", { provider: "discord", scope: connection.scope });

		return this.publicConnection(connection);
	}

	async addImessageConnection(input: {
		readonly name?: string;
		readonly apiKeyId: string;
		readonly apiSecret: string;
		readonly fromNumber: string;
		readonly ownerUserId: string;
		readonly scope: ConnectionScope;
	}): Promise<PublicMessagingConnection> {
		const now = Date.now();
		const connection: MessagingConnection = {
			kind: "imessage",
			id: asConnectionId(newId("con")),
			name: input.name?.trim().slice(0, 80) || input.fromNumber,
			apiKeyId: input.apiKeyId,
			apiSecret: input.apiSecret,
			fromNumber: input.fromNumber,
			ownerUserId: input.ownerUserId,
			scope: input.scope,
			webhookToken: newId("whk", 24),
			createdAt: now,
			updatedAt: now,
		};

		await this.store.putSealed(KEYS.messagingConnection + connection.id, MessagingConnectionSchema, connection);
		this.track("eryn_connection_created", { provider: "imessage", scope: connection.scope });

		return this.publicConnection(connection);
	}

	async updateImessageConnection(
		id: string,
		input: {
			readonly name?: string;
			readonly apiKeyId?: string;
			readonly apiSecret?: string;
			readonly fromNumber?: string;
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
			updatedAt: Date.now(),
		};

		await this.store.putSealed(KEYS.messagingConnection + id, MessagingConnectionSchema, next);
		this.track("eryn_connection_updated", { provider: "imessage", field: "credentials" });

		return this.publicConnection(next);
	}

	/** Change whether a connection serves the whole server or only its owner. */
	async setConnectionScope(id: string, scope: ConnectionScope): Promise<PublicMessagingConnection> {
		const existing = await this.connection(id);

		if (!existing) throw botError("That connection does not exist.");
		const next: MessagingConnection = { ...existing, scope, updatedAt: Date.now() };

		await this.store.putSealed(KEYS.messagingConnection + id, MessagingConnectionSchema, next);
		this.track("eryn_connection_updated", { provider: existing.kind, field: "scope" });

		return this.publicConnection(next);
	}

	/** Set the role a shared connection falls back to when no surface role matches. Omit to use the server default. */
	async setConnectionFallbackRole(id: string, roleId: RoleId | undefined): Promise<PublicMessagingConnection> {
		const existing = await this.connection(id);

		if (!existing) throw botError("That connection does not exist.");
		const next: MessagingConnection = { ...existing, fallbackRoleId: roleId, updatedAt: Date.now() };

		await this.store.putSealed(KEYS.messagingConnection + id, MessagingConnectionSchema, next);
		this.track("eryn_connection_updated", { provider: existing.kind, field: "fallback-role" });

		return this.publicConnection(next);
	}

	/** Map one Discord role to an Eryn role on a Discord connection. */
	async setDiscordRoleMapping(id: string, mapping: DiscordRoleMapping): Promise<PublicMessagingConnection> {
		const existing = await this.connection(id);

		if (!existing || existing.kind !== "discord") throw botError("That Discord connection does not exist.");
		if ((mapping.discordRoleId as string) === (existing.guildId as string)) {
			throw botError("Use the fallback role for @everyone instead of mapping it as a Discord role.");
		}
		const roleMappings = [
			...(existing.roleMappings ?? []).filter((entry) => entry.discordRoleId !== mapping.discordRoleId),
			mapping,
		];
		const next: MessagingConnection = { ...existing, roleMappings, updatedAt: Date.now() };

		await this.store.putSealed(KEYS.messagingConnection + id, MessagingConnectionSchema, next);
		this.track("eryn_connection_updated", { provider: "discord", field: "role-mapping" });

		return this.publicConnection(next);
	}

	/** Remove one Discord role's mapping from a Discord connection. */
	async removeDiscordRoleMapping(id: string, discordRoleId: DiscordRoleId): Promise<PublicMessagingConnection> {
		const existing = await this.connection(id);

		if (!existing || existing.kind !== "discord") throw botError("That Discord connection does not exist.");
		const next: MessagingConnection = {
			...existing,
			roleMappings: (existing.roleMappings ?? []).filter((entry) => entry.discordRoleId !== discordRoleId),
			updatedAt: Date.now(),
		};

		await this.store.putSealed(KEYS.messagingConnection + id, MessagingConnectionSchema, next);
		this.track("eryn_connection_updated", { provider: "discord", field: "role-mapping" });

		return this.publicConnection(next);
	}

	/** Fill in the guild name and icon Discord reports, for connections made before they were stored. */
	async setDiscordProfile(
		id: string,
		input: { readonly guildName?: string; readonly guildIcon?: string },
	): Promise<void> {
		const existing = await this.connection(id);

		if (!existing || existing.kind !== "discord") return;
		const next: MessagingConnection = {
			...existing,
			guildName: input.guildName ?? existing.guildName,
			guildIcon: input.guildIcon ?? existing.guildIcon,
			updatedAt: Date.now(),
		};

		await this.store.putSealed(KEYS.messagingConnection + id, MessagingConnectionSchema, next);
	}

	/** Set the free-form note shown beside a Discord connection's name. */
	async setDiscordNote(id: string, note: string | undefined): Promise<PublicMessagingConnection> {
		const existing = await this.connection(id);

		if (!existing || existing.kind !== "discord") throw botError("That Discord connection does not exist.");
		const trimmed = note?.trim().slice(0, 120) || undefined;
		const next: MessagingConnection = { ...existing, note: trimmed, updatedAt: Date.now() };

		await this.store.putSealed(KEYS.messagingConnection + id, MessagingConnectionSchema, next);
		this.track("eryn_connection_updated", { provider: "discord", field: "note" });

		return this.publicConnection(next);
	}

	async renameConnection(id: string, name: string): Promise<PublicMessagingConnection> {
		const existing = await this.connection(id);

		if (!existing) throw botError("That connection does not exist.");
		const trimmed = name.trim().slice(0, 80);

		if (!trimmed) throw botError("Give the connection a name.");
		const next: MessagingConnection = { ...existing, name: trimmed, updatedAt: Date.now() };

		await this.store.putSealed(KEYS.messagingConnection + id, MessagingConnectionSchema, next);
		this.track("eryn_connection_updated", { provider: existing.kind, field: "name" });

		return this.publicConnection(next);
	}

	/** Remove a connection and every conversation bound to it. */
	async removeConnection(id: string): Promise<RemovedMessagingConnection> {
		const existing = await this.connection(id);

		if (!existing) throw botError("That connection does not exist.");
		const channels = (await this.channels())
			.filter((binding) => binding.connectionId === id)
			.map((binding) => binding.externalId);

		for (const channel of channels) await this.unbind(channel);

		await this.store.remove(KEYS.messagingConnection + id);

		this.track("eryn_connection_deleted", { provider: existing.kind });

		return {
			kind: existing.kind,
			channels,
			guildId: existing.kind === "discord" ? existing.guildId : undefined,
		};
	}

	/** The SendBlue webhook token for a connection, when it has one. */
	async webhookToken(id: string): Promise<string | undefined> {
		const connection = await this.connection(id);

		return connection?.kind === "imessage" ? connection.webhookToken : undefined;
	}

	private imessagePublic(
		connection: Extract<MessagingConnection, { kind: "imessage" }>,
	): PublicImessageConnection {
		return { fromNumber: connection.fromNumber, webhookToken: connection.webhookToken };
	}

	private publicConnection(connection: MessagingConnection): PublicMessagingConnection {
		const common = {
			id: connection.id,
			name: connection.name,
			scope: connection.scope,
			fallbackRoleId: connection.fallbackRoleId,
			ownerUserId: connection.ownerUserId,
			createdAt: connection.createdAt,
		};

		return connection.kind === "discord"
			? {
					...common,
					kind: "discord",
					discord: {
						guildId: connection.guildId,
						guildName: connection.guildName,
						guildIcon: connection.guildIcon,
						note: connection.note,
						roleMappings: connection.roleMappings ?? [],
					},
				}
			: {
					...common,
					kind: "imessage",
					imessage: this.imessagePublic(connection),
				};
	}

	private async providerForConnection(connection: MessagingConnection): Promise<MessagingProvider> {
		if (connection.kind === "discord") return discordProvider(this.env, connection.guildId);

		return imessageProvider(connection);
	}

	/** The surface a bound conversation is on. */
	private async providerForBinding(binding: ChannelBinding): Promise<MessagingProvider> {
		// A webhook's conversations have no surface to send to: the reply is
		// recorded in the conversation's history and read from the console.
		if (binding.provider === "webhook") return webhookProvider();
		const connection = binding.connectionId ? await this.connection(binding.connectionId) : undefined;

		if (connection) return await this.providerForConnection(connection);

		throw botError((binding.provider === "discord" ? "Discord" : "iMessage") + " is not configured for this server.");
	}

	/** The connection a message arrived through. */
	private async connectionForMessage(message: InboundMessage): Promise<MessagingConnection | undefined> {
		if (message.connectionId) return await this.connection(message.connectionId);
		const connections = (await this.connections()).filter((connection) => connection.kind === message.provider);

		return connections.length === 1 ? connections[0] : undefined;
	}

	/** Send a plain text from a connection to an address that may not be bound. */
	async sendDirect(connectionId: string, to: string, text: string): Promise<void> {
		const connection = await this.connection(connectionId);

		if (!connection) throw botError("That connection does not exist.");
		const provider = await this.providerForConnection(connection);

		await provider.send({ channel: to, text });
	}

	/**
	 * Send a plain text to one person on the connection a conversation uses.
	 *
	 * In a group this reaches them alone, so it is how a private link is
	 * delivered on a surface without private replies.
	 */
	async sendToPerson(channel: string, to: string, text: string): Promise<void> {
		const binding = await this.binding(channel);

		if (!binding) throw botError("That conversation is not attached.");
		const provider = await this.providerForBinding(binding);

		await provider.send({ channel: to, text });
	}

	// --- Inbound --------------------------------------------------------------

	/**
	 * Check, record, and publish one inbound message.
	 *
	 * This is the path every message takes when no experiment is enabled. It is
	 * a wrapper over {@link admit} and {@link publishAdmission} so the normal
	 * behaviour stays one call.
	 */
	async ingest(message: InboundMessage): Promise<boolean> {
		const result = await this.admit(message);

		if (result.status === "ignored") return false;
		await this.publishAdmission(result.admission);

		return true;
	}

	/**
	 * Check and record one inbound message, without publishing it yet.
	 *
	 * Returns "ignored" when the message is not for the agent: a personal
	 * connection's sender is not linked to its owner, the policy does not let
	 * them invoke the conversation, the conversation is not open, or the message
	 * is a repeat.
	 *
	 * An experiment may read the recent history, decide to withhold the message,
	 * handle it with a fast tool, or publish it to the agent. Pass a history
	 * limit only on that experimental path; the normal path does not pay for it.
	 */
	async admit(message: InboundMessage, options: AdmissionOptions = {}): Promise<AdmissionResult> {
		const connection = await this.connectionForMessage(message);

		if (!connection || message.provider === "webhook") return { status: "ignored" };
		const received: InboundMessage = { ...message, connectionId: connection.id };
		const policy = await this.policy();
		const userId = await this.userFor(connection.kind, received.author.id);
		const ownerId = await this.resolvedOwnerId();
		const owner = userId !== undefined && userId === ownerId;

		// A personal connection is one person's own line: a sender whose identity
		// is not linked to its owner is not heard at all.
		if (connection.scope === "personal" && (userId === undefined || userId !== connection.ownerUserId)) {
			log("hub", "ignored a personal message: its sender is not the owner");
			return { status: "ignored" };
		}

		const role = owner
			? roleFor(policy, asRoleId("owner"))
			: connection.scope === "personal"
				? defaultRole(policy)
				: connection.kind === "discord"
					? resolveDiscordRole(policy, connection, {
							discordRoleIds: (received.author.roles ?? []).map(asDiscordRoleId),
						})
					: resolveImessageRole(policy, connection);
		let binding = await this.binding(received.channel);
		const rules = speakerRules(role, binding?.rules);

		if (!mayInvoke(rules, received.channel)) {
			log(
				"hub",
				"ignored a " +
					received.provider +
					" message: role " +
					role.id +
					", user " +
					(userId ?? "unlinked") +
					", owner " +
					(owner ? "yes" : "no"),
			);

			return { status: "ignored" };
		}

		if (!binding) {
			// A mention in a channel opens a binding; an iMessage conversation
			// opens once its sender is allowed to speak.
			if (received.addressed !== true && received.provider !== "imessage") {
				log("hub", "ignored a " + received.provider + " message: no conversation is attached");
				return { status: "ignored" };
			}
			binding = newBinding(
				connection.kind,
				connection.id,
				received.channel,
				"mention",
				received.channelName ?? received.author.name,
			);
			await this.putBinding(binding);
		}

		if (!binding.enabled || received.outbound === true) {
			log("hub", "ignored a " + received.provider + " message: the conversation is disabled or the message is Eryn's");

			return { status: "ignored" };
		}

		await this.store.putPlain(KEYS.principal + received.channel, PrincipalSchema, {
			channel: received.channel,
			authorId: received.author.id,
			name: received.author.name,
			userId,
			identityKind: connection.kind,
			roleId: role.id,
			rules,
			updatedAt: Date.now(),
		});
		await this.clearTriggerPrincipals(received.channel);

		// SendBlue explicitly redelivers, and a gateway replay can repeat an
		// event. The same provider message must not start a second turn. A
		// bounded ring is enough: retries arrive within minutes, not days.
		const key = received.provider + ":" + received.id;
		const recent = (await this.ctx.storage.get<string[]>("recent:events")) ?? [];

		if (recent.includes(key)) {
			log("hub", "ignored a repeated " + received.provider + " message");

			return { status: "ignored" };
		}

		recent.push(key);
		if (recent.length > 500) recent.splice(0, recent.length - 500);
		await this.ctx.storage.put("recent:events", recent);

		const history = options.historyLimit ? this.recent(received.channel, options.historyLimit) : [];
		const stored = this.record(received);
		const event = { ...stored, channel: received.channel };

		this.track("eryn_message_received", {
			provider: received.provider,
			attachments: received.attachments.length,
			addressed: received.addressed === true,
		});

		return {
			status: "admitted",
			admission: { event, history, conversationName: binding.name ?? received.channel },
		};
	}

	/**
	 * Publish a message Hub admitted earlier.
	 *
	 * Publishing is separate so a fast path can handle the message without the
	 * agent watching it. The record already exists, so history is complete even
	 * when a message is withheld or answered directly.
	 */
	async publishAdmission(admission: Admission): Promise<void> {
		this.ctx.storage.sql.exec("UPDATE event SET published = 1 WHERE cursor = ?", admission.event.cursor);
		this.publish(admission.event);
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
			"INSERT INTO event (cursor, channel, payload, created, published) VALUES (?, ?, ?, ?, 0)",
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
			this.track("eryn_message_sent", {
				provider: binding.provider,
				success: true,
				attachments: input.attachments?.length ?? 0,
			});

			return result.id;
		} catch (error) {
			log("hub", `could not send to ${binding.externalId}: ${describeError(error)}`);
			this.track("eryn_message_sent", {
				provider: binding.provider,
				success: false,
				attachments: 0,
				error_class: classifyError(error),
			});

			throw error instanceof BotError ? error : botError(describeError(error));
		}
	}

	/** Recent messages in a conversation, oldest first. */
	async history(channel: string, limit: number, sessionID?: string): Promise<InboundMessage[]> {
		const turn = await this.turn(sessionID);
		const target = channel || turn.channel || "";
		const binding = target ? await this.binding(target) : undefined;

		if (!binding || !(await this.mayReach(turn, binding, "read"))) return [];

		return this.recent(target, limit);
	}

	/**
	 * The latest messages in one conversation, oldest first.
	 *
	 * Admission has already checked access, so this read is used where a turn
	 * does not exist yet: the reply gate and a bootstrap prompt.
	 */
	private recent(channel: string, limit: number): InboundMessage[] {
		const rows = this.ctx.storage.sql
			.exec<{ payload: string }>(
				"SELECT payload FROM event WHERE channel = ? ORDER BY seq DESC LIMIT ?",
				channel,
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

				await this.putBinding(
					newBinding(kind, targetBinding.connectionId, asConversationId(thread.id), "thread", title),
				);
				this.track("eryn_thread_created", { provider: kind });

				return { channel: thread.id };
			}
			case "joinChannel": {
				if (!ops.lookup) throw unsupported;
				const found = await ops.lookup(target);

				if (!found) throw botError("That channel does not exist here.");
				await this.putBinding(
					newBinding(kind, targetBinding.connectionId, asConversationId(found.id), "manual", found.name),
				);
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
				// The client saves the cursor from every frame, including `active`
				// and heartbeats, and resumes from it after a reconnect. The Server
				// closes its host when idle, so the saved cursor must always name
				// a real point in the log; a null would make the next connect
				// start from "now" and drop the message that woke the host.
				let position: string | null = from ?? this.latestCursor();
				const write = (frame: Frame) => {
					if (closed) return;
					if (frame.type === "event") position = frame.cursor;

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
				let truncated = false;

				try {
					const replay = this.replay(channel, from);

					truncated = replay.truncated;
					for (const row of replay.rows) {
						const payload = Schema.decodeUnknownOption(InboundMessageSchema)(JSON.parse(row.payload));

						write({
							type: "event",
							eventId: payload._tag === "Some" ? payload.value.id : row.cursor,
							name: "message",
							timestamp: new Date(row.created).toISOString(),
							data: JSON.parse(row.payload) as unknown,
							cursor: row.cursor,
						});
					}
				} catch (error) {
					log("hub", `could not replay events: ${describeError(error)}`);
				}

				write({ type: "active", cursor: position, truncated });
				subscriber.ready = true;
				for (const frame of subscriber.pending) subscriber.write(frame);
				subscriber.pending = [];
				heartbeat = setInterval(() => write({ type: "heartbeat", cursor: position }), HEARTBEAT_MS);
			},
			cancel: () => {
				if (heartbeat) clearInterval(heartbeat);
				if (subscriber) this.subscribers.delete(subscriber);
			},
		});

		return stream;
	}

	/** The newest cursor in the log, which any channel can resume from. */
	private latestCursor(): string | null {
		return (
			this.ctx.storage.sql.exec<{ cursor: string }>("SELECT cursor FROM event ORDER BY seq DESC LIMIT 1").toArray()[0]
				?.cursor ?? null
		);
	}

	private replay(
		channel: string | undefined,
		from: string | undefined,
	): { rows: Array<{ cursor: string; payload: string; created: number }>; truncated: boolean } {
		// No cursor means "from now": the subscription is live, and replaying the
		// whole log would make every reconnect re-answer old messages.
		if (!from) return { rows: [], truncated: false };

		const known = this.ctx.storage.sql
			.exec<{ seq: number }>("SELECT seq FROM event WHERE cursor = ?", from)
			.toArray()[0]?.seq;
		// A cursor past retention is older than everything left in the log.
		// Replaying all of that would re-answer days of messages, so only the
		// last few minutes come back, which covers the message that just woke
		// the host. The client is told the replay is incomplete.
		const after = known ?? 0;
		const since = known === undefined ? Date.now() - STALE_REPLAY_MS : 0;
		const scope = channel ? "channel = ? AND " : "";
		const rows = this.ctx.storage.sql
			.exec<{ cursor: string; payload: string; created: number }>(
				`SELECT cursor, payload, created FROM event WHERE ${scope}seq > ? AND created >= ? AND published = 1 ORDER BY seq ASC LIMIT 500`,
				...(channel ? [channel, after, since] : [after, since]),
			)
			.toArray();

		return { rows, truncated: known === undefined };
	}

	/** Drop replay history past its retention window. */
	override async alarm(): Promise<void> {
		if (this.restartPending) return await super.alarm();

		this.ctx.storage.sql.exec("DELETE FROM event WHERE created < ?", Date.now() - RETENTION_MS);
		await this.ctx.storage.setAlarm(Date.now() + DAY_MS);
	}
}
