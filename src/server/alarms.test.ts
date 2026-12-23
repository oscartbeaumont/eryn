import assert from "node:assert/strict";
import { test } from "node:test";

import { AlarmSchedule } from "./alarms.ts";
import type { AlarmStorage } from "./alarms.ts";

/** Storage with one alarm, like a Durable Object's. */
function storage(): AlarmStorage & { alarm: number | null; values: Map<string, unknown> } {
	const values = new Map<string, unknown>();
	const double = {
		alarm: null as number | null,
		values,
		get: async <T>(key: string) => values.get(key) as T | undefined,
		put: async <T>(key: string, value: T) => {
			values.set(key, structuredClone(value));
		},
		setAlarm: async (at: number | Date) => {
			double.alarm = typeof at === "number" ? at : at.getTime();
		},
		deleteAlarm: async () => {
			double.alarm = null;
		},
	};

	return double;
}

test("the alarm follows the earliest slot", async () => {
	const store = storage();
	const schedule = new AlarmSchedule(store);

	await schedule.set("idle", 300);
	await schedule.set("wake", 100);
	assert.equal(store.alarm, 100);

	await schedule.set("wake", undefined);
	assert.equal(store.alarm, 300);

	await schedule.set("idle", undefined);
	assert.equal(store.alarm, null);
});

test("due takes only what is due and re-arms for the rest", async () => {
	const store = storage();
	const schedule = new AlarmSchedule(store);

	await schedule.set("idle", 100);
	await schedule.set("workspace", 100);
	await schedule.set("wake", 500);

	assert.deepEqual((await schedule.due(200)).sort(), ["idle", "workspace"]);
	assert.equal(store.alarm, 500);
	assert.equal(await schedule.get("idle"), undefined);
	assert.deepEqual(await schedule.due(200), []);
});

test("slots survive a new instance, and an overwritten alarm is restored", async () => {
	const store = storage();

	await new AlarmSchedule(store).set("wake", 900);
	// A restart into a new deploy sets the raw alarm itself.
	store.alarm = 50;

	const fresh = new AlarmSchedule(store);

	assert.deepEqual(await fresh.due(60), []);
	assert.equal(store.alarm, 900);
});