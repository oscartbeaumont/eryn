import { errorMessage } from "./log.ts";
import type { JsonValue } from "./object.ts";
import { MAX_RESULT_BYTES } from "./protocol.ts";

/** Domains that are state, not a callable surface, and are never exposed over the wire. */
const FORBIDDEN = new Set(["hook", "transform", "credential"]);
const MAX_DEPTH = 2;

/** One callable in the plugin context tree: the console may call it with one JSON input. */
export type ContextCallable = (input?: unknown) => JsonValue | undefined;

/** One namespace in the plugin context tree, keyed by member name. */
export interface ContextNode {
	readonly [member: string]: ContextValue;
}

/** Anything the plugin context tree exposes at one level. */
export type ContextValue = ContextNode | ContextCallable;

/**
 * Lists the dotted method paths api accepts by walking the plugin context one or
 * two levels deep. Hooks and transforms are registration points, not calls the
 * console can make, and the credential API can move secrets, so they stay hidden.
 */
export function describeMethods(context: unknown): string[] {
	const root = asContextNode(context);
	if (root === undefined) return [];
	const paths: string[] = [];
	for (const [key, value] of Object.entries(root)) {
		if (FORBIDDEN.has(key)) continue;
		if (typeof value === "function") {
			paths.push(key);
			continue;
		}
		for (const [member, candidate] of Object.entries(value)) {
			if (FORBIDDEN.has(member)) continue;
			if (typeof candidate === "function") paths.push(key + "." + member);
		}
	}
	return paths.sort();
}

/** A method api may call, already bound to the object that owns it. */
export interface ResolvedMethod {
	readonly path: string;
	readonly call: (input?: unknown) => Promise<JsonValue | undefined>;
}

/** Resolves a dotted method path against the context, refusing anything not listed above. */
export function resolveMethod(context: unknown, path: string): ResolvedMethod | undefined {
	const segments = path.split(".");
	if (segments.length === 0 || segments.length > MAX_DEPTH) return undefined;
	if (segments.some((segment) => segment.length === 0 || FORBIDDEN.has(segment))) return undefined;
	const root = asContextNode(context);
	if (root === undefined) return undefined;
	const first = root[segments[0] ?? ""];
	if (segments.length === 1) {
		const callable = asCallable(first);
		return callable === undefined ? undefined : { path, call: (input) => invoke(callable, root, input) };
	}
	const namespace = asContextNode(first);
	if (namespace === undefined) return undefined;
	const second = namespace[segments[1] ?? ""];
	const callable = asCallable(second);
	return callable === undefined ? undefined : { path, call: (input) => invoke(callable, namespace, input) };
}

/** A JSON-safe copy of a result, truncated so one huge answer cannot swamp the socket. */
export function jsonSafe(value: unknown, maxBytes: number = MAX_RESULT_BYTES): JsonValue | undefined {
	if (value === undefined) return undefined;
	let text: string;
	try {
		const encoded = JSON.stringify(value);
		if (encoded === undefined) return undefined;
		text = encoded;
	} catch (error) {
		return { error: "the result is not JSON-serialisable: " + errorMessage(error) };
	}
	const bytes = byteLength(text);
	if (bytes <= maxBytes) return JSON.parse(text) as JsonValue;
	const budget = Math.max(256, maxBytes - 128);
	return { truncated: true, bytes, preview: truncateText(text, budget) };
}

/** Cuts text to at most maxBytes of UTF-8 without splitting a surrogate pair blindly. */
export function truncateText(text: string, maxBytes: number): string {
	if (maxBytes <= 0) return "";
	if (byteLength(text) <= maxBytes) return text;
	let end = Math.min(text.length, maxBytes);
	while (end > 0 && byteLength(text.slice(0, end)) > maxBytes) {
		end = Math.floor(end * 0.8);
	}
	return text.slice(0, end);
}

/** UTF-8 size of a string, the unit every frame limit in the protocol uses. */
export function byteLength(text: string): number {
	return new TextEncoder().encode(text).length;
}

function isContextNode(value: unknown): value is ContextNode {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asContextNode(value: unknown): ContextNode | undefined {
	return isContextNode(value) ? value : undefined;
}

function asCallable(value: unknown): ContextCallable | undefined {
	return typeof value === "function" ? (value as ContextCallable) : undefined;
}

function invoke(callable: ContextCallable, receiver: ContextNode, input: unknown): Promise<JsonValue | undefined> {
	const result = input === undefined ? callable.call(receiver) : callable.call(receiver, input);
	return Promise.resolve(result);
}
