/** A small browser page for the external MCP sign-in callback. */

import { h } from "../web/markup.ts";
import { publicShell } from "../web/pages.ts";

export function mcpPage(input: {
	title: string;
	message: string;
	link?: string;
	linkLabel?: string;
	status?: number;
}): Response {
	const content = h`<section class="auth-card"><img class="auth-mark" src="/brand/icon-64.png" alt="" width="50" height="50"><h1>${input.title}</h1><p class="lede">${input.message}</p>${input.link ? h`<a class="btn btn-primary btn-block" href="${input.link}">${input.linkLabel ?? "Continue"}</a>` : ""}</section>`;

	return publicShell({
		title: input.title,
		description: input.message,
		content,
		narrow: true,
		status: input.status,
	});
}
