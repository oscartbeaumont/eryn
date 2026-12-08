/**
 * A short, curated list of remote MCP servers people reach for.
 *
 * This is the console's equivalent of `opencode mcp add`: the same handful of
 * well-known endpoints, with the auth shape each one actually uses. It is not a
 * registry. A server that is not here is one Custom server away, and a Console
 * account brings its own servers in automatically.
 */

import type { McpAuth } from "../core/schema.ts";

export interface McpCatalogueEntry {
	/** The stable slug, also used as the agent's tool prefix. */
	readonly id: string;
	readonly name: string;
	readonly description: string;
	readonly url: string;
	readonly auth: McpAuth;
	readonly scope?: string;
	/** Which tile tone the row uses. */
	readonly tone: string;
	readonly docs: string;
}

export const MCP_CATALOGUE: readonly McpCatalogueEntry[] = [
	{
		id: "linear",
		name: "Linear",
		description: "Issues and projects",
		url: "https://mcp.linear.app/mcp",
		auth: "oauth",
		tone: "purple",
		docs: "https://linear.app/docs/mcp",
	},
	{
		id: "notion",
		name: "Notion",
		description: "Pages and databases",
		url: "https://mcp.notion.com/mcp",
		auth: "oauth",
		tone: "neutral",
		docs: "https://developers.notion.com/docs/mcp",
	},
	{
		id: "figma",
		name: "Figma",
		description: "Design files",
		url: "https://mcp.figma.com/mcp",
		auth: "oauth",
		tone: "red",
		docs: "https://help.figma.com/hc/en-us/articles/32132100833559",
	},
	{
		id: "sentry",
		name: "Sentry",
		description: "Issues and events",
		url: "https://mcp.sentry.dev/mcp",
		auth: "oauth",
		tone: "violet",
		docs: "https://docs.sentry.io/product/sentry-mcp/",
	},
	{
		id: "context7",
		name: "Context7",
		description: "Library docs and code examples",
		url: "https://mcp.context7.com/mcp",
		auth: "none",
		tone: "green",
		docs: "https://github.com/upstash/context7",
	},
	{
		id: "github",
		name: "GitHub",
		description: "Repositories, pull requests, and issues",
		url: "https://api.githubcopilot.com/mcp/",
		auth: "token",
		tone: "neutral",
		docs: "https://docs.github.com/en/copilot/how-tos/context/model-context-protocol",
	},
	{
		id: "cloudflare",
		name: "Cloudflare API",
		description: "Full Cloudflare API and developer docs",
		url: "https://mcp.cloudflare.com/mcp",
		auth: "oauth",
		scope: "user:read account:read offline_access",
		tone: "orange",
		docs: "https://developers.cloudflare.com/agents/model-context-protocol/",
	},
	{
		id: "posthog",
		name: "PostHog",
		description: "Product analytics and feature flags",
		url: "https://mcp.posthog.com/mcp",
		auth: "oauth",
		tone: "blue",
		docs: "https://posthog.com/docs/model-context-protocol",
	},
	{
		id: "fastmail",
		name: "Fastmail",
		description: "Mail, calendars, and contacts",
		url: "https://api.fastmail.com/mcp",
		auth: "oauth",
		scope: "fastmail.com/dev/mcp offline_access",
		tone: "blue",
		docs: "https://www.fastmail.help/hc/en-us/articles/15869557281295",
	},
	{
		id: "vercel",
		name: "Vercel",
		description: "Deployments and projects",
		url: "https://mcp.vercel.com",
		auth: "oauth",
		tone: "neutral",
		docs: "https://vercel.com/docs/mcp",
	},
	{
		id: "atlassian",
		name: "Atlassian Rovo",
		description: "Jira issues and Confluence pages",
		url: "https://mcp.atlassian.com/v2/mcp",
		auth: "oauth",
		tone: "blue",
		docs: "https://support.atlassian.com/atlassian-rovo-mcp-server/",
	},
	{
		id: "supabase",
		name: "Supabase",
		description: "Database projects and SQL",
		url: "https://mcp.supabase.com/mcp",
		auth: "oauth",
		tone: "green",
		docs: "https://supabase.com/docs/guides/getting-started/mcp",
	},
	{
		id: "neon",
		name: "Neon",
		description: "Postgres projects and branches",
		url: "https://mcp.neon.tech/mcp",
		auth: "oauth",
		tone: "green",
		docs: "https://neon.com/docs/ai/neon-mcp-server",
	},
	{
		id: "stripe",
		name: "Stripe",
		description: "Payments and billing",
		url: "https://mcp.stripe.com",
		auth: "oauth",
		tone: "purple",
		docs: "https://docs.stripe.com/mcp",
	},
	{
		id: "exa",
		name: "Exa",
		description: "Web search and research",
		url: "https://mcp.exa.ai/mcp",
		auth: "none",
		tone: "teal",
		docs: "https://docs.exa.ai/reference/exa-mcp",
	},
	{
		id: "aws-knowledge",
		name: "AWS Knowledge",
		description: "AWS documentation and guidance",
		url: "https://knowledge-mcp.global.api.aws",
		auth: "none",
		tone: "orange",
		docs: "https://awslabs.github.io/mcp/servers/aws-knowledge-mcp-server/",
	},
];

/** The catalogue entry with this id, when the id is one we ship. */
export function catalogueEntry(id: string | undefined): McpCatalogueEntry | undefined {
	if (!id) return undefined;

	return MCP_CATALOGUE.find((entry) => entry.id === id);
}

/** The catalogue entry that describes a link, by id or by URL. */
export function catalogueEntryForLink(id: string | undefined, url: string): McpCatalogueEntry | undefined {
	const byId = catalogueEntry(id);

	if (byId) return byId;

	return MCP_CATALOGUE.find((entry) => entry.url.replace(/\/$/, "") === url.replace(/\/$/, ""));
}
