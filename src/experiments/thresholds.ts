/**
 * Defaults for the experimental decision paths.
 *
 * These are separate from server settings so the whole experiment can be
 * deleted without touching the product's general configuration.
 */

export const DEFAULT_TIME_ZONE = "UTC";

export const DEFAULT_GATE_THRESHOLD = 0.75;

export const DEFAULT_FAST_THRESHOLD = 0.6;

/**
 * Extracted dates carry a low confidence even when they are right: Clairic's
 * confidence is a shape statistic, not an accuracy claim. Routing stays strict,
 * while extraction only has to clear this floor and then survive validation.
 */
export const EXTRACTION_FLOOR = 0.3;

/** A threshold is a probability; anything else falls back to the default. */
export function clampThreshold(value: number | undefined, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}