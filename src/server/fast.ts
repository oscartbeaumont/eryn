/**
 * The fast-path executor.
 *
 * When Clef and Clairic confidently agree that one fixed tool can handle a
 * message, this runs it and posts a short confirmation. Anything uncertain
 * returns `skipped` and the caller publishes the message to the full agent, so
 * the prototype can never swallow a request it did not understand.
 */

import type { Schema } from "effect";

import type { AnalyticsValue } from "../analytics.ts";
import { log } from "../config.ts";
import { classifyError, describeError } from "../errors.ts";
import type { Mutable } from "../mutable.ts";
import type { InboundMessage } from "../core/schema.ts";
import type { FileStore } from "../plugins/workspace/store.ts";
import { FAST_TOOLS } from "../decide/catalogue.ts";
import { routeFast } from "../decide/route.ts";
import type { ConversationMessage } from "../decide/reply.ts";
import { EXTRACTION_FLOOR } from "../decide/settings.ts";
import type { ResolvedDecisions } from "../decide/settings.ts";
import { decisionModel, extractionModel, workersAi } from "../decide/models.ts";
import { addDays, localDate, localTime, normalizeDate, normalizeLocalDateTime } from "../decide/time.ts";
import {
	addCalendarEvent,
	appendMemory,
	describeEvent,
	describeRange,
	eventTime,
	listCalendarEvents,
} from "./calendar.ts";

export interface FastPathDeps {
	readonly env: Env;
	readonly store: FileStore;
	/** Post a message back to the conversation. */
	readonly reply: (text: string) => Promise<void>;
	readonly track: (event: string, properties?: Record<string, AnalyticsValue>) => void;
}

export interface FastAttempt {
	readonly message: InboundMessage;
	readonly history: readonly InboundMessage[];
	readonly decisions: ResolvedDecisions;
}

export type FastOutcome =
	| { readonly status: "handled"; readonly tool: string }
	| { readonly status: "skipped"; readonly reason: string };

type CalendarAdd = {
	readonly kind: "calendar_add";
	readonly title: string;
	readonly start: string;
	readonly durationMinutes: number;
	readonly attendees: readonly string[];
	readonly location?: string;
};

type CalendarList = {
	readonly kind: "calendar_list";
	readonly rangeStart: string;
	readonly rangeEnd: string;
};

type Remember = { readonly kind: "remember"; readonly note: string };

export type ToolArguments = CalendarAdd | CalendarList | Remember;

type Validation =
	| { readonly ok: true; readonly args: ToolArguments }
	| { readonly ok: false; readonly reason: string; readonly detail: string };

/** "at 5" has no meridiem and no minutes, so the hour is a guess. */
const AMBIGUOUS_HOUR = /\bat\s+(\d{1,2})\b(?!\s*(?::\d{2}|am|pm|a\.m\.|p\.m\.))/i;

/** A start of midnight is only a real time when the message names one. */
const NAMED_TIME = /\b(midnight|noon|\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)|\d{1,2}:\d{2})\b/i;

/** A date the message actually names, rather than one the model inferred. */
const DATE_EVIDENCE =
	/\b(today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next|this|january|february|march|april|may|june|july|august|september|october|november|december|\d{1,2}(?:st|nd|rd|th)?\s+(?:january|february|march|april|may|june|july|august|september|october|november|december))\b/i;

/** A period the message actually names, for a calendar listing. */
const PERIOD_EVIDENCE =
	/\b(today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|weekend|\d{1,2}(?:st|nd|rd|th)?\s+(?:january|february|march|april|may|june|july|august|september|october|november|december))\b/i;

/** A date in the past is not something the fast path may create. */
const PAST_EVIDENCE = /\b(yesterday|last night|last week|last month|last year|last (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i;

/** A clock time written in the message, which is more reliable than extraction. */
function explicitTime(message: string): string | undefined {
	const match = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/i.exec(message);

	if (!match) return undefined;
	let hour = Number(match[1]);
	const minute = Number(match[2] ?? "0");
	const meridiem = (match[3] ?? "").toLowerCase();

	if (meridiem.startsWith("p") && hour < 12) hour += 12;
	if (meridiem.startsWith("a") && hour === 12) hour = 0;
	if (hour > 23 || minute > 59) return undefined;

	return String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0") + ":00";
}

function text(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();

	return trimmed === "" ? undefined : trimmed;
}

function strings(value: unknown): string[] {
	if (!Array.isArray(value)) return [];

	return value.flatMap((entry) => {
		const item = text(entry);

		return item ? [item] : [];
	});
}

function minutes(value: unknown): number | undefined {
	const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;

	return Number.isFinite(number) ? Math.round(number) : undefined;
}

interface DateRange {
	readonly rangeStart: string;
	readonly rangeEnd: string;
}

/**
 * Today and tomorrow are exact words, so the range comes from the clock
 * instead of an extraction the model can get wrong.
 */
function calendarRange(
	message: string,
	start: string,
	end: string,
	now: number,
	timeZone: string,
): DateRange {
	const today = localDate(now, timeZone);
	const tomorrow = addDays(today, 1);

	if (/\btoday\b/i.test(message) && /\btomorrow\b/i.test(message)) return { rangeStart: today, rangeEnd: tomorrow };

	// A longer phrase such as "tomorrow to Friday" belongs to extraction. Only
	// a lone day word is safe to replace with the clock.
	if (/\b(to|until|through|between)\b/i.test(message)) return { rangeStart: start, rangeEnd: end };
	if (/\btoday\b/i.test(message)) return { rangeStart: today, rangeEnd: today };
	if (/\btomorrow\b/i.test(message)) return { rangeStart: tomorrow, rangeEnd: tomorrow };

	return { rangeStart: start, rangeEnd: end };
}

function validate(
	toolName: string,
	values: Readonly<Record<string, Schema.Json>>,
	message: string,
	now: number,
	timeZone: string,
): Validation {
	if (toolName === "calendar_add") {
		const title = text(values.title);
		let start = normalizeLocalDateTime(values.start);

		if (!title) return { ok: false, reason: "invalid_arguments", detail: "no title" };
		if (title.length > 200) return { ok: false, reason: "invalid_arguments", detail: "title too long" };
		if (!start) return { ok: false, reason: "invalid_arguments", detail: "no start" };
		if (PAST_EVIDENCE.test(message)) return { ok: false, reason: "past_event", detail: "the message names a past date" };
		if (!DATE_EVIDENCE.test(message)) return { ok: false, reason: "missing_date", detail: "no date in the message" };
		if (AMBIGUOUS_HOUR.test(message)) return { ok: false, reason: "ambiguous_time", detail: "hour without meridiem" };
		if (start.endsWith("T00:00:00") && !NAMED_TIME.test(message)) {
			return { ok: false, reason: "ambiguous_time", detail: "date without a time" };
		}

		const clock = explicitTime(message);

		if (clock) start = start.slice(0, 11) + clock;

		const local = localTime(now, timeZone);
		const startAt = Date.parse(start + "Z");
		const nowAt = Date.parse(local.dateTime + "Z");

		if (!Number.isFinite(startAt) || !Number.isFinite(nowAt)) {
			return { ok: false, reason: "invalid_arguments", detail: "start is not a moment" };
		}
		if (startAt < nowAt - 5 * 60_000) return { ok: false, reason: "past_event", detail: "start is in the past" };

		const duration = minutes(values.duration_minutes) ?? 60;

		if (duration < 5 || duration > 24 * 60) {
			return { ok: false, reason: "invalid_arguments", detail: "unreasonable duration" };
		}

		const attendees = strings(values.attendees).slice(0, 20);
		const location = text(values.location);
		const args: Mutable<CalendarAdd> = {
			kind: "calendar_add",
			title,
			start,
			durationMinutes: duration,
			attendees,
		};

		if (location) args.location = location;

		return { ok: true, args };
	}

	if (toolName === "calendar_list") {
		if (!PERIOD_EVIDENCE.test(message)) return { ok: false, reason: "missing_period", detail: "no period in the message" };
		const extractedStart = normalizeDate(values.range_start);
		const extractedEnd = normalizeDate(values.range_end) ?? extractedStart;

		if (!extractedStart || !extractedEnd) return { ok: false, reason: "invalid_arguments", detail: "range is missing" };
		const { rangeStart, rangeEnd } = calendarRange(message, extractedStart, extractedEnd, now, timeZone);

		if (rangeStart > rangeEnd) return { ok: false, reason: "invalid_arguments", detail: "range is backwards" };

		return { ok: true, args: { kind: "calendar_list", rangeStart, rangeEnd } };
	}

	if (toolName === "remember") {
		const note = text(values.note);

		if (!note) return { ok: false, reason: "invalid_arguments", detail: "no note" };
		if (note.length > 500) return { ok: false, reason: "invalid_arguments", detail: "note too long" };

		return { ok: true, args: { kind: "remember", note } };
	}

	return { ok: false, reason: "unknown_tool", detail: toolName };
}

function history(input: FastAttempt): ConversationMessage[] {
	return input.history.map((entry) => ({
		author: entry.author.name,
		text: entry.text || (entry.attachments.length > 0 ? "[attachment]" : ""),
		at: entry.createdAt,
		fromAgent: entry.outbound === true,
	}));
}

/** Run the fast path for one message. */
export async function dispatchFast(deps: FastPathDeps, attempt: FastAttempt): Promise<FastOutcome> {
	const { message, decisions } = attempt;
	const runner = workersAi(deps.env);
	const now = Date.now();
	const local = localTime(now, decisions.timeZone);
	const input = {
		conversation: message.channelName ?? message.channel,
		provider: message.provider,
		author: message.author.name,
		text: message.text,
		history: history(attempt),
		now,
		timeZone: decisions.timeZone,
	};

	const result = await routeFast(
		runner,
		decisionModel(deps.env),
		extractionModel(deps.env),
		input,
		FAST_TOOLS,
		decisions.fast.threshold,
		2_000,
	);

	if (result.tool?.reject?.(message.text)) return skipped(deps, "unsupported_request");
	if (result.route.failed || result.route.tool === "none") {
		return skipped(deps, result.route.failed ? "model_failed" : "low_confidence");
	}
	if (!result.tool || !result.args || result.args.failed || result.args.truncated) return skipped(deps, "model_failed");
	if (result.route.confidence < decisions.fast.threshold) return skipped(deps, "low_confidence");

	const tool = result.tool;

	const present = tool.required.every((name) => {
		const value = result.args?.values[name];

		return value !== null && value !== undefined && value !== "";
	});

	if (!present) return skipped(deps, "missing_argument");
	if (result.args.confidence < EXTRACTION_FLOOR) return skipped(deps, "low_confidence");

	const checked = validate(tool.name, result.args.values, message.text, input.now, decisions.timeZone);

	if (!checked.ok) {
		deps.track("fast_path_skipped", { tool: tool.name, reason: checked.reason });
		log("decide", "fast path declined " + tool.name + ": " + checked.detail);

		return { status: "skipped", reason: checked.reason };
	}

	let confirmation: string;

	try {
		confirmation = await execute(deps, checked.args, local.date, decisions.timeZone);
	} catch (error) {
		deps.track("fast_path_failed", { tool: tool.name, error_class: classifyError(error) });
		log("decide", "fast path could not run " + tool.name + ": " + describeError(error));

		return { status: "skipped", reason: "execution_failed" };
	}

	try {
		await deps.reply(confirmation);
	} catch (error) {
		// The action already happened; publishing the message would run it
		// twice. The log is the place to notice a failed confirmation.
		log("decide", "fast path could not confirm " + tool.name + ": " + describeError(error));
	}

	deps.track("fast_path_handled", { tool: tool.name, confidence: result.route.confidence });

	return { status: "handled", tool: tool.name };
}

function skipped(deps: FastPathDeps, reason: string): FastOutcome {
	deps.track("fast_path_skipped", { reason });

	return { status: "skipped", reason };
}

async function execute(
	deps: FastPathDeps,
	args: ToolArguments,
	date: string,
	timeZone: string,
): Promise<string> {
	if (args.kind === "calendar_add") {
		const event = await addCalendarEvent(deps.store, {
			title: args.title,
			start: args.start,
			durationMinutes: args.durationMinutes,
			attendees: args.attendees,
			location: args.location,
		});

		const withPeople = event.attendees.length > 0 ? " with " + event.attendees.join(", ") : "";

		return 'Added "' + event.title + '" to the calendar for ' + eventTime(event) + withPeople + " (" + timeZone + ").";
	}

	if (args.kind === "calendar_list") {
		const all = await listCalendarEvents(deps.store, args.rangeStart, args.rangeEnd);
		const events = all.slice(0, 20);
		const range = describeRange(args.rangeStart, args.rangeEnd);

		if (events.length === 0) return "Nothing on the calendar for " + range + ".";
		const lines = events.map((event) => "- " + describeEvent(event));

		if (all.length > events.length) lines.push("(+ " + (all.length - events.length) + " more)");

		return "On your calendar for " + range + ":\n" + lines.join("\n");
	}

	await appendMemory(deps.store, args.note, date);

	return "Saved that note.";
}

/** Exported for the tests that check the date and argument guards. */
export const fastValidation = { validate };