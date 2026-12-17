/**
 * Pieces shared by the console's sections: the page data, the small helpers
 * that build a row or a badge, and the shapes actions and loaders use.
 */

import type { Track } from "../../analytics.ts";
import type { AccessPolicy } from "../../core/policy.ts";
import type { PluginStatus } from "../../plugins/remote/index.ts";
import type { PublicLink } from "../../core/schema.ts";
import type { ProbeResult } from "../../mcp/probe.ts";
import type { BrowserUser } from "../../platform/clients.ts";
import type { Client } from "../../platform/rpc.ts";
import type { ExperimentSettings } from "../../experiments/config.ts";
import type { ServerConfiguration } from "../../server/configuration.ts";
import type { Automation, ConnectionView, DiscordDirectory, McpStatusEntry, ModelView, ProviderConnectionView, ProviderView, Server, ServerAccess, ServerStatus } from "../../server/do.ts";
import type { Conversation, PendingOAuth } from "../../server/models.ts";
import { alert, badge, backLink, card, emptyState, pageHeader, statTile } from "../components.ts";
import { brandIcon, icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { sectionLabel, serverHref } from "../pages.ts";
import { publicId } from "../slug.ts";
import type { ServerSection } from "../pages.ts";

/** A client for one server's Durable Object, as the console sees it. */
export type ServerClient = Client<Server>;

export interface ServerPageData {
	readonly email: string;
	readonly id: string;
	readonly name: string;
	readonly model: string;
	readonly timeZone: string;
	/** Present only when this account may see the experimental settings. */
	readonly experiments?: ExperimentSettings;
	readonly ready: boolean;
	readonly conversations: readonly Conversation[];
	readonly connections: readonly ConnectionView[];
	/** The connection whose detail page is open. */
	readonly connection?: ConnectionView;
	readonly connectionNew?: boolean;
	readonly connectionType?: string;
	readonly providers: ReadonlyArray<{ readonly integrationID: string; readonly method: string }>;
	readonly links: readonly PublicLink[];
	readonly mcp: ReadonlyArray<McpStatusEntry>;
	readonly mcpView?: "list" | "connect" | "custom" | "detail";
	readonly mcpDetail?: { readonly link: PublicLink; readonly probe: ProbeResult };
	readonly mcpCatalogue?: string;
	readonly mcpQuery?: string;
	readonly policy: AccessPolicy;
	/** Who is looking: their console user and what they may do here. Non-admins get a reduced console. */
	readonly viewer: ServerAccess & { readonly userId: string };
	/** The config's plugins with install and runtime state. */
	readonly plugins: readonly PluginStatus[];
	/** Discord channels and roles for each Discord connection, keyed by connection id. */
	readonly discordDirectories: Readonly<Record<string, DiscordDirectory>>;
	readonly models: readonly ModelView[];
	/** Every provider the host can connect, for the Inference pages. */
	readonly providerCatalogue: readonly ProviderView[];
	/** The connected credentials the agent can answer with. */
	readonly providerConnections: readonly ProviderConnectionView[];
	/** The provider search on the Inference connect page. */
	readonly providerQuery?: string;
	/** The provider whose connect page is open. */
	readonly inferenceProvider?: string;
	/** The nested Inference page open below the section. */
	readonly inferenceView?: "connect" | "detail";
	/** The connection whose detail page is open. */
	readonly inferenceConnectionId?: string;
	readonly automations: readonly Automation[];
	readonly oauth?: PendingOAuth;
	readonly configuration: ServerConfiguration;
	readonly section: ServerSection;
	readonly error?: string;
	readonly ok?: string;
}

export function base(data: ServerPageData): string {
	return "/console/servers/" + encodeURIComponent(publicId(data.id));
}

export const masthead = pageHeader;
export const panel = card;

/**
 * The shared frame for a page nested below a section: a back button to the
 * section (or a closer parent), the title, notices, and the page body.
 */
export function detailShell(
	data: ServerPageData,
	options: {
		readonly section: ServerSection;
		readonly title: string;
		readonly description?: string;
		readonly meta?: Markup;
		readonly actions?: Markup;
		/** Where the back button goes; the section home by default. */
		readonly back?: { readonly label: string; readonly href: string };
		/** Replaces the standard page header, for pages that put their controls in a custom top card. */
		readonly header?: Markup;
	},
	body: Markup,
): Markup {
	const back = options.back ?? {
		label: sectionLabel(options.section),
		href: serverHref(data.id, options.section),
	};
	const header = options.header ?? pageHeader({
		back: backLink(back.href, back.label),
		title: options.title,
		description: options.description,
		meta: options.meta,
		actions: options.actions,
	});

	return h`<div class="page-enter stack">${header}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${body}</div>`;
}

export function stat(label: string, value: string | number, hint?: string): Markup {
	return statTile({ label, value, hint });
}

export function providerName(provider: string): string {
	if (provider === "discord") return "Discord";
	if (provider === "imessage") return "iMessage";
	if (provider === "webhook") return "Webhook";

	return provider;
}

export function providerMark(provider: string): Markup {
	if (provider === "discord" || provider === "imessage" || provider === "webhook") {
		return h`<span class="mark mark-${provider}">${brandIcon(provider)}</span>`;
	}

	return h`<span class="mark mark-${provider}">${brandIcon("mcp")}</span>`;
}

export function providerBadge(provider: string): Markup {
	if (provider === "discord") return badge("Discord", "discord");
	if (provider === "imessage") return badge("iMessage", "success");
	if (provider === "webhook") return badge("Webhook", "warning");

	return badge("MCP", "default");
}

export function statusBadge(status: string): Markup {
	const value = status.toLowerCase();
	const label = status.charAt(0).toUpperCase() + status.slice(1);

	if (value === "connected" || value === "ready" || value === "active" || value === "running") {
		return badge(label, "success", true);
	}
	if (value === "paused" || value === "pending" || value === "starting") return badge(label, "warning", true);
	if (value === "error" || value === "failed" || value === "unavailable") return badge(label, "destructive", true);

	return badge(label, "outline", true);
}

export function conversationRows(
	data: ServerPageData,
	trailing: (conversation: Conversation) => Markup = () => h``,
): Markup {
	if (data.conversations.length === 0) {
		return h`<div class="panel-body">${emptyState({
			icon: "message",
			title: "No conversations yet",
			description: "Connect a Discord server or an iMessage number to give the agent somewhere to talk.",
			action: h`<a class="btn btn-outline btn-sm" href="${serverHref(data.id, "connections")}">Add a connection</a>`,
		})}</div>`;
	}

	return h`<div class="rows">${data.conversations.map((conversation) =>
		h`<div class="row">${providerMark(conversation.provider)}<div class="row-main"><div class="row-title"><span class="truncate">${conversation.name ?? conversation.channelId}</span>${providerBadge(conversation.provider)}</div><div class="row-sub"><span class="mono">${conversation.channelId}</span>${conversation.sessionID ? " · session ready" : ""}</div></div><div class="row-actions">${trailing(conversation)}</div></div>`,
	)}</div>`;
}

export function automationsRows(data: ServerPageData, limit = Number.POSITIVE_INFINITY): Markup {
	const items = data.automations.slice(0, limit);

	if (items.length === 0) {
		return h`<div class="panel-body">${emptyState({
			icon: "clock",
			title: "No automations",
			description: "Ask Eryn to do something later or on a recurring basis in a conversation, and it appears here.",
		})}</div>`;
	}

	return h`<div class="rows">${items.map((automation) =>
		h`<div class="row"><span class="mark">${icon("clock")}</span><div class="row-main"><div class="row-title"><span class="truncate">${automation.name}</span>${statusBadge(automation.status)}</div><div class="row-sub">${automation.channelName ?? automation.channelId} · ${automation.runCount} run${automation.runCount === 1 ? "" : "s"}</div></div></div>`,
	)}</div>`;
}

export function humanize(value: string): string {
	const words = value.split(/[-_.]+/).filter(Boolean).map((word) => word.charAt(0).toUpperCase() + word.slice(1));

	return words.join(" ") || value;
}

/** The query parameters the server pages understand. */
export interface ServerQuery {
	ok?: string;
	error?: string;
	oauth?: string;
}

/** The section options a server page is opened with. */
export interface ServerSectionOptions {
	readonly connectionId?: string;
	readonly connectionNew?: boolean;
	readonly connectionType?: string;
	/** The Inference page open below the section. */
	readonly inferenceView?: "connect" | "detail";
	readonly inferenceConnectionId?: string;
	/** An MCP link whose detail page is open. */
	readonly mcpId?: string;
	readonly mcpView?: "connect" | "custom";
	readonly mcpCatalogue?: string;
}

/** The request a section prepares for before its data is read. */
export interface SectionRequest {
	readonly target: ServerClient;
	readonly url: URL;
	readonly options: ServerSectionOptions;
}

/** What a section may read, and the request it renders. */
export interface SectionScope extends SectionRequest {
	/** The console user viewing the page, so personal records can be shown as theirs. */
	readonly viewer: { readonly userId: string };
	/** The shared status, loaded once and awaited by the sections that need it. */
	readonly status: Promise<ServerStatus>;
}

/** The lists a section adds to the shared server status. */
export interface SectionData {
	readonly conversations?: readonly Conversation[];
	readonly links?: readonly PublicLink[];
	readonly configuration?: ServerConfiguration;
	readonly automations?: readonly Automation[];
	readonly models?: readonly ModelView[];
	readonly providerCatalogue?: readonly ProviderView[];
	readonly providerConnections?: readonly ProviderConnectionView[];
	readonly inferenceProvider?: string;
	readonly inferenceConnectionId?: string;
	readonly discordDirectories?: Readonly<Record<string, DiscordDirectory>>;
	readonly connection?: ConnectionView;
	readonly mcpDetail?: { readonly link: PublicLink; readonly probe: ProbeResult };
	readonly plugins?: readonly PluginStatus[];
	/** The page names a record that is not there. */
	readonly missing?: boolean;
}

/** What a settings action did: a message to show, or somewhere else to go. */
export interface Done {
	readonly ok?: string;
	readonly query?: ServerQuery;
	/** Leave the settings page, for a sign-in on another site. */
	readonly external?: string;
	/** Land somewhere more specific than the section, such as an MCP detail page. */
	readonly redirect?: string;
}

/** The fields of one settings form, with the identity that posted it. */
export interface ActionInput {
	readonly env: Env;
	readonly id: string;
	readonly user: BrowserUser;
	/** What the poster may do here; member-only actions must check ownership with it. */
	readonly access: ServerAccess;
	readonly origin: string;
	readonly fields: Record<string, string>;
	/** Record what the action did for this account and server. Never blocks. */
	readonly track: Track;
	/** Every value of each key, so multiselect answers survive the form post. */
	readonly multiple: Readonly<Record<string, readonly string[]>>;
}

export type ActionHandler = (input: ActionInput) => Promise<Done>;

/** A section's forms, keyed by their path under `/console/servers/<id>/`. */
export type ActionMap = Record<string, ActionHandler>;
