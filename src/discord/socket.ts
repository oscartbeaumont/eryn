/**
 * Minimal Discord gateway client.
 *
 * One connection is kept open per shard, with heartbeats, resumable sessions,
 * and backoff reconnects. It knows nothing about OpenCode: the owner supplies
 * callbacks for the events it cares about (messages, interactions, guild
 * changes, thread creation, channel and thread updates and deletions).
 *
 * A shard is the unit Discord reconnects and resumes independently, and a bot
 * in more than 2,500 guilds must use several. `DiscordSocket` owns the set and
 * keeps the face the single connection used to have: open when every shard is
 * open, stale when any shard is old, and ensure/recycle across the set.
 *
 * A connection does not have to live in one place. `suspend()` closes every
 * shard in a way Discord keeps resumable and `sessions()` returns what a later
 * connection needs to resume, so a short-lived owner such as a cron invocation
 * can hold the gateway for a minute and hand it to the next one. Discord
 * replays anything sent in between.
 */

import { Schema } from "effect";

import { describeError } from "../errors.ts";
import { isString, jsonBody, numberField, stringField } from "../json.ts";
import type { DiscordAttachment, DiscordUser } from "./api";
import type { DiscordComponent } from "./components";

const GATEWAY_URL = "wss://gateway.discord.gg/";

/**
 * Discord allows one IDENTIFY per five seconds per shard bucket. Starting the
 * shards apart keeps a restart inside that budget without tracking the bucket.
 */
const IDENTIFY_SPACING_MS = 5_000;

/**
 * GUILDS | GUILD_MESSAGES | MESSAGE_CONTENT.
 *
 * GUILDS is what carries GUILD_CREATE, which is how an install is noticed.
 * MESSAGE_CONTENT is privileged and must also be enabled in the portal.
 */
const INTENTS = (1 << 0) | (1 << 9) | (1 << 15);

const RECONNECT_DELAYS = [1_000, 2_000, 5_000, 10_000, 30_000, 60_000];

/**
 * Cloudflare stops pinning a Durable Object 15 minutes after an outbound
 * connection opens, and evicts it shortly after if nothing else pins it.
 *
 * Recycling a socket opens a fresh connection and restarts that window, so the
 * alarm must reach it well inside 15 minutes. Six minutes leaves room for a
 * late or missed alarm; getting this wrong kills the bot's gateway sockets and
 * drops every message until the next wake.
 */
const CONNECTION_RECYCLE_MS = 6 * 60_000;

/** Discord closes with these codes when the bot configuration itself is wrong. */
const FATAL_CLOSE_CODES = new Set([4004, 4012, 4013, 4014]);

/**
 * Discord closes with these codes when this connection's shard layout is
 * wrong. Reconnecting the same way would fail again, so the owner has to
 * rebuild the shards from Discord's current recommendation.
 */
const RESHARD_CLOSE_CODES = new Set([4010, 4011]);

/** Discord closes with these codes when the session cannot be resumed, so re-identify instead. */
const SESSION_RESET_CLOSE_CODES = new Set([4007, 4009]);

/** The subset of a Discord message this bot reads. */
export interface DiscordMessage {
	id: string;
	channel_id: string;
	guild_id?: string;
	content?: string;
	webhook_id?: string;
	author?: DiscordUser;
	/** The author's guild membership, which carries their server nickname. */
	member?: { nick?: string };
	mentions?: DiscordUser[];
	mention_roles?: string[];
	thread?: { id: string; parent_id?: string };
	/** Files the message carries. The URL is signed by Discord and short-lived. */
	attachments?: DiscordAttachment[];
	/**
	 * The message this one replies to, when Discord included it. A reply often
	 * asks about the screenshot in the message above, so its files matter too.
	 */
	referenced_message?: DiscordMessage | null;
	/** The ids a reply points at, used when `referenced_message` is absent. */
	message_reference?: { message_id?: string; channel_id?: string; guild_id?: string };
}

/**
 * The subset of a channel this bot reads. A thread is a channel, so a thread's
 * creation and deletion arrive in this shape too.
 */
export interface DiscordChannel {
	id: string;
	type?: number;
	guild_id?: string;
	/** The channel a thread was created in. */
	parent_id?: string;
	name?: string;
	/** Discord sets this on a thread whose creation this event is reporting. */
	newly_created?: boolean;
}

/** A guild the bot has just been added to (or that it can already see). */
export interface DiscordGuildCreate {
	id: string;
	name?: string;
	owner_id?: string;
	system_channel_id?: string;
	/** False when the bot joined but needs to pass membership screening. */
	unavailable?: boolean;
}

/** One input filled into a modal. */
export interface DiscordModalSubmitComponent {
	readonly type: number;
	readonly custom_id: string;
	readonly value?: string;
	readonly values?: readonly string[];
}

/** The subset of a Discord interaction this bot reads. */
/** One option on an application command, including a subcommand's own options. */
export interface DiscordCommandOptionPayload {
	readonly name?: string;
	readonly type?: number;
	readonly options?: readonly { readonly name?: string; readonly type?: number; readonly value?: Schema.Json }[];
}

export interface DiscordInteraction {
	id: string;
	application_id: string;
	/** 2 application command, 3 message component, 5 modal submit. */
	type: number;
	token: string;
	guild_id?: string;
	channel_id?: string;
	data?: {
		name?: string;
		type?: number;
		custom_id?: string;
		component_type?: number;
		values?: readonly string[];
		components?: readonly { components?: readonly DiscordModalSubmitComponent[] }[];
		/** The resolved subcommand path of an application command. */
		options?: readonly DiscordCommandOptionPayload[];
	};
	member?: { user?: DiscordUser; nick?: string; permissions?: string };
	user?: DiscordUser;
	/** The message a component interaction came from. */
	message?: {
		id: string;
		flags?: number;
		content?: string;
		components?: readonly DiscordComponent[];
	};
}

export interface DiscordSocketHandlers {
	onMessage(message: DiscordMessage): void;
	onInteraction(interaction: DiscordInteraction): void;
	onGuild(guild: DiscordGuildCreate): void;
	/** A guild was renamed or otherwise updated. */
	onGuildUpdate(guild: DiscordGuildCreate): void;
	/** A thread was created, or the bot was added to one. */
	onThreadCreate(thread: DiscordChannel): void;
	/**
	 * A channel or thread was updated, which is how a rename arrives. Threads
	 * are channels, so both forms are passed here.
	 */
	onChannelUpdate(channel: DiscordChannel): void;
	/** A channel or thread was deleted. Threads are channels, so both arrive here. */
	onChannelDelete(channel: DiscordChannel): void;
}

type DiscordEventHandler = (data: Schema.Json | undefined, handlers: DiscordSocketHandlers) => void;

/**
 * Hand a dispatch payload to its handler once the fields the handler reads are
 * present; anything else is dropped, because a malformed event is not worth
 * failing the connection over.
 */
function dispatch<T>(data: Schema.Json | undefined, required: readonly string[], use: (payload: T) => void): void {
	if (required.some((key) => stringField(data, key) === undefined)) return;
	// SAFETY: the caller names the fields its handler reads; a dispatch carrying
	// them is the payload Discord documents for that event.
	use(data as T);
}

function dispatchChannelUpdate(data: Schema.Json | undefined, handlers: DiscordSocketHandlers): void {
	dispatch(data, ["id"], (channel: DiscordChannel) => handlers.onChannelUpdate(channel));
}

function dispatchChannelDelete(data: Schema.Json | undefined, handlers: DiscordSocketHandlers): void {
	dispatch(data, ["id"], (channel: DiscordChannel) => handlers.onChannelDelete(channel));
}

/** Dispatch handlers keyed by Discord's gateway event name. */
interface DiscordEventHandlerTable {
	readonly [event: string]: DiscordEventHandler;
}

/**
 * The gateway dispatch events this bot acts on, keyed by Discord's event name.
 * Each handler ignores a payload that is not the shape its event promises.
 */
const DISCORD_EVENTS: DiscordEventHandlerTable = {
	MESSAGE_CREATE(data, handlers) {
		dispatch(data, ["id", "channel_id"], (message: DiscordMessage) => handlers.onMessage(message));
	},
	INTERACTION_CREATE(data, handlers) {
		dispatch(data, ["id", "token"], (interaction: DiscordInteraction) => handlers.onInteraction(interaction));
	},
	GUILD_CREATE(data, handlers) {
		dispatch(data, ["id"], (guild: DiscordGuildCreate) => handlers.onGuild(guild));
	},
	GUILD_UPDATE(data, handlers) {
		dispatch(data, ["id"], (guild: DiscordGuildCreate) => handlers.onGuildUpdate(guild));
	},
	THREAD_CREATE(data, handlers) {
		dispatch(data, ["id"], (thread: DiscordChannel) => handlers.onThreadCreate(thread));
	},
	// A thread is a channel: Discord names a thread update THREAD_UPDATE, but
	// other updates can arrive as CHANNEL_UPDATE, so both go to the same place.
	CHANNEL_UPDATE: dispatchChannelUpdate,
	THREAD_UPDATE: dispatchChannelUpdate,
	// A thread's own deletion can arrive as THREAD_DELETE or CHANNEL_DELETE.
	CHANNEL_DELETE: dispatchChannelDelete,
	THREAD_DELETE: dispatchChannelDelete,
};

const GatewayPayloadSchema = Schema.Struct({
	op: Schema.Finite,
	// Discord fills t and s with null on frames that are not dispatch events
	// (HELLO and heartbeat acknowledgements), so null is part of the envelope.
	t: Schema.optional(Schema.NullOr(Schema.String)),
	s: Schema.optional(Schema.Union([Schema.Finite, Schema.Null])),
	d: Schema.optional(Schema.Json),
});

type GatewayPayload = typeof GatewayPayloadSchema.Type;

/** What one shard needs to resume its session on a new connection. */
export interface ShardSession {
	readonly session: string;
	readonly sequence: number | null;
	/** Discord asks resumes to use this URL rather than the default gateway. */
	readonly resumeUrl?: string;
}

/** One connection: a single shard of the bot's gateway. */
class DiscordShard {
	private socket: WebSocket | undefined;
	private heartbeat: ReturnType<typeof setTimeout> | undefined;
	private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
	private startTimer: ReturnType<typeof setTimeout> | undefined;
	private sequence: number | null = null;
	private session: string | undefined;
	private resumeUrl: string | undefined;
	/** How many times this shard has sent IDENTIFY, which Discord limits per day. */
	identifies = 0;
	private intervalMs = 45_000;
	private awaitingAck = 0;
	private attempt = 0;
	private connectedAt = 0;
	private disposed = false;
	private broken = false;
	private reshard = false;

	private readonly token: string;
	private readonly shard: { index: number; count: number };
	private readonly log: (message: string) => void;
	private readonly handlers: DiscordSocketHandlers;

	constructor(
		token: string,
		shard: { index: number; count: number },
		log: (message: string) => void,
		handlers: DiscordSocketHandlers,
		resume?: ShardSession,
	) {
		this.token = token;
		this.shard = shard;
		this.log = log;
		this.handlers = handlers;

		if (resume) {
			this.session = resume.session;
			this.sequence = resume.sequence;
			this.resumeUrl = resume.resumeUrl;
		}
	}

	/** The session to resume on a later connection, once Discord has given one. */
	get resumable(): ShardSession | undefined {
		if (!this.session) return undefined;

		return this.resumeUrl
			? { session: this.session, sequence: this.sequence, resumeUrl: this.resumeUrl }
			: { session: this.session, sequence: this.sequence };
	}

	/** True when Discord rejected the bot configuration itself, such as a missing intent. */
	get fatallyClosed(): boolean {
		return this.broken;
	}

	/** True when this shard's layout is wrong and the set has to be rebuilt. */
	get reshardRequired(): boolean {
		return this.reshard;
	}

	get open(): boolean {
		return this.socket !== undefined && this.socket.readyState === WebSocket.OPEN;
	}

	/** True once the connection has been open long enough that Cloudflare may evict the object. */
	get stale(): boolean {
		return this.open && Date.now() - this.connectedAt > CONNECTION_RECYCLE_MS;
	}

	/**
	 * Connect when idle, optionally waiting for the shard's turn to identify.
	 * Safe to call repeatedly, from setup or from an alarm.
	 */
	ensure(startAt = 0): void {
		if (this.disposed || this.broken || this.reshard) return;

		if (this.socket || this.reconnectTimer || this.startTimer) return;
		const wait = startAt - Date.now();

		if (wait > 0) {
			this.startTimer = setTimeout(() => {
				this.startTimer = undefined;
				this.connect();
			}, wait);

			return;
		}

		this.connect();
	}

	/** Drop the current socket and resume the session on a fresh one. */
	recycle(): void {
		if (this.disposed || this.broken || this.reshard) return;

		if (!this.socket) {
			this.ensure();

			return;
		}

		this.reconnect("connection refresh");
	}

	/**
	 * Close without ending the session, so a later connection can resume it.
	 * Discord ends a session closed with 1000 or 1001 and keeps any other.
	 */
	suspend(): void {
		this.close(4000, "Eryn handing over");
	}

	stop(): void {
		this.close(1000, "Eryn shutting down");
	}

	private close(code: number, reason: string): void {
		this.disposed = true;
		this.stopHeartbeat();

		for (const timer of [this.reconnectTimer, this.startTimer]) {
			if (timer !== undefined) clearTimeout(timer);
		}

		this.reconnectTimer = undefined;
		this.startTimer = undefined;
		const socket = this.socket;
		this.socket = undefined;

		try {
			socket?.close(code, reason);
		} catch {
			// The socket is already gone; nothing to clean up.
		}
	}

	/** A log line that names the shard only when there is more than one. */
	private say(message: string): string {
		return this.shard.count > 1 ? `shard ${this.shard.index + 1}/${this.shard.count}: ${message}` : message;
	}

	private connect(): void {
		if (this.disposed || this.broken || this.reshard) return;
		this.stopHeartbeat();
		// The ACK counter belongs to one socket. Carrying it into a fresh
		// connection would make the first scheduled beat look unacknowledged and
		// reconnect a healthy shard forever.
		this.awaitingAck = 0;

		let socket: WebSocket;

		try {
			const query = new URLSearchParams({
				v: "10",
				encoding: "json",
				shard: String(this.shard.index),
				num_shards: String(this.shard.count),
			});

			// A session resumes on the URL Discord gave for it.
			const base = this.session && this.resumeUrl ? this.resumeUrl.replace(/\/?$/, "/") : GATEWAY_URL;

			socket = new WebSocket(`${base}?${query}`);
		} catch (error) {
			this.reconnect(`connect failed (${describeError(error)})`);

			return;
		}

		this.socket = socket;

		socket.addEventListener("open", () => {
			this.connectedAt = Date.now();
		});
		socket.addEventListener("message", (event) => {
			this.receive(event);
		});
		socket.addEventListener("error", () => {
			this.log(this.say("gateway socket error"));
		});
		socket.addEventListener("close", (event) => {
			if (this.socket !== socket) return;
			this.socket = undefined;

			if (RESHARD_CLOSE_CODES.has(event.code)) {
				this.reshard = true;
				this.stopHeartbeat();
				this.log(
					this.say(`gateway closed with ${event.code}; Discord says the shard count is wrong, so it has to be rebuilt.`),
				);

				return;
			}

			if (FATAL_CLOSE_CODES.has(event.code)) {
				this.broken = true;
				this.stopHeartbeat();
				this.log(
					this.say(
						`gateway closed with ${event.code}; not reconnecting. ` +
							"Check the bot token, that the bot is in the guild, and that the Message Content intent is enabled.",
					),
				);

				return;
			}

			if (SESSION_RESET_CLOSE_CODES.has(event.code)) this.forget();

			this.reconnect(`socket closed (${event.code})`);
		});
	}

	private receive(event: MessageEvent): void {
		const raw = event.data as Schema.Json | undefined;

		if (!isString(raw)) return;

		let payload: GatewayPayload;

		try {
			// Every frame is JSON; decode the envelope before touching any field.
			payload = Schema.decodeUnknownSync(GatewayPayloadSchema)(JSON.parse(raw));
		} catch {
			this.log(this.say("gateway sent unreadable JSON"));

			return;
		}

		this.handlePayload(payload);
	}

	/** Apply one decoded frame, which is mostly an opcode switch. */
	private handlePayload(payload: GatewayPayload): void {
		switch (payload.op) {
			case 10:
				this.handleHello(payload);
				break;
			case 11:
				this.awaitingAck = 0;
				break;
			case 1:
				this.sendHeartbeat();
				break;
			case 7:
				this.reconnect("gateway requested reconnect");
				break;
			case 9:
				this.handleInvalidSession(payload.d === true);
				break;
			case 0:
				this.handleDispatch(payload);
				break;
			default:
				break;
		}
	}

	/** Opcode 10: the heartbeat interval, then identify or resume. */
	private handleHello(payload: GatewayPayload): void {
		const interval = numberField(payload.d, "heartbeat_interval");

		if (interval !== undefined && interval > 0) this.intervalMs = Math.max(5_000, interval);

		if (this.session) {
			this.send(jsonBody({ op: 6, d: { token: this.token, session_id: this.session, seq: this.sequence ?? 0 } }));
		} else {
			this.identifies += 1;
			this.send(
				jsonBody({
					op: 2,
					d: {
						token: this.token,
						intents: INTENTS,
						shard: [this.shard.index, this.shard.count],
						properties: { os: "cloudflare-workers", browser: "Eryn", device: "Eryn" },
					},
				}),
			);
		}

		this.startHeartbeat();
	}

	/** Opcode 9: a session that cannot resume starts over, one that can resumes. */
	private handleInvalidSession(resumable: boolean): void {
		if (!resumable) this.forget();

		this.reconnect(resumable ? "invalid session, resuming" : "invalid session, re-identifying");
	}

	/** Opcode 0: a sequenced event, dispatched by its name. */
	private handleDispatch(payload: GatewayPayload): void {
		if (payload.s !== null && payload.s !== undefined) this.sequence = payload.s;

		if (payload.t === "READY") {
			const session = stringField(payload.d, "session_id");

			if (session !== undefined) this.session = session;
			this.resumeUrl = stringField(payload.d, "resume_gateway_url");
			this.attempt = 0;
			this.log(this.say("gateway connected"));
		} else if (payload.t === "RESUMED") {
			this.attempt = 0;
			this.log(this.say("gateway resumed"));
		} else if (payload.t) {
			DISCORD_EVENTS[payload.t]?.(payload.d, this.handlers);
		}
	}

	private forget(): void {
		this.session = undefined;
		this.sequence = null;
		this.resumeUrl = undefined;
	}

	private sendHeartbeat(): void {
		if (!this.open) return;
		this.awaitingAck += 1;
		this.send(jsonBody({ op: 1, d: this.sequence }));
	}

	private startHeartbeat(): void {
		this.stopHeartbeat();

		const beat = () => {
			// Discord expects each heartbeat to be acknowledged before the next
			// one. Checking before sending is what makes that true: checking after
			// would already count the beat just sent, whose ACK cannot have
			// arrived, and would reconnect every healthy socket.
			if (this.awaitingAck >= 1) {
				this.reconnect("heartbeat was not acknowledged");

				return;
			}

			this.sendHeartbeat();
			this.heartbeat = setTimeout(beat, this.intervalMs);
		};

		// Discord expects the first heartbeat after a jittered fraction of the interval.
		this.heartbeat = setTimeout(beat, Math.max(1_000, this.intervalMs * (0.9 + Math.random() * 0.1)));
	}

	private stopHeartbeat(): void {
		if (this.heartbeat === undefined) return;
		clearTimeout(this.heartbeat);
		this.heartbeat = undefined;
	}

	private reconnect(reason: string): void {
		if (this.disposed || this.broken || this.reshard) return;
		this.stopHeartbeat();
		const socket = this.socket;
		this.socket = undefined;

		try {
			socket?.close(4000, reason.slice(0, 100));
		} catch {
			// The socket is already gone.
		}

		if (this.reconnectTimer !== undefined) return;

		const delay = RECONNECT_DELAYS[Math.min(this.attempt, RECONNECT_DELAYS.length - 1)] ?? 60_000;
		this.attempt += 1;
		this.log(this.say(`gateway reconnecting in ${Math.round(delay / 1_000)}s (${reason})`));
		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = undefined;
			this.connect();
		}, delay);
	}

	private send(payload: Schema.Json): void {
		const socket = this.socket;

		if (!socket || socket.readyState !== WebSocket.OPEN) return;

		try {
			socket.send(JSON.stringify(payload));
		} catch (error) {
			this.log(this.say(`gateway send failed: ${describeError(error)}`));
		}
	}
}

/**
 * The bot's gateway, one connection per shard.
 *
 * The owner only ever talks to this: it never has to know how many shards are
 * open. With one shard it is exactly the single connection it replaced.
 */
export class DiscordSocket {
	private readonly shards: DiscordShard[];
	private disposed = false;

	constructor(
		token: string,
		log: (message: string) => void,
		handlers: DiscordSocketHandlers,
		shards = 1,
		resume: readonly (ShardSession | undefined)[] = [],
	) {
		const count = Math.max(1, Math.floor(shards));
		// Sessions saved under another shard layout belong to other shards.
		const saved = resume.length === count ? resume : [];

		this.shards = Array.from(
			{ length: count },
			(_, index) => new DiscordShard(token, { index, count }, log, handlers, saved[index]),
		);
	}

	/** Each shard's session, in shard order, for a later connection to resume. */
	sessions(): (ShardSession | undefined)[] {
		return this.shards.map((shard) => shard.resumable);
	}

	/** How many IDENTIFYs the shards have sent. */
	get identifies(): number {
		return this.shards.reduce((total, shard) => total + shard.identifies, 0);
	}

	/** True when every shard is connected. */
	get open(): boolean {
		return this.shards.every((shard) => shard.open);
	}

	/** True when any shard has been open long enough that Cloudflare may evict the object. */
	get stale(): boolean {
		return this.shards.some((shard) => shard.stale);
	}

	/** True when Discord rejected the bot configuration for every shard. */
	get fatallyClosed(): boolean {
		return this.shards.every((shard) => shard.fatallyClosed);
	}

	/** True when Discord says the shard layout is wrong, so the set has to be rebuilt. */
	get reshardRequired(): boolean {
		return this.shards.some((shard) => shard.reshardRequired);
	}

	/** How many shards are connected, for the health endpoint. */
	get status() {
		return { total: this.shards.length, open: this.shards.filter((shard) => shard.open).length };
	}

	/** Connect every shard that is idle, spacing the identifies Discord rate limits. */
	ensure(): void {
		if (this.disposed) return;
		const now = Date.now();
		this.shards.forEach((shard, index) => shard.ensure(now + index * IDENTIFY_SPACING_MS));
	}

	/** Drop the stale shards and resume them on fresh connections. */
	recycle(): void {
		if (this.disposed) return;

		for (const shard of this.shards) {
			if (shard.stale) shard.recycle();
		}
	}

	stop(): void {
		this.disposed = true;

		for (const shard of this.shards) shard.stop();
	}

	/** Close every shard but keep the sessions resumable. */
	suspend(): void {
		this.disposed = true;

		for (const shard of this.shards) shard.suspend();
	}
}

/** The component payload a modal submit carries, flattened to `custom_id -> value`. */
export function modalValues(interaction: DiscordInteraction): Record<string, string> {
	return Object.fromEntries(
		(interaction.data?.components ?? []).flatMap((row) =>
			(row.components ?? []).flatMap((component) =>
				isString(component.custom_id)
					? [[component.custom_id, component.value ?? component.values?.[0] ?? ""]]
					: [],
			),
		),
	);
}
