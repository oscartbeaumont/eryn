/**
 * Eryn's calendar, stored in the server workspace.
 *
 * This is the prototype's fast-path backing store, not a calendar integration.
 * It exists so the decision and extraction models can be measured end to end
 * without depending on an outside account. A production tool would write to
 * the user's own calendar instead and keep this shape for its arguments.
 */

import { Schema } from "effect";

import { newId } from "../core/ids.ts";
import { base64ToBytes, bytesToBase64, bytesToText, textToBytes } from "../plugins/workspace/bytes.ts";
import type { Mutable } from "../mutable.ts";
import type { FileStore } from "../plugins/workspace/store.ts";
import { addMinutes, formatLocalDate, formatLocalDateTime } from "../decide/time.ts";

export const CALENDAR_PATH = "/workspace/.eryn/calendar.json";

export const MEMORY_PATH = "/workspace/.eryn/memory.md";

const CalendarEventSchema = Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	/** Local wall-clock time, YYYY-MM-DDTHH:mm:ss. */
	start: Schema.String,
	durationMinutes: Schema.Finite,
	attendees: Schema.Array(Schema.String),
	location: Schema.optional(Schema.String),
	createdAt: Schema.Finite,
});

const CalendarFileSchema = Schema.Struct({
	events: Schema.Array(CalendarEventSchema),
});

export type CalendarEvent = typeof CalendarEventSchema.Type;

async function read(store: FileStore): Promise<CalendarEvent[]> {
	const file = await store.get(CALENDAR_PATH);

	if (!file) return [];
	const decoded = Schema.decodeUnknownOption(CalendarFileSchema)(JSON.parse(bytesToText(base64ToBytes(file.b))));

	if (decoded._tag === "None") throw new Error("The calendar file is not valid.");

	return [...decoded.value.events];
}

async function write(store: FileStore, events: readonly CalendarEvent[]): Promise<void> {
	const sorted = [...events].sort((left, right) => left.start.localeCompare(right.start));
	const body = JSON.stringify({ events: sorted }, null, "\t");

	await store.put(CALENDAR_PATH, { b: bytesToBase64(textToBytes(body)), m: Date.now() });
}


export interface NewCalendarEvent {
	readonly title: string;
	readonly start: string;
	readonly durationMinutes: number;
	readonly attendees?: readonly string[];
	readonly location?: string;
}

/** Add one event and return it. */
export async function addCalendarEvent(store: FileStore, input: NewCalendarEvent): Promise<CalendarEvent> {
	const events = await read(store);
	const event: Mutable<CalendarEvent> = {
		id: newId("evt"),
		title: input.title,
		start: input.start,
		durationMinutes: input.durationMinutes,
		attendees: [...(input.attendees ?? [])],
		createdAt: Date.now(),
	};

	if (input.location) event.location = input.location;
	events.push(event);
	await write(store, events);

	return event;
}

/** Events whose local start date falls inside a range, oldest first. */
export async function listCalendarEvents(
	store: FileStore,
	rangeStart: string,
	rangeEnd: string,
): Promise<CalendarEvent[]> {
	const events = await read(store);

	return events.filter((event) => {
		const date = event.start.slice(0, 10);

		return date >= rangeStart && date <= rangeEnd;
	});
}

/** "Sun 13 Dec, 12:30-13:30", or a range that names both days. */
export function eventTime(event: CalendarEvent): string {
	const end = addMinutes(event.start, event.durationMinutes);
	const sameDay = end.slice(0, 10) === event.start.slice(0, 10);
	const endText = sameDay
		? new Intl.DateTimeFormat("en-GB", {
				hour: "2-digit",
				minute: "2-digit",
				hourCycle: "h23",
				timeZone: "UTC",
			}).format(new Date(end + "Z"))
		: formatLocalDateTime(end);

	return formatLocalDateTime(event.start) + "-" + endText;
}

/** One line for a list or a confirmation. */
export function describeEvent(event: CalendarEvent): string {
	const details = [
		event.attendees.length > 0 ? "with " + event.attendees.join(", ") : "",
		event.location ? "at " + event.location : "",
	].filter((part) => part !== "");

	return eventTime(event) + ": " + event.title + (details.length > 0 ? " (" + details.join(", ") + ")" : "");
}

/** A range as a person reads it. */
export function describeRange(start: string, end: string): string {
	return start === end ? formatLocalDate(start) : formatLocalDate(start) + " to " + formatLocalDate(end);
}

/** Append one dated line to the server's memory file. */
export async function appendMemory(store: FileStore, note: string, date: string): Promise<void> {
	const file = await store.get(MEMORY_PATH);
	const existing = file ? bytesToText(base64ToBytes(file.b)) : "";
	const next = existing + (existing === "" || existing.endsWith("\n") ? "" : "\n") + "- [" + date + "] " + note + "\n";

	await store.put(MEMORY_PATH, { b: bytesToBase64(textToBytes(next)), m: Date.now() });
}