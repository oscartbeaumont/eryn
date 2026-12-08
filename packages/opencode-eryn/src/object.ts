/** A value read from untrusted JSON: it is parsed into a named type before use. */
export type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;

/** A keyed JSON object, before a boundary turns it into a named domain type. */
export interface JsonObject {
	readonly [key: string]: JsonValue;
}

/** A narrow enough record guard for JSON and context traversal. */
export function isRecord(value: unknown): value is JsonObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
