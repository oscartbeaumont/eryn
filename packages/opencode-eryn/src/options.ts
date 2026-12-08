import type { JsonObject } from "./object.ts";

/** The options OpenCode passes through from the plugin's config entry. */
export interface PluginConfig {
	/** Eryn origin, when the bundle was not served by Eryn itself. */
	readonly url?: string;
	/** A one-time pairing code, used once and then superseded by the stored credential. */
	readonly pair?: string;
	/** The name this machine shows in the console; defaults to the hostname. */
	readonly name?: string;
}

/** Reads the config entry defensively: a typo in one option must not break startup. */
export function readPluginConfig(options: JsonObject): PluginConfig {
	return {
		url: readString(options, "url"),
		pair: readString(options, "pair"),
		name: readString(options, "name"),
	};
}

function readString(options: JsonObject, key: string): string | undefined {
	const value = options[key];
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	return trimmed.length === 0 ? undefined : trimmed;
}
