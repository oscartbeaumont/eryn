/** The plugins section: the config's `plugins` entries, how they resolved, and whether they loaded. */

import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { masthead } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

export function plugins(_data: ServerPageData): Markup {
	return h`<div class="page-enter stack">${masthead({ eyebrow: "Server", title: "Plugins", description: "" })}</div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	return { plugins: await target.plugins() };
}

export const actions: ActionMap = {};
