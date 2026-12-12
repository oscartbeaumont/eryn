/**
 * The server console: one page per section, all server-rendered.
 *
 * Actions are ordinary form posts handled by `routes.ts`. Each section reads
 * the same server status, then asks only for the lists it shows.
 */

import type { Markup } from "./markup.ts";
import { appShell, sectionLabel } from "./pages.ts";
import type { ServerSection } from "./pages.ts";
import { connections } from "./sections/connections.ts";
import { model } from "./sections/model.ts";
import { overview } from "./sections/overview.ts";
import { people } from "./sections/people.ts";
import { settings } from "./sections/settings.ts";
import { tools } from "./sections/tools.ts";
import { base, humanize } from "./sections/shared.ts";
import type { ServerPageData } from "./sections/shared.ts";

export type { ServerPageData } from "./sections/shared.ts";

const RENDERERS: Record<ServerSection, (data: ServerPageData) => Markup> = {
	overview,
	connections,
	permissions: people,
	inference: model,
	mcp: tools,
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
			: data.connection
				? (data.connection.discord?.guildName ?? data.connection.name)
				: sectionLabel(data.section);

	return appShell({
		title: data.section === "overview" ? data.name : data.name + " · " + sectionTitle,
		email: data.email,
		server: { id: data.id, name: data.name, admin: data.viewer.admin },
		section: data.section,
		content: RENDERERS[data.section](data),
		refresh: data.oauth ? 5 : undefined,
		refreshUrl: data.oauth ? oauthCheckUrl : undefined,
	});
}
