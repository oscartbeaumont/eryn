/**
 * The Eryn origin baked into the served bundle.
 *
 * Eryn replaces this bare token with a JSON string literal for the origin it
 * serves from (see src/machines/routes.ts), so it must stay unquoted here. The
 * typeof guard keeps a locally run bundle working when nothing replaces it.
 */
declare const __ERYN_ORIGIN__: string | undefined;

export const BUILD_ORIGIN: string = typeof __ERYN_ORIGIN__ === "string" ? __ERYN_ORIGIN__ : "";

/**
 * Reduces a configured or baked-in value to the one origin the credential file
 * is keyed by. Anything unusable becomes undefined so startup can explain itself.
 */
export function normaliseOrigin(value: string | undefined): string | undefined {
	if (value === undefined) return undefined;
	const trimmed = value.trim();
	if (trimmed.length === 0) return undefined;
	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		return undefined;
	}
	const protocol = url.protocol === "ws:" ? "http:" : url.protocol === "wss:" ? "https:" : url.protocol;
	if (protocol !== "http:" && protocol !== "https:") return undefined;
	return protocol + "//" + url.host;
}

/** The WebSocket address for one machine, with the identity the server checks. */
export function connectUrl(origin: string, userId: string, machineId: string): string {
	const url = new URL("/machines/connect", origin);
	url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
	url.searchParams.set("user", userId);
	url.searchParams.set("machine", machineId);
	return url.toString();
}
