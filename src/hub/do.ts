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
import { cursor as newCursor } from "../core/ids.ts";
import { ChannelBindingSchema, InboundMessageSchema, MessagingConfigSchema } from "../core/schema.ts";
import type {
	Attachment,
	ChannelBinding,
	InboundMessage,
	MessagingConfig,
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

/** What the settings page may show about a surface: no secrets. */
export interface MessagingStatus {
	readonly discord?: { readonly guildId: string; readonly guildName?: string };
	readonly imessage?: { readonly fromNumber: string };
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
	externalId: string,
	source: ChannelBinding["source"],
	name?: string,
): ChannelBinding {
	return { provider, externalId, name, source, enabled: true, createdAt: Date.now() };
}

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
	async bind(provider: ProviderKind, externalId: string, name?: string): Promise<ChannelBinding> {
		const surface = await this.provider(provider).catch(() => undefined);

		if (!surface) throw botError(`Connect ${provider === "discord" ? "Discord" : "iMessage"} before adding its conversations.`);

		// The bot token is deployment-wide, so a channel id alone proves nothing:
		// a surface that can say which channels belong to this server must agree.
		const lookup = surface.operations.lookup;
		const found = lookup ? await lookup(externalId).catch(() => undefined) : { id: externalId };

		if (!found) throw botError("That conversation is not part of this server's connected workspace.");
		const existing = await this.binding(externalId);
		const binding: ChannelBinding = existing
			? { ...existing, name: name ?? existing.name, enabled: true }
			: newBinding(provider, externalId, "manual", name ?? found.name);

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

		return await this.speakerMay(await this.provider(target.provider), turn, target.externalId, capability);
	}

	// --- Provider configuration -----------------------------------------------

	async setMessaging(config: MessagingConfig): Promise<void> {
		await this.store.putSealed(KEYS.messaging + config.kind, MessagingConfigSchema, config);
	}

	private async messagingConfig(kind: ProviderKind): Promise<MessagingConfig | undefined> {
		return await this.store.sealed(KEYS.messaging + kind, MessagingConfigSchema);
	}

	async messagingStatus(): Promise<MessagingStatus> {
		const discord = await this.messagingConfig("discord");
		const imessage = await this.messagingConfig("imessage");

		return {
			discord: discord?.kind === "discord" ? { guildId: discord.guildId, guildName: discord.guildName } : undefined,
			imessage: imessage?.kind === "imessage" ? { fromNumber: imessage.fromNumber } : undefined,
		};
	}

	/** The surface a conversation is on, built from this server's configuration. */
	private async provider(kind: ProviderKind): Promise<MessagingProvider> {
		const config = await this.messagingConfig(kind);

		if (config?.kind === "discord") return discordProvider(this.env, config.guildId);
		if (config?.kind === "imessage") return imessageProvider(config);

		throw botError((kind === "discord" ? "Discord" : "iMessage") + " is not configured for this server.");
	}

	/**
	 * Whether the sender speaks with the owner's authority.
	 *
	 * The Discord member who connected the guild is the owner. iMessage has no
	 * roles, so the owner's own number is the only identity that may act as
	 * owner; anyone else is granted access like an ordinary member.
	 */
	private async isOwner(message: InboundMessage, policy: ServerPolicy): Promise<boolean> {
		if (message.provider === "discord") return message.author.id === policy.ownerDiscordId;
		const config = await this.messagingConfig("imessage").catch(() => undefined);
		const owner = config?.kind === "imessage" ? config.ownerNumber : undefined;

		return owner !== undefined && sameNumber(message.author.id, owner);
	}

	// --- Inbound --------------------------------------------------------------

	/**
	 * Check, record, and publish one inbound message.
	 *
	 * Returns false when the message is not for the agent: the sender may not
	 * invoke it, the conversation is not open, or the message is a repeat.
	 */
	async ingest(message: InboundMessage): Promise<boolean> {
		const policy = await this.policy();
		const owner = await this.isOwner(message, policy);
		const permissions = owner
			? ownerPermissions()
			: permissionsFor(
					policy,
					{ id: message.author.id, name: message.author.name, roles: message.author.roles ?? [] },
					message.channel,
				);

		if (!owner && (!permissions.invoke || !canUseChannel(permissions, message.channel))) return false;

		let binding = await this.binding(message.channel);

		if (!binding) {
			// A mention in a channel opens a binding; an iMessage conversation
			// opens once its sender is allowed to speak.
			if (message.addressed !== true && message.provider !== "imessage") return false;
			binding = newBinding(message.provider, message.channel, "mention", message.channelName ?? message.author.name);
			await this.putBinding(binding);
		}

		if (!binding.enabled || message.outbound === true) return false;

		await this.store.putPlain(KEYS.principal + message.channel, PrincipalRecordSchema, {
			channel: message.channel,
			authorId: message.author.id,
			name: message.author.name,
			roles: [...(message.author.roles ?? [])],
			permissions,
			updatedAt: Date.now(),
		});
		await this.clearTriggerPrincipals(message.channel);

		// SendBlue explicitly redelivers, and a gateway replay can repeat an
		// event. The same provider message must not start a second turn. A
		// bounded ring is enough: retries arrive within minutes, not days.
		const key = message.provider + ":" + message.id;
		const recent = (await this.ctx.storage.get<string[]>("recent:events")) ?? [];

		if (recent.includes(key)) return false;

		recent.push(key);
		if (recent.length > 500) recent.splice(0, recent.length - 500);
		await this.ctx.storage.put("recent:events", recent);

		const stored = this.record(message);

		this.publish({ ...stored, channel: message.channel });
		this.track("message_received", {
			provider: message.provider,
			attachments: message.attachments.length,
			addressed: message.addressed === true,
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
			const provider = await this.provider(binding.provider);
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
		const kind = (bound ?? home)?.provider;

		if (!kind) throw botError("This session is not attached to a conversation.");
		const provider = await this.provider(kind);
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

				await this.putBinding(newBinding(kind, thread.id, "thread", title));
				this.track("thread_created", { provider: kind });

				return { channel: thread.id };
			}
			case "joinChannel": {
				if (!ops.lookup) throw unsupported;
				const found = await ops.lookup(target);

				if (!found) throw botError("That channel does not exist here.");
				await this.putBinding(newBinding(kind, found.id, "manual", found.name));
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
