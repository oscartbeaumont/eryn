/**
 * The Discord gateway, held by the Worker's cron instead of a Durable Object.
 *
 * Discord only delivers guild messages over a WebSocket, and a Durable Object
 * holding an outbound WebSocket can never hibernate, so the old `Gateway`
 * object was billed for every second of the month. A Worker is billed for CPU
 * time, not wall time, and a cron invocation may run for 15 minutes.
 *
 * So every five minutes the cron starts a run that takes the gateway over from
 * the previous one. The new run asks for it in D1; the old run, which checks
 * every couple of seconds, closes in a way Discord keeps resumable and saves
 * the session; the new run resumes it, and Discord replays whatever was sent in
 * the second or two in between. A replay can repeat a message; Hub already
 * drops repeats.
 *
 * The old run holds on until it is asked, not until a fixed time, because cron
 * runs start late (about 35 seconds in production) and a missed run would
 * otherwise leave a gap. If no run comes, it holds for up to {@link RELAY_MAX_MS}.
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
 * The longest a run holds the gateway, from its scheduled time, when no later
 * run asks for it. A cron invocation may run for 15 minutes.
 */
export const RELAY_MAX_MS = 14 * 60_000;

/** How often the holding run checks whether a newer run wants the gateway. */
const POLL_MS = 2_000;

/** How long a new run waits for the old one to let go before resuming anyway. */
const TAKEOVER_WAIT_MS = 10_000;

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

/** The newest run, which the holding run hands the gateway to. */
const HANDOVER_KEY = "discord:handover";

interface Handover {
	readonly run: string;
	readonly startedAt: number;
}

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
	connected?: boolean;
	/** The run holding the gateway, and whether it has let go of it. */
	holder?: string;
	released?: boolean;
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

async function readJson<T extends object>(db: D1Database, key: string): Promise<Partial<T>> {
	const raw = await readMeta(db, key);

	try {
		return raw ? (JSON.parse(raw) as Partial<T>) : {};
	} catch {
		return {};
	}
}

async function loadState(db: D1Database): Promise<RelayState> {
	return await readJson<RelayState>(db, STATE_KEY);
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
	const db = await database(env);
	const [state, handover] = await Promise.all([loadState(db), readJson<Handover>(db, HANDOVER_KEY)]);
	const recent = Date.now() - (handover.startedAt ?? 0) < RELAY_INTERVAL_MS + 2 * 60_000;

	return { connected: recent && state.connected === true && state.released !== true };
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
	const run = crypto.randomUUID();
	const now = Date.now();
	const previous = await readJson<Handover>(db, HANDOVER_KEY);
	const onSchedule = now - (previous.startedAt ?? 0) < RELAY_INTERVAL_MS + 90_000;

	// Ask the run holding the gateway to let go, then wait until it has saved
	// where it stopped. A run that died never answers; resume from its last
	// checkpoint after a short wait.
	await writeMeta(db, HANDOVER_KEY, JSON.stringify({ run, startedAt: now } satisfies Handover));
	let state = await loadState(db);

	while (state.holder && state.released !== true && Date.now() - now < TAKEOVER_WAIT_MS) {
		await sleep(500);
		state = await loadState(db);
	}

	if (state.holder && state.released !== true) log("gateway", "the previous run did not hand over; resuming from its last checkpoint");
	const origin = await readMeta(db, ORIGIN_KEY);

	if ((state.fatalUntil ?? 0) > now) return { onSchedule };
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
		state.holder = run;
		await writeMeta(db, STATE_KEY, JSON.stringify(state));
	};

	state.holder = run;
	state.released = false;
	await writeMeta(db, STATE_KEY, JSON.stringify(state));
	socket.ensure();
	log("gateway", "took over the gateway " + Math.round((Date.now() - now) / 100) / 10 + "s after starting");

	if (!resumable) await registerCommands(rest, state);
	// A quiet stretch moves no sequence, so it writes nothing until the hand-over.
	let saved = JSON.stringify(socket.sessions());
	let saving: Promise<void> | undefined;
	const checkpoint = setInterval(() => {
		const current = JSON.stringify(socket.sessions());

		if (current === saved) return;
		saved = current;
		saving = save().catch((error: unknown) => log("gateway", "could not save the session: " + describeError(error)));
	}, CHECKPOINT_MS);

	try {
		// Hold until a newer run asks, or the invocation is about to run out.
		while (Date.now() < until) {
			await sleep(Math.min(POLL_MS, until - Date.now()));
			const latest: Partial<Handover> = await readJson<Handover>(db, HANDOVER_KEY).catch(() => ({}));

			if (latest.run !== undefined && latest.run !== run) break;
		}
	} finally {
		clearInterval(checkpoint);
		// A checkpoint still being written must not land after the release.
		await saving;
		const open = socket.open;

		socket.suspend();
		if (socket.fatallyClosed) state.fatalUntil = Date.now() + FATAL_PAUSE_MS;
		state.released = true;
		await save();
		log("gateway", "released the gateway after " + Math.round((Date.now() - now) / 1000) + "s");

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