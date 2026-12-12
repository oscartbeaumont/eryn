/**
 * Resolved settings for the two decision paths.
 *
 * Stored settings are optional and may predate the feature, so reading is
 * where defaults and bounds are applied. A bad stored threshold can never
 * silence Eryn or route a message with no confidence.
 */

import type { ServerSettings } from "../core/schema.ts";
import { isTimeZone } from "./time.ts";

export const DEFAULT_TIME_ZONE = "UTC";

export const DEFAULT_GATE_THRESHOLD = 0.75;

export const DEFAULT_FAST_THRESHOLD = 0.6;

/**
 * Extracted dates carry a low confidence even when they are right: Clairic's
 * confidence is a shape statistic, not an accuracy claim. Routing stays strict,
 * while extraction only has to clear this floor and then survive validation.
 */
export const EXTRACTION_FLOOR = 0.3;

export interface ResolvedDecisions {
	readonly timeZone: string;
	readonly gate: { readonly enabled: boolean; readonly threshold: number };
	readonly fast: { readonly enabled: boolean; readonly threshold: number };
}

/** A threshold is a probability; anything else falls back to the default. */
export function threshold(value: number | undefined, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

export function resolveDecisions(
	settings: Pick<ServerSettings, "timezone" | "decisions">,
): ResolvedDecisions {
	const timeZone = settings.timezone && isTimeZone(settings.timezone) ? settings.timezone : DEFAULT_TIME_ZONE;
	const gate = settings.decisions?.gate;
	const fast = settings.decisions?.fast;

	return {
		timeZone,
		gate: {
			enabled: gate?.enabled === true,
			threshold: threshold(gate?.threshold, DEFAULT_GATE_THRESHOLD),
		},
		fast: {
			enabled: fast?.enabled === true,
			threshold: threshold(fast?.threshold, DEFAULT_FAST_THRESHOLD),
		},
	};
}