/**
 * Wall-clock time for the decision models.
 *
 * The models see a message, not a clock, so every request states the local
 * date and time explicitly. Doing the conversion once here keeps the two
 * models, the calendar store, and the confirmation text agreeing on what
 * "tomorrow" means.
 */

/** One moment as a person's configured timezone sees it. */
export interface LocalTime {
	/** YYYY-MM-DD in the configured timezone. */
	readonly date: string;
	/** HH:mm:ss in the configured timezone. */
	readonly time: string;
	/** YYYY-MM-DDTHH:mm:ss in the configured timezone, with no offset. */
	readonly dateTime: string;
	/** Saturday 12 December 2026. */
	readonly today: string;
	/** Sunday 13 December 2026. */
	readonly tomorrow: string;
	/** YYYY-MM-DD for tomorrow. */
	readonly tomorrowDate: string;
}

interface ZonedParts {
	readonly year: string;
	readonly month: string;
	readonly day: string;
	readonly hour: string;
	readonly minute: string;
	readonly second: string;
}

function zonedParts(now: number, timeZone: string): ZonedParts {
	const parts = new Intl.DateTimeFormat("en-CA", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hourCycle: "h23",
	}).formatToParts(new Date(now));
	const value = (type: Intl.DateTimeFormatPartTypes): string => {
		return parts.find((part) => part.type === type)?.value ?? "00";
	};

	return {
		year: value("year"),
		month: value("month"),
		day: value("day"),
		hour: value("hour"),
		minute: value("minute"),
		second: value("second"),
	};
}

function humanDate(date: string): string {
	// Noon UTC is far enough from either boundary that the weekday and date
	// always belong to the intended day. The parts are joined by hand because
	// the locale inserts a comma the decision models read more slowly.
	const parts = new Intl.DateTimeFormat("en-GB", {
		weekday: "long",
		day: "numeric",
		month: "long",
		year: "numeric",
		timeZone: "UTC",
	}).formatToParts(new Date(date + "T12:00:00Z"));
	const value = (type: Intl.DateTimeFormatPartTypes): string => parts.find((part) => part.type === type)?.value ?? "";

	return [value("weekday"), value("day"), value("month"), value("year")].join(" ");
}

/** The local date, time, today, and tomorrow for a timezone. */
export function localTime(now: number, timeZone: string): LocalTime {
	const parts = zonedParts(now, timeZone);
	const date = parts.year + "-" + parts.month + "-" + parts.day;
	const time = parts.hour + ":" + parts.minute + ":" + parts.second;
	const tomorrowDate = addDays(date, 1);

	return {
		date,
		time,
		dateTime: date + "T" + time,
		today: humanDate(date),
		tomorrow: humanDate(tomorrowDate),
		tomorrowDate,
	};
}

/** The few lines every decision state starts with. */
export function describeLocalTime(now: number, timeZone: string): string {
	const local = localTime(now, timeZone);
	const lines = [
		"Current local time: " + local.dateTime + " (" + timeZone + ").",
		"Today is " + local.today + ".",
		"Tomorrow is " + local.tomorrow + ".",
		"",
		"The next seven days:",
	];

	// A bare weekday is the extraction model's weakest date. Spelling the
	// window out removes the arithmetic it otherwise gets wrong.
	for (let offset = 0; offset <= 7; offset += 1) {
		const date = addDays(local.date, offset);

		lines.push(humanDate(date) + " = " + date);
	}

	return lines.join("\n");
}

/** Add whole days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
	const [year, month, day] = date.split("-").map(Number);

	if (year === undefined || month === undefined || day === undefined) throw new Error("A date must be YYYY-MM-DD.");
	const next = new Date(Date.UTC(year, month - 1, day + days));

	return next.toISOString().slice(0, 10);
}

/** The local date of a moment, as YYYY-MM-DD. */
export function localDate(now: number, timeZone: string): string {
	return localTime(now, timeZone).date;
}

/** Normalise an extracted local datetime to YYYY-MM-DDTHH:mm:ss. */
export function normalizeLocalDateTime(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(value.trim());

	if (!match) return undefined;
	const [, year, month, day, hour, minute, second = "00"] = match;

	if (!validDate(Number(year), Number(month), Number(day))) return undefined;
	if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) return undefined;

	return `${year}-${month}-${day}T${hour}:${minute}:${second}`;
}

/** Normalise an extracted date to YYYY-MM-DD. */
export function normalizeDate(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());

	if (!match) return undefined;
	const [, year, month, day] = match;

	if (!validDate(Number(year), Number(month), Number(day))) return undefined;

	return `${year}-${month}-${day}`;
}

function validDate(year: number, month: number, day: number): boolean {
	const date = new Date(Date.UTC(year, month - 1, day));

	return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Add minutes to a local YYYY-MM-DDTHH:mm:ss value, staying on the wall clock. */
export function addMinutes(value: string, minutes: number): string {
	const local = normalizeLocalDateTime(value);

	if (!local) throw new Error("A local datetime must be YYYY-MM-DDTHH:mm:ss.");
	const time = Date.parse(local + "Z");

	if (!Number.isFinite(time)) throw new Error("A local datetime must be a real moment.");

	return new Date(time + minutes * 60_000).toISOString().slice(0, 19);
}

/** "Sun 13 Dec, 12:30" without converting the wall-clock value. */
export function formatLocalDateTime(value: string): string {
	const time = Date.parse(value + "Z");

	if (!Number.isFinite(time)) return value;

	return new Intl.DateTimeFormat("en-GB", {
		weekday: "short",
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
		timeZone: "UTC",
	}).format(new Date(time));
}

/** "Sun 13 Dec 2026" from YYYY-MM-DD. */
export function formatLocalDate(value: string): string {
	const date = new Date(value + "T12:00:00Z");
	const parts = new Intl.DateTimeFormat("en-GB", {
		weekday: "short",
		day: "numeric",
		month: "short",
		year: "numeric",
		timeZone: "UTC",
	}).formatToParts(date);
	const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find((entry) => entry.type === type)?.value ?? "";

	return [part("weekday"), part("day"), part("month"), part("year")].join(" ");
}

/** Whether a timezone name is one Intl accepts. */
export function isTimeZone(value: string): boolean {
	try {
		new Intl.DateTimeFormat("en", { timeZone: value });

		return true;
	} catch {
		return false;
	}
}