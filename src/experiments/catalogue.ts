/**
 * The tools a fast decision may choose.
 *
 * This is the fixed set the model picks from. It is deliberately small and
 * local: a production deployment would add entries that call the user's own
 * calendar, notes, or MCP servers. Adding one is a description, an extraction
 * schema, and a validator, not a new prompt.
 */

import type { ExtractionField } from "./models.ts";

/** A tool the fast path can run without starting the agent. */
export interface FastTool {
	readonly name: string;
	/** One line Clef uses to decide whether this tool fits. */
	readonly description: string;
	readonly fields: Readonly<Record<string, ExtractionField>>;
	readonly required: readonly string[];
	/** A reason this message is outside what the tool can represent. */
	readonly reject?: (text: string) => string | undefined;
}

const RECURRING =
	/\b(every|weekly|daily|weekdays?|monthly|annually|recurring|repeat(?:s|ing)?|each (?:day|week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i;

const ALL_DAY = /\ball[ -]?day\b/i;

function rejectCalendar(text: string): string | undefined {
	if (RECURRING.test(text)) return "recurring events are not supported";
	if (ALL_DAY.test(text)) return "all-day events are not supported";
	if (/\bremind(?:er|ers)?\b/i.test(text)) return "reminders are tasks, not calendar events";

	return undefined;
}

function rejectRemember(text: string): string | undefined {
	if (/\bremind(?:er|ers)?\b/i.test(text) || /\bremember to\b/i.test(text)) return "reminders are tasks, not notes";

	return undefined;
}

export const FAST_TOOLS: readonly FastTool[] = [
	{
		name: "calendar_add",
		description:
			"Add exactly one event to Eryn's calendar. Needs a title and a start date and time; length, attendees, and location are optional. Recurring and all-day events are not supported.",
		required: ["title", "start"],
		reject: rejectCalendar,
		fields: {
			title: {
				type: "text",
				instructions:
					"A short noun phrase for the event. Drop leading verbs like add, book, schedule, or put. Keep the user's wording otherwise.",
			},
			start: {
				type: "datetime",
				instructions:
					"Local start date and time as YYYY-MM-DDTHH:mm:ss. Resolve today, tomorrow, and weekday names against the dates in the input. Never add a timezone offset.",
			},
			duration_minutes: {
				type: "number",
				instructions: "Length in minutes. Use 60 only when the message does not state or imply a different length.",
			},
			attendees: {
				type: "list",
				items: "text",
				instructions: "Names of other people invited to the event.",
			},
			location: {
				type: "text",
				instructions: "The place named for the event, if any.",
			},
		},
	},
	{
		name: "calendar_list",
		description:
			"List events in Eryn's calendar between two dates, inclusive. Use for a question about what is on the calendar in a period.",
		required: ["range_start"],
		fields: {
			range_start: {
				type: "date",
				instructions: "First day to include as YYYY-MM-DD. Resolve today, tomorrow, and weekday names against the dates in the input.",
			},
			range_end: {
				type: "date",
				instructions: "Last day to include as YYYY-MM-DD. Leave null when the question is about one day.",
			},
		},
	},
	{
		name: "remember",
		description:
			"Save a durable fact or preference in Eryn's memory. Use only when the user asks Eryn to remember something as information, not as a reminder or a task.",
		required: ["note"],
		reject: rejectRemember,
		fields: {
			note: {
				type: "text",
				instructions: "The fact or preference to remember, written as one concise sentence in the user's voice.",
			},
		},
	},
];

export function fastTool(name: string): FastTool | undefined {
	return FAST_TOOLS.find((tool) => tool.name === name);
}