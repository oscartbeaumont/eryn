/** The tools section: MCP servers and plugins that extend what the agent can do. */

import { alert } from "../components.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { load as loadMcp, mcp, mcpServersCard, prepare as prepareMcp } from "./mcp.ts";
import { load as loadPlugins, pluginsCard } from "./plugins.ts";
import { masthead } from "./shared.ts";
import type { SectionData, SectionScope, ServerPageData } from "./shared.ts";

/** The Tools page, or one of the MCP sub-pages that live under the Tools tab. */
export function tools(data: ServerPageData): Markup {
	if (data.mcpView === "connect" || data.mcpView === "custom" || data.mcpView === "detail") return mcp(data);

	return h`<div class="page-enter stack">${masthead({
		title: "Tools",
		description: "MCP servers and plugins that give the agent abilities beyond chat.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${mcpServersCard(data)}${pluginsCard(data)}</div>`;
}

export async function load(scope: SectionScope): Promise<SectionData> {
	const [mcpData, pluginData] = await Promise.all([loadMcp(scope), loadPlugins(scope)]);

	return { ...mcpData, ...pluginData };
}

/** The MCP sub-pages wake the host before they read what it has loaded. */
export const prepare = prepareMcp;
