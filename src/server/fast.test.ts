import assert from "node:assert/strict";
import { test } from "node:test";

import { fastTool } from "../decide/catalogue.ts";
import { fastValidation } from "./fast.ts";

const NOW = Date.parse("2026-12-12T09:00:00+11:00");

function check(values: Record<string, string | number | string[] | null>, message: string) {
	return fastValidation.validate("calendar_add", values, message, NOW, "Australia/Sydney");
}

test("a complete event is accepted", () => {
	const result = check(
		{
			title: "Lunch with Sam",
			start: "2026-12-13T12:30:00",
			duration_minutes: 60,
			attendees: ["Sam"],
			location: null,
		},
		"add lunch with Sam tomorrow at 12:30",
	);

	assert.equal(result.ok, true);
});

test("an hour without a meridiem is ambiguous", () => {
	const result = check(
		{ title: "Call", start: "2026-12-12T17:00:00", duration_minutes: 30, attendees: [], location: null },
		"schedule a call at 5",
	);

	assert.equal(result.ok, false);
	if (!result.ok) assert.equal(result.reason, "ambiguous_time");
});

test("a date with no time is ambiguous", () => {
	const result = check(
		{ title: "Birthday", start: "2026-12-20T00:00:00", duration_minutes: 60, attendees: [], location: null },
		"add a birthday party on 20 December",
	);

	assert.equal(result.ok, false);
	if (!result.ok) assert.equal(result.reason, "ambiguous_time");
});

test("an event in the past falls back", () => {
	const result = check(
		{ title: "Old", start: "2026-12-11T12:00:00", duration_minutes: 60, attendees: [], location: null },
		"add old at 12pm on 11 December",
	);

	assert.equal(result.ok, false);
	if (!result.ok) assert.equal(result.reason, "past_event");
});

test("a missing title falls back", () => {
	const result = check(
		{ title: "", start: "2026-12-13T12:30:00", duration_minutes: 60, attendees: [], location: null },
		"add lunch tomorrow at 12:30",
	);

	assert.equal(result.ok, false);
	if (!result.ok) assert.equal(result.reason, "invalid_arguments");
});

test("today and tomorrow come from the clock for a list range", () => {
	const result = fastValidation.validate(
		"calendar_list",
		{ range_start: "2026-12-13", range_end: "2026-12-13" },
		"what's on my calendar today and tomorrow?",
		NOW,
		"Australia/Sydney",
	);

	assert.equal(result.ok, true);
	if (result.ok && result.args.kind === "calendar_list") {
		assert.equal(result.args.rangeStart, "2026-12-12");
		assert.equal(result.args.rangeEnd, "2026-12-13");
	}
});

test("a longer range is left to extraction", () => {
	const result = fastValidation.validate(
		"calendar_list",
		{ range_start: "2026-12-13", range_end: "2026-12-18" },
		"what's on my calendar from tomorrow to Friday?",
		NOW,
		"Australia/Sydney",
	);

	assert.equal(result.ok, true);
	if (result.ok && result.args.kind === "calendar_list") {
		assert.equal(result.args.rangeStart, "2026-12-13");
		assert.equal(result.args.rangeEnd, "2026-12-18");
	}
});

test("recurrence and reminders are declined by the catalogue", () => {
	assert.ok(fastTool("calendar_add")?.reject?.("standup every Monday at 9"));
	assert.ok(fastTool("calendar_add")?.reject?.("the offsite all day Friday"));
	assert.ok(fastTool("remember")?.reject?.("remember to buy milk"));
	assert.equal(fastTool("remember")?.reject?.("remember that Sam prefers mornings"), undefined);
});