/**
 * Copies of values crossing the plugin sandbox boundary.
 *
 * A plugin runs in its own isolate, so every argument and result is serialised
 * on the way through. Only JSON survives, but a hook hands the plugin a live
 * event it may mutate: the copy is what the plugin edits, and the changed
 * fields are applied back to the real event without replacing it, so anything
 * else holding that event keeps seeing the same object.
 */

import type { Schema } from "effect";

/** A value as JSON, dropping everything JSON cannot carry. */
export function jsonSafe(value: unknown): Schema.Json | undefined {
	return copy(value, new Set());
}

function copy(value: unknown, seen: Set<object>): Schema.Json | undefined {
	if (value === null) return null;

	switch (typeof value) {
		case "string":
		case "boolean":
			return value;
		case "number":
			return Number.isFinite(value) ? value : null;
		case "bigint":
			return value.toString();
		case "object":
			break;
		default:
			return undefined;
	}

	const object = value;

	if (seen.has(object)) return undefined;
	seen.add(object);

	if (Array.isArray(value)) {
		return value.map((item) => copy(item, seen) ?? null);
	}

	if (value instanceof Date) return value.toISOString();
	if (value instanceof Error) return value.message;

	const result: JsonRecord = {};

	for (const [key, item] of Object.entries(value as JsonRecord)) {
		const copied = copy(item, seen);

		if (copied !== undefined) result[key] = copied;
	}

	return result;
}

/** A JSON object that syncInto may write through. */
type JsonRecord = { [key: string]: Schema.Json };

function isRecord(value: unknown): value is JsonRecord {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clone(value: unknown): Schema.Json | undefined {
	return jsonSafe(value);
}

/**
 * Apply a hook's edited copy back onto the event the host owns.
 *
 * Arrays are emptied and refilled so the array itself is the same object;
 * nested objects are merged recursively; scalars are written only when they
 * changed; members the copy does not mention are left exactly as they were.
 */
export function syncInto(target: unknown, source: unknown): void {
	if (!isRecord(target) || !isRecord(source)) return;

	for (const [key, value] of Object.entries(source)) {
		const current = target[key];

		if (Array.isArray(current) && Array.isArray(value)) {
			current.splice(0, current.length, ...value.map((item) => clone(item) ?? null));

			continue;
		}

		if (isRecord(current) && isRecord(value)) {
			syncInto(current, value);

			continue;
		}

		if (current !== value) {
			const copied = clone(value);

			if (copied !== undefined) target[key] = copied;
		}
	}
}
