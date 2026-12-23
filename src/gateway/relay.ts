/**
 * The Discord gateway, held by the Worker's cron instead of a Durable Object.
 *
 * Discord only delivers guild messages over a WebSocket, and a Durable Object
 * holding an outbound WebSocket can never hibernate, so the old `Gateway`
 * object was billed for every second of the month. A Worker is billed for CPU
 * time, not wall time, and a cron invocation may run for 15 minutes.
 *
 * So every five minutes the cron opens the gateway, resumes the session the
 * previous run left, handles events live for {@link RELAY_WINDOW_MS}, then
 * closes in a way Discord keeps resumable and saves the session to D1. The next
 * run resumes it, and Discord replays whatever was sent during the few seconds
 * in between. A replay can repeat a message; Hub already drops repeats.
 *
 * Five minutes keeps the reconnect rate close to what one long-lived
 * connection sees anyway (the Durable Object this replaced recycled its socket
 * every six), while a run that dies early leaves at most one window uncovered.
 */

import { log, optional } from "../config.ts";
import { database } from "../db/index.ts";
import { discordRest } from "../discord/api.ts";
import { DiscordSocket } from "../discord/socket.ts";
import type { ShardSession } from "../discord/socket.ts";
import { describeError } from "../errors.ts";
import { fromWorker } from "../platform/clients.ts";
import { COMMANDS, DiscordInbound } from "./inbound.ts";

/** How often the cron starts a run. Must match the schedule in `cloudflare.config.ts`. */
export const RELAY_INTERVAL_MS = 5 * 60_000;

/**
 * How long each run holds the gateway, from its scheduled time. The last few
 * seconds of the interval are the hand-over: the run saves the session before
 * the next one starts and reads it.
 */
export const RELAY_WINDOW_MS = RELAY_INTERVAL_MS - 3_000;

/** How often a run saves its position, so a run that is killed loses little. */
const CHECKPOINT_MS = 10_000;

/**
 * Discord allows 1,000 IDENTIFYs a day, and a resume costs none. If resuming
 * keeps failing, stop identifying well before the limit rather than lock the
 * bot out of the gateway for the rest of the day.
 */
const IDENTIFY_BUDGET = 500;

const DAY_MS = 24 * 60 * 60_000;

/** How long to stop after Discord rejects the bot configuration itself. */
const FATAL_PAUSE_MS = 60 * 60_000;

const STATE_KEY = "discord:gateway";

const ORIGIN_KEY = "discord:origin";

/** What one run leaves for the next, in D1's `meta` table. */
interface RelayState {
	botUserId?: string;
	shards?: number;
	sessions?: (ShardSession | null)[];
	/** The command set last registered, so it is registered once per change. */
	commands?: string;
	/** When each recent IDENTIFY was sent. */
	identifies?: number[];
	fatalUntil?: number;
	ranAt?: number;
	/** When the last run started, to tell whether runs are arriving on schedule. */
	startedAt?: number;
	connected?: boolean;
}

/** What a run reports back to the cron. */
export interface RelayRun {
	/**
	 * Whether the previous run started one interval ago, so the relay is
	 * covering the gateway without gaps.
	 */
	readonly onSchedule: boolean;
}

async function readMeta(db: D1Database, key: string): Promise<string | undefined> {
	return (await db.prepare("SELECT value FROM meta WHERE key = ?").bind(key).first<{ value: string }>())?.value;
}

async function writeMeta(db: D1Database, key: string, value: string): Promise<void> {
	await db
		.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
		.bind(key, value)
		.run();
}

async function loadState(db: D1Database): Promise<RelayState> {
	const raw = await readMeta(db, STATE_KEY);

	try {
		return raw ? (JSON.parse(raw) as RelayState) : {};
	} catch {
		return {};
	}
}

let rememberedOrigin: string | undefined;

/**
 * Remember the public origin, for links in an interaction answered over the
 * gateway. A cron run has no request to learn it from. Written once per isolate.
 */
export async function rememberOrigin(env: Env, origin: string): Promise<void> {
	if (rememberedOrigin === origin) return;
	rememberedOrigin = origin;
	await writeMeta(await database(env), ORIGIN_KEY, origin);
}

/** Whether the relay held the gateway in the current window, for the health endpoint. */
export async function relayStatus(env: Env): Promise<{ connected: boolean }> {
	const state = await loadState(await database(env));

	return { connected: state.connected === true && Date.now() - (state.ranAt ?? 0) < RELAY_INTERVAL_MS + 60_000 };
}

async function sleep(ms: number): Promise<void> {
	await new Promise<void>((resolve) => {
		setTimeout(resolve, Math.max(0, ms));
	});
}

/** Hold the gateway until `until`, then hand it over. Runs once per cron interval. */
export async function relayGateway(env: Env, until: number): Promise<RelayRun> {
	const token = optional(env, "DISCORD_BOT_TOKEN");

	if (!token) return { onSchedule: false };
	const db = await database(env);
	const [state, origin] = await Promise.all([loadState(db), readMeta(db, ORIGIN_KEY)]);
	const now = Date.now();
	const onSchedule = now - (state.startedAt ?? 0) < RELAY_INTERVAL_MS + 90_000;

	state.startedAt = now;

	if ((state.fatalUntil ?? 0) > now) {
		await writeMeta(db, STATE_KEY, JSON.stringify(state));

		return { onSchedule };
	}
	const rest = discordRest(token);

	if (!state.botUserId) {
		try {
			state.botUserId = (await rest.me()).id;
		} catch (error) {
			// Usually a wrong token. Asking again every run would not fix it.
			state.fatalUntil = now + FATAL_PAUSE_MS;
			await writeMeta(db, STATE_KEY, JSON.stringify(state));
			throw error;
		}
	}
	state.shards ??= await rest.gatewayShards().catch(() => 1);
	const sessions = state.sessions ?? [];
	const identifies = (state.identifies ?? []).filter((at) => at > now - DAY_MS);
	const resumable = sessions.length === state.shards && sessions.every((session) => session !== null);

	if (!resumable && identifies.length >= IDENTIFY_BUDGET) {
		log("gateway", "not identifying: " + identifies.length + " IDENTIFYs in the last day");
		await writeMeta(db, STATE_KEY, JSON.stringify(state));

		return { onSchedule };
	}

	const inbound = new DiscordInbound(env, rest, state.botUserId, fromWorker(env, origin), origin);
	const socket = new DiscordSocket(
		token,
		(message) => log("gateway", message),
		inbound.handlers,
		state.shards,
		sessions.map((session) => session ?? undefined),
	);
	const save = async () => {
		// When Discord wants another shard layout, the next run asks for it afresh.
		const reshard = socket.reshardRequired;

		state.sessions = reshard ? [] : socket.sessions().map((session) => session ?? null);
		if (reshard) delete state.shards;
		state.identifies = [...identifies, ...Array.from({ length: socket.identifies }, () => now)];
		state.ranAt = Date.now();
		state.connected = socket.open;
		await writeMeta(db, STATE_KEY, JSON.stringify(state));
	};

	socket.ensure();

	if (!resumable) await registerCommands(rest, state);
	// A quiet stretch moves no sequence, so it writes nothing until the hand-over.
	let saved = JSON.stringify(socket.sessions());
	const checkpoint = setInterval(() => {
		const current = JSON.stringify(socket.sessions());

		if (current === saved) return;
		saved = current;
		void save().catch((error: unknown) => log("gateway", "could not save the session: " + describeError(error)));
	}, CHECKPOINT_MS);

	try {
		await sleep(until - Date.now());
	} finally {
		clearInterval(checkpoint);
		const open = socket.open;

		socket.suspend();
		if (socket.fatallyClosed) state.fatalUntil = Date.now() + FATAL_PAUSE_MS;
		await save();

		if (!open) log("gateway", "the gateway was not connected at the end of this run");
	}

	// Messages already received are still on their way to a server. The next
	// run has the socket; this one only has to finish handing these over.
	await inbound.settled();

	return { onSchedule };
}

async function registerCommands(rest: ReturnType<typeof discordRest>, state: RelayState): Promise<void> {
	const desired = JSON.stringify(COMMANDS);

	if (state.commands === desired || !state.botUserId) return;

	try {
		const registered = (await rest.listCommands(state.botUserId)) ?? [];
		const current = JSON.stringify(
			registered.map((command) => ({ name: command.name, description: command.description, options: command.options })),
		);

		if (current !== desired) {
			await rest.overwriteCommands(state.botUserId, COMMANDS);
			log("gateway", "registered the /eryn command");
		}

		state.commands = desired;
	} catch (error) {
		log("gateway", "could not register commands: " + describeError(error));
	}
}