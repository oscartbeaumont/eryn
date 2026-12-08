/**
 * How a link's static token travels.
 *
 * Most MCP servers take a bearer in `Authorization`, but some want an API key
 * in a header of their own. The link stores the raw token plus the header shape
 * so the probe, the host config, and the console all describe the same request.
 */

import type { McpLink, PersonalCredential } from "../core/schema.ts";
import type { ProbeOptions } from "./probe.ts";

/** RFC 9110 field-name characters, which keeps a header name out of prototype keys. */
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/** Whether a header name is safe to put on a request. */
export function isHeaderName(value: string): boolean {
	const name = value.trim();

	return HEADER_NAME.test(name) && name.toLowerCase() !== "__proto__";
}

/** The header a token travels in; Authorization when the link does not say. */
export function linkHeaderName(link: McpLink): string {
	const name = link.header?.trim();

	return name && isHeaderName(name) ? name : "Authorization";
}

/** What precedes the token in that header. */
export function linkPrefix(link: McpLink): string {
	if (link.prefix !== undefined) return link.prefix;

	return linkHeaderName(link).toLowerCase() === "authorization" ? "Bearer " : "";
}

/** The headers the host should send for this link. */
export function linkHeaders(link: McpLink): Record<string, string> | undefined {
	if (!link.token) return undefined;

	return { [linkHeaderName(link)]: linkPrefix(link) + link.token };
}

/**
 * The headers a personal link sends for one user.
 *
 * A personal link has no token of its own: the user's OAuth access token is
 * always a bearer, while a static token follows whatever header shape the
 * link was configured with, exactly like a shared one.
 */
export function personalHeaders(
	link: McpLink,
	credential: PersonalCredential,
): Record<string, string> | undefined {
	if (credential.accessToken) return { Authorization: "Bearer " + credential.accessToken };

	if (!credential.token) return undefined;

	return { [linkHeaderName(link)]: linkPrefix(link) + credential.token };
}

/**
 * The probe presents a normal bearer through its auth provider, which lets the
 * transport decide whether a challenge is a sign-in. A token in any other
 * header is sent as a plain request header.
 */
export function probeCredentials(link: McpLink): Pick<ProbeOptions, "token" | "headers"> {
	if (!link.token) return {};

	const header = linkHeaderName(link);
	const prefix = linkPrefix(link);

	if (header.toLowerCase() === "authorization" && prefix.toLowerCase() === "bearer ") {
		return { token: link.token };
	}

	return { headers: { [header]: prefix + link.token } };
}
