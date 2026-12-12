import assert from "node:assert/strict";
import { test } from "node:test";

import type { RecordStore } from "../core/store.ts";
import {
	EXPERIMENTS_KEY,
	ExperimentSettingsSchema,
	experimentAllowed,
	experimentAccounts,
	experimentSettingsFor,
	experimentState,
	saveExperimentSettings,
} from "./config.ts";
import type { ExperimentSettings } from "./config.ts";

function envWith(accounts: string | undefined): Env {
	return { EXPERIMENT_ACCOUNTS: accounts } as unknown as Env;
}

function memoryStore(initial?: ExperimentSettings): RecordStore {
	let value = initial;

	return {
		plain: async () => value,
		putPlain: async (_key: string, _schema: unknown, next: ExperimentSettings) => {
			value = next;
		},
		sealed: async () => undefined,
		putSealed: async () => undefined,
		listSealed: async () => [],
		listPlain: async () => [],
		remove: async () => undefined,
		removePrefix: async () => 0,
	};
}

function settings(enabledBy: string, enabled = true): ExperimentSettings {
	return {
		replyGate: { enabled, threshold: 0.75 },
		fastTools: { enabled, threshold: 0.6 },
		enabledBy,
		updatedAt: 1,
	};
}

test("the allowlist is comma-separated and case-insensitive", () => {
	const env = envWith(" Oscar@Example.com , sam@example.com ");

	assert.deepEqual(experimentAccounts(env), ["oscar@example.com", "sam@example.com"]);
	assert.equal(experimentAllowed(env, "OSCAR@example.com"), true);
	assert.equal(experimentAllowed(env, "nobody@example.com"), false);
	assert.equal(experimentAllowed(envWith(undefined), "oscar@example.com"), false);
});

test("no saved settings leaves both experiments off", async () => {
	const state = await experimentState(envWith("oscar@example.com"), memoryStore(), "Australia/Sydney");

	assert.equal(state.replyGate.enabled, false);
	assert.equal(state.fastTools.enabled, false);
	assert.equal(state.timeZone, "Australia/Sydney");
});

test("saved settings run only while their account is on the allowlist", async () => {
	const allowed = await experimentState(
		envWith("oscar@example.com"),
		memoryStore(settings("oscar@example.com")),
		"Australia/Sydney",
	);
	assert.equal(allowed.replyGate.enabled, true);
	assert.equal(allowed.fastTools.enabled, true);
	assert.equal(allowed.timeZone, "Australia/Sydney");

	const removed = await experimentState(
		envWith("sam@example.com"),
		memoryStore(settings("oscar@example.com")),
		"America/New_York",
	);
	assert.equal(removed.replyGate.enabled, false);
	assert.equal(removed.fastTools.enabled, false);
	assert.equal(removed.timeZone, "America/New_York");
});

test("the console sees defaults for an allowed account and nothing for others", async () => {
	const allowed = await experimentSettingsFor(envWith("oscar@example.com"), memoryStore(), "oscar@example.com");
	assert.ok(allowed);
	assert.equal(allowed.replyGate.enabled, false);
	assert.equal(allowed.fastTools.enabled, false);

	const denied = await experimentSettingsFor(envWith("oscar@example.com"), memoryStore(), "sam@example.com");
	assert.equal(denied, undefined);
});

test("saving refuses an account outside the flag", async () => {
	await assert.rejects(() =>
		saveExperimentSettings(envWith("oscar@example.com"), memoryStore(), "sam@example.com", {
			replyGateEnabled: true,
			replyGateThreshold: 0.75,
			fastToolsEnabled: true,
			fastToolsThreshold: 0.6,
		}),
	);
});

test("saving clamps thresholds and records the allowlisted account", async () => {
	const store = memoryStore();

	await saveExperimentSettings(envWith("oscar@example.com"), store, "Oscar@Example.com", {
		replyGateEnabled: true,
		replyGateThreshold: 2,
		fastToolsEnabled: false,
		fastToolsThreshold: -1,
	});
	const saved = await store.plain(EXPERIMENTS_KEY, ExperimentSettingsSchema);

	assert.ok(saved);
	assert.equal(saved.enabledBy, "oscar@example.com");
	assert.equal(saved.replyGate.threshold, 1);
	assert.equal(saved.fastTools.threshold, 0);
});