/** The access section: server-wide roles and the default role. Surface mappings live on each connection. */

import { alert } from "../components.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { defaultRoleCard, referenceCard, rolesCard } from "./roles.ts";
import { masthead } from "./shared.ts";
import type { SectionData, SectionScope, ServerPageData } from "./shared.ts";

/** Roles and the default role, plus the rule reference. Connection-specific settings live on Connections. */
export function access(data: ServerPageData): Markup {
	const header = masthead({
		title: "Access",
		description: "Roles apply on every connection. Who matches a role on one Discord server or number, and per-conversation rules, live on that connection.",
	});
	const notices = h`${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}`;
	const rulesAlert = alert(
		"info",
		"A role is a list of OpenCode permission rules. They are evaluated after the server config's permissions, the last match wins, and no match is a deny.",
	);

	return h`<div class="page-enter stack">${header}${notices}${rulesAlert}${rolesCard(data)}${defaultRoleCard(data)}${referenceCard()}</div>`;
}

export async function load(_scope: SectionScope): Promise<SectionData> {
	return {};
}
