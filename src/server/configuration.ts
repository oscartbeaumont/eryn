/**
 * The server's OpenCode config, stored as the same JSONC file the host reads.
 *
 * The console edits that one document instead of a form per field: OpenCode's
 * config is large and changes between releases, and the schema it ships is the
 * source of truth. A save parses the text, validates it with Effect Schema, and
 * writes it back so the next host build sees exactly what the owner reviewed.
 */

import { Config } from "@opencode/schema/config";
import { Schema } from "effect";
import { applyEdits, modify, parse, printParseErrorCode } from "jsonc-parser";
import type { ParseError } from "jsonc-parser";

import { SERVER_CONFIG_PATH } from "../core/paths.ts";
import { RulesSchema } from "../core/policy.ts";
import type { Rule } from "../core/policy.ts";
import { botError } from "../errors.ts";
import { parsePluginSpec } from "../plugins/remote/install.ts";
import type { PluginEntry } from "../plugins/remote/install.ts";
import { base64ToBytes, bytesToBase64, bytesToText, textToBytes } from "../plugins/workspace/bytes.ts";
import { fileStore } from "../plugins/workspace/store.ts";
import type { WorkspaceStorage } from "../plugins/workspace/store.ts";
import { DEFAULT_SERVER_CONFIG } from "./seed.ts";

export interface ServerConfiguration {
	readonly raw: string;
	readonly plugins: PluginEntry[];
}

type JsonObject = Schema.JsonObject;

function isObject(value: Schema.Json | undefined): value is JsonObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isArray(value: Schema.Json | undefined): value is Schema.Json[] {
	return Array.isArray(value);
}

function parseText(raw: string): Schema.Json {
	const errors: ParseError[] = [];
	const value = parse(raw, errors, { allowTrailingComma: true }) as Schema.Json;
	const first = errors[0];

	if (first) {
		throw botError(
			"The config is not valid JSONC: " +
				printParseErrorCode(first.error) +
				" at offset " +
				first.offset +
				".",
		);
	}

	return value;
}

/** Parse and validate a config document, returning its object. */
export function validateConfiguration(raw: string): JsonObject {
	const value = parseText(raw);

	if (!isObject(value)) throw botError("The config must be a JSON object.");

	try {
		Schema.decodeSync(Config.Info)(value);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);

		throw botError("The config is not valid OpenCode configuration. " + message);
	}

	return value;
}

/**
 * The server-wide permission baseline: the config's `permissions` rules, which
 * are layered in front of a speaker's role and a conversation's rules.
 */
export function configurationRules(value: JsonObject): Rule[] {
	const permissions = isArray(value.permissions) ? value.permissions : [];

	return [...Schema.decodeUnknownSync(RulesSchema)(permissions)];
}

/** The plugins a valid config lists, with object entries flattened to their source. */
export function configurationPlugins(value: JsonObject): PluginEntry[] {
	const list = isArray(value.plugins) ? value.plugins : [];

	return list.flatMap((entry) => {
		if (typeof entry === "string") return [{ spec: entry }];
		if (!isObject(entry) || typeof entry.package !== "string") return [];

		const options = isObject(entry.options) ? entry.options : undefined;

		return [options === undefined ? { spec: entry.package } : { spec: entry.package, options }];
	});
}

async function readText(storage: WorkspaceStorage): Promise<string> {
	const file = await fileStore(storage).get(SERVER_CONFIG_PATH);

	return file ? bytesToText(base64ToBytes(file.b)) : DEFAULT_SERVER_CONFIG;
}

async function writeText(storage: WorkspaceStorage, raw: string): Promise<void> {
	const body = raw.endsWith("\n") ? raw : raw + "\n";

	await fileStore(storage).put(SERVER_CONFIG_PATH, {
		b: bytesToBase64(textToBytes(body)),
		m: Date.now(),
	});
}

/** Read the document for display. A stored value that no longer validates is
 * still shown verbatim so the owner can repair it instead of losing the text. */
export async function readConfiguration(storage: WorkspaceStorage): Promise<ServerConfiguration> {
	const raw = await readText(storage);
	let plugins: PluginEntry[] = [];

	try {
		plugins = configurationPlugins(validateConfiguration(raw));
	} catch {
		// The editor is how a bad saved document gets fixed.
	}

	return { raw, plugins };
}

/** Validate and store a document, returning the plugins it now lists. */
export async function saveConfiguration(storage: WorkspaceStorage, raw: string): Promise<PluginEntry[]> {
	const value = validateConfiguration(raw);

	await writeText(storage, raw);

	return configurationPlugins(value);
}

/** Whether a source is an npm package name or an HTTPS URL. */
function validPluginSpec(spec: string): boolean {
	try {
		parsePluginSpec(spec);

		return true;
	} catch {
		return false;
	}
}

function pluginEntryMatches(entry: Schema.Json, key: string): boolean {
	return (
		entry === key ||
		(isObject(entry) && typeof entry.package === "string" && entry.package === key)
	);
}

/** Append a package or URL to the config's `plugins` array. */
export async function addConfigurationPlugin(
	storage: WorkspaceStorage,
	spec: string,
): Promise<PluginEntry[]> {
	const source = spec.trim();

	if (!validPluginSpec(source)) {
		throw botError("Use an npm package name or an https:// URL.");
	}

	const raw = await readText(storage);
	const value = validateConfiguration(raw);
	const current = isArray(value.plugins) ? value.plugins : [];

	if (current.some((entry) => pluginEntryMatches(entry, source))) {
		throw botError("That plugin is already listed.");
	}

	const updated = applyEdits(
		raw,
		modify(raw, ["plugins"], [...current, source], {
			formattingOptions: { insertSpaces: true, tabSize: 2 },
		}),
	);
	const next = validateConfiguration(updated);

	await writeText(storage, updated);

	return configurationPlugins(next);
}

/** Remove every entry for a package or URL from the config. */
export async function removeConfigurationPlugin(
	storage: WorkspaceStorage,
	key: string,
): Promise<PluginEntry[]> {
	const raw = await readText(storage);
	const value = validateConfiguration(raw);
	const current = isArray(value.plugins) ? value.plugins : [];
	const next = current.filter((entry) => !pluginEntryMatches(entry, key));

	if (next.length === current.length) return configurationPlugins(value);

	const updated = applyEdits(
		raw,
		modify(raw, ["plugins"], next, {
			formattingOptions: { insertSpaces: true, tabSize: 2 },
		}),
	);
	const parsed = validateConfiguration(updated);

	await writeText(storage, updated);

	return configurationPlugins(parsed);
}
