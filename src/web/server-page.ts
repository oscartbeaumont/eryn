/**
 * The server console: one page per section, all server-rendered.
 *
 * Actions are ordinary form posts handled by `routes.ts`. Each section reads
 * the same server status, then asks only for the lists it shows.
 */

import type { Markup } from "./markup.ts";
import { appShell, sectionLabel } from "./pages.ts";
import type { ServerSection } from "./pages.ts";
import { automations } from "./sections/automations.ts";
import { channels } from "./sections/channels.ts";
import { mcp } from "./sections/mcp.ts";
import { members } from "./sections/members.ts";
import { model } from "./sections/model.ts";
import { overview } from "./sections/overview.ts";
import { plugins } from "./sections/plugins.ts";
import { roles } from "./sections/roles.ts";
import { settings } from "./sections/settings.ts";
import { base, humanize } from "./sections/shared.ts";
import type { ServerPageData } from "./sections/shared.ts";

export type { ServerPageData } from "./sections/shared.ts";

const RENDERERS: Record<ServerSection, (data: ServerPageData) => Markup> = {
	overview,
	model,
	mcp,
	plugins,
	channels,
	automations,
	members,
	roles,
	settings,
};

export function serverPage(data: ServerPageData): Response {
	const oauthCheckUrl = data.oauth
		? base(data) +
			"/inference/oauth/check?integrationID=" +
			encodeURIComponent(data.oauth.integrationID) +
			"&attemptID=" +
			encodeURIComponent(data.oauth.attemptID)
		: undefined;

	const sectionTitle =
		data.section === "mcp" && data.mcpDetail
			? (data.mcpDetail.link.title ?? humanize(data.mcpDetail.link.name))
			: sectionLabel(data.section);

	return appShell({
		title: data.section === "overview" ? data.name : data.name + " · " + sectionTitle,
		email: data.email,
		servers: data.servers,
		server: { id: data.id, name: data.name, admin: data.viewer.admin },
		section: data.section,
		content: RENDERERS[data.section](data),
		wide: data.section === "overview",
		refresh: data.oauth ? 5 : undefined,
		refreshUrl: data.oauth ? oauthCheckUrl : undefined,
	});
}
