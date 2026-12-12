/** The people section: who can talk to the agent, and what they may ask it to do. */

import { alert } from "../components.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { assignmentsCard, defaultRoleCard, membersCard } from "./members.ts";
import { conversationRulesCard, referenceCard, rolesCard, yourRoleCard } from "./roles.ts";
import { masthead } from "./shared.ts";
import type { SectionData, SectionScope, ServerPageData } from "./shared.ts";

/** Members, roles, Discord role mapping, the default role, conversation rules, and the reference. */
export function people(data: ServerPageData): Markup {
	const header = masthead({
		title: "People",
		description: "Members, roles, and rules that decide who can talk to the agent and what it may do for them.",
	});
	const notices = h`${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}`;

	if (!data.viewer.admin) {
		return h`<div class="page-enter stack">${header}${notices}${yourRoleCard(data)}${membersCard(data, false)}</div>`;
	}

	const rulesAlert = alert(
		"info",
		"A role is a list of OpenCode permission rules. They are evaluated after the server config's permissions, the last match wins, and no match is a deny.",
	);

	return h`<div class="page-enter stack">${header}${notices}${rulesAlert}${membersCard(data, true)}${rolesCard(data)}${assignmentsCard(data)}${defaultRoleCard(data)}${conversationRulesCard(data)}${referenceCard()}</div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	const [conversations, discordDirectories] = await Promise.all([
		target.conversations(),
		target.discordDirectories().catch(() => ({})),
	]);

	return { conversations, discordDirectories };
}
