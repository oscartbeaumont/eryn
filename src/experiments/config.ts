/**
 * Stored settings and the account allowlist for the experiments.
 *
 * The experiments are deliberately not part of `ServerSettings`: an experiment
 * that is likely to be removed should not leave fields in the product's core
 * record. Removing the feature deletes this directory and the one admission
 * branch in the Server.
 */

import { Schema } from "effect";

import { optional } from "../config.ts";
import { botError } from "../errors.ts";
import type { RecordStore } from "../core/store.ts";
import { clampThreshold, DEFAULT_FAST_THRESHOLD, DEFAULT_GATE_THRESHOLD, DEFAULT_TIME_ZONE } from "./thresholds.ts";
import { isTimeZone } from "./time.ts";

/** A key of its own, so the experiment can be deleted without a migration. */
export const EXPERIMENTS_KEY = "experiments:settings";

export const ExperimentSettingsSchema = Schema.Struct({
	timeZone: Schema.String,
	replyGate: Schema.Struct({ enabled: Schema.Boolean, threshold: Schema.Finite }),
	fastTools: Schema.Struct({ enabled: Schema.Boolean, threshold: Schema.Finite }),
	/** The account that last saved the settings. It must stay on the allowlist. */
	enabledBy: Schema.String,
	updatedAt: Schema.Finite,
});

export type ExperimentSettings = typeof ExperimentSettingsSchema.Type;

/** The settings one message path uses, with the allowlist applied. */
export interface ExperimentState {
	readonly timeZone: string;
	readonly replyGate: { readonly enabled: boolean; readonly threshold: number };
	readonly fastTools: { readonly enabled: boolean; readonly threshold: number };
}

export interface ExperimentInput {
	readonly timeZone: string;
	readonly replyGateEnabled: boolean;
	readonly replyGateThreshold: number;
	readonly fastToolsEnabled: boolean;
	readonly fastToolsThreshold: number;
}

/** Accounts allowed to see and enable the experiments. */
export function experimentAccounts(env: Env): string[] {
	return (optional(env, "EXPERIMENT_ACCOUNTS") ?? "")
		.split(",")
		.map((entry) => entry.trim().toLowerCase())
		.filter((entry) => entry !== "");
}

export function experimentAllowed(env: Env, email: string | undefined): boolean {
	return email !== undefined && experimentAccounts(env).includes(email.trim().toLowerCase());
}

export async function readExperimentSettings(store: RecordStore): Promise<ExperimentSettings | undefined> {
	return await store.plain(EXPERIMENTS_KEY, ExperimentSettingsSchema);
}

function defaults(email: string): ExperimentSettings {
	return {
		timeZone: DEFAULT_TIME_ZONE,
		replyGate: { enabled: false, threshold: DEFAULT_GATE_THRESHOLD },
		fastTools: { enabled: false, threshold: DEFAULT_FAST_THRESHOLD },
		enabledBy: email.trim().toLowerCase(),
		updatedAt: 0,
	};
}

/** The settings the console may show, or undefined when the account is not in the flag. */
export async function experimentSettingsFor(
	env: Env,
	store: RecordStore,
	email: string | undefined,
): Promise<ExperimentSettings | undefined> {
	if (!experimentAllowed(env, email)) return undefined;

	return (await readExperimentSettings(store)) ?? defaults(email ?? "");
}

/**
 * The settings a message may use.
 *
 * The account that saved them must still be on the allowlist. Clearing the
 * environment variable therefore turns the experiments off, even if a server
 * saved enabled settings earlier.
 */
export async function experimentState(env: Env, store: RecordStore): Promise<ExperimentState> {
	const stored = await readExperimentSettings(store);

	if (!stored || !experimentAllowed(env, stored.enabledBy)) {
		return {
			timeZone: DEFAULT_TIME_ZONE,
			replyGate: { enabled: false, threshold: DEFAULT_GATE_THRESHOLD },
			fastTools: { enabled: false, threshold: DEFAULT_FAST_THRESHOLD },
		};
	}

	return {
		timeZone: isTimeZone(stored.timeZone) ? stored.timeZone : DEFAULT_TIME_ZONE,
		replyGate: stored.replyGate,
		fastTools: stored.fastTools,
	};
}

export async function saveExperimentSettings(
	env: Env,
	store: RecordStore,
	email: string,
	input: ExperimentInput,
): Promise<void> {
	if (!experimentAllowed(env, email)) throw botError("Experiments are not enabled for this account.");

	const timeZone = input.timeZone.trim() || DEFAULT_TIME_ZONE;

	if (!isTimeZone(timeZone)) throw botError("That timezone is not valid.");
	const next: ExperimentSettings = {
		timeZone,
		replyGate: {
			enabled: input.replyGateEnabled,
			threshold: clampThreshold(input.replyGateThreshold, DEFAULT_GATE_THRESHOLD),
		},
		fastTools: {
			enabled: input.fastToolsEnabled,
			threshold: clampThreshold(input.fastToolsThreshold, DEFAULT_FAST_THRESHOLD),
		},
		enabledBy: email.trim().toLowerCase(),
		updatedAt: Date.now(),
	};

	await store.putPlain(EXPERIMENTS_KEY, ExperimentSettingsSchema, next);
}