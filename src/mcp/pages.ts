/** A small browser page for the external MCP sign-in callback. */

import { badge } from "../web/components.ts";
import { h } from "../web/markup.ts";
import { publicShell } from "../web/pages.ts";

export function mcpPage(input: {
	title: string;
	message: string;
	link?: string;
	linkLabel?: string;
	status?: number;
}): Response {
	// The HTTP status already decides whether the sign-in worked. Repeating it
	// as a text label keeps the outcome readable without relying on colour, and
	// it arrives with the document rather than through a live region, which
	// would announce twice on a page that is loading for the first time.
	const failed = (input.status ?? 200) >= 400;
	const state = failed ? badge("Sign-in failed", "danger", "destructive") : badge("Sign-in complete", "success", "success");
	const content = h`<section class="auth-card"><img class="auth-mark" src="/brand/icon-64.png" alt="" width="50" height="50"><div>${state}</div><h1>${input.title}</h1><p class="lede">${input.message}</p>${input.link ? h`<a class="btn btn-primary btn-block" href="${input.link}" rel="noopener noreferrer">${input.linkLabel ?? "Continue"}</a>` : ""}</section>`;

	return publicShell({
		title: input.title,
		description: input.message,
		content,
		narrow: true,
		status: input.status,
	});
}
