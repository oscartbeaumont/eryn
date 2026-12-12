import assert from "node:assert/strict";
import { test } from "node:test";

import { base64ToBytes, bytesToBase64, bytesToText, textToBytes } from "../plugins/workspace/bytes.ts";
import type { FileStore, StoredFile } from "../plugins/workspace/store.ts";
import {
	CALENDAR_PATH,
	MEMORY_PATH,
	addCalendarEvent,
	appendMemory,
	describeEvent,
	eventTime,
	listCalendarEvents,
} from "./calendar.ts";

function memoryStore(): FileStore {
	const files = new Map<string, StoredFile>();

	return {
		get: async (path) => files.get(path),
		put: async (path, file) => {
			files.set(path, file);
		},
		delete: async (path) => {
			files.delete(path);
		},
		list: async () => [],
	};
}

test("events are added, sorted, and filtered by local date", async () => {
	const store = memoryStore();
	await addCalendarEvent(store, {
		title: "Lunch with Sam",
		start: "2026-12-13T12:30:00",
		durationMinutes: 60,
		attendees: ["Sam"],
		location: "Masu",
	});
	await addCalendarEvent(store, {
		title: "Standup",
		start: "2026-12-12T09:00:00",
		durationMinutes: 15,
	});

	const tomorrow = await listCalendarEvents(store, "2026-12-13", "2026-12-13");
	const both = await listCalendarEvents(store, "2026-12-12", "2026-12-13");

	assert.equal(tomorrow.length, 1);
	assert.equal(tomorrow[0]?.title, "Lunch with Sam");
	assert.deepEqual(
		both.map((event) => event.title),
		["Standup", "Lunch with Sam"],
	);
});

test("an event line names the time, people, and place", () => {
	assert.equal(
		eventTime({
			id: "evt_1",
			title: "Lunch",
			start: "2026-12-13T12:30:00",
			durationMinutes: 60,
			attendees: [],
			createdAt: 0,
		}),
		"Sun 13 Dec, 12:30-13:30",
	);
	assert.equal(
		describeEvent({
			id: "evt_1",
			title: "Lunch with Sam",
			start: "2026-12-13T12:30:00",
			durationMinutes: 60,
			attendees: ["Sam"],
			location: "Masu",
			createdAt: 0,
		}),
		"Sun 13 Dec, 12:30-13:30: Lunch with Sam (with Sam, at Masu)",
	);
});

test("an event that crosses midnight names both days", () => {
	assert.equal(
		eventTime({
			id: "evt_1",
			title: "Flight",
			start: "2026-12-13T23:30:00",
			durationMinutes: 60,
			attendees: [],
			createdAt: 0,
		}),
		"Sun 13 Dec, 23:30-Mon 14 Dec, 00:30",
	);
});

test("memory notes append without losing the earlier file", async () => {
	const store = memoryStore();
	await appendMemory(store, "Sam prefers mornings.", "2026-12-12");
	await appendMemory(store, "The wifi password is in 1Password.", "2026-12-12");

	const file = await store.get(MEMORY_PATH);
	assert.ok(file);
	assert.equal(
		bytesToText(base64ToBytes(file.b)),
		"- [2026-12-12] Sam prefers mornings.\n- [2026-12-12] The wifi password is in 1Password.\n",
	);
});

test("a corrupt calendar is refused rather than overwritten", async () => {
	const store = memoryStore();
	await store.put(CALENDAR_PATH, { b: bytesToBase64(textToBytes("{not json")), m: 0 });

	await assert.rejects(() => listCalendarEvents(store, "2026-12-12", "2026-12-13"));
});