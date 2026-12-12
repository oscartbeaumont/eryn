import assert from "node:assert/strict";
import { test } from "node:test";

import {
	addDays,
	addMinutes,
	describeLocalTime,
	formatLocalDateTime,
	isTimeZone,
	localTime,
	normalizeDate,
	normalizeLocalDateTime,
} from "./time.ts";

/** Saturday 12 December 2026, 09:00 in Sydney (UTC+11). */
const NOW = Date.parse("2026-12-11T22:00:00Z");

test("a moment is read in the configured timezone", () => {
	const local = localTime(NOW, "Australia/Sydney");

	assert.equal(local.date, "2026-12-12");
	assert.equal(local.dateTime, "2026-12-12T09:00:00");
	assert.equal(local.today, "Saturday 12 December 2026");
	assert.equal(local.tomorrow, "Sunday 13 December 2026");
	assert.equal(local.tomorrowDate, "2026-12-13");
});

test("the state names today and tomorrow explicitly", () => {
	const state = describeLocalTime(NOW, "Australia/Sydney");

	assert.match(state, /Current local time: 2026-12-12T09:00:00 \(Australia\/Sydney\)/);
	assert.match(state, /Today is Saturday 12 December 2026/);
	assert.match(state, /Tomorrow is Sunday 13 December 2026/);
});

test("adding days crosses months and years", () => {
	assert.equal(addDays("2026-12-31", 1), "2027-01-01");
	assert.equal(addDays("2026-12-12", 1), "2026-12-13");
	assert.equal(addDays("2026-02-28", 1), "2026-03-01");
});

test("extracted local datetimes are normalised and validated", () => {
	assert.equal(normalizeLocalDateTime("2026-12-13T12:30:00"), "2026-12-13T12:30:00");
	assert.equal(normalizeLocalDateTime("2026-12-13 12:30"), "2026-12-13T12:30:00");
	assert.equal(normalizeLocalDateTime("2026-12-13T12:30:00Z"), "2026-12-13T12:30:00");
	assert.equal(normalizeLocalDateTime("2026-02-30T12:30:00"), undefined);
	assert.equal(normalizeLocalDateTime("tomorrow"), undefined);
	assert.equal(normalizeDate("2026-12-13"), "2026-12-13");
	assert.equal(normalizeDate("2026-13-01"), undefined);
});

test("minutes stay on the wall clock", () => {
	assert.equal(addMinutes("2026-12-13T12:30:00", 60), "2026-12-13T13:30:00");
	assert.equal(addMinutes("2026-12-13T23:30:00", 60), "2026-12-14T00:30:00");
	assert.equal(formatLocalDateTime("2026-12-13T12:30:00"), "Sun 13 Dec, 12:30");
});

test("timezone names are checked", () => {
	assert.equal(isTimeZone("Australia/Sydney"), true);
	assert.equal(isTimeZone("Not/AZone"), false);
});