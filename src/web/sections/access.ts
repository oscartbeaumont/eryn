/** The access section: role profiles and the per-conversation overrides. */

import { Schema } from "effect";

import { PermissionOverridesSchema } from "../../core/policy.ts";
import type { PermissionOverrides, RoleMapping } from "../../core/policy.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { alert, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option, serverHref } from "../pages.ts";
import { base, masthead, providerName } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

export function access(data: ServerPageData): Markup {
	const profiles = data.policy.profiles;
	const directoryRoles = Object.values(data.discordDirectories).flatMap((directory) => directory.roles);
	const uniqueRoles = [...new Map(directoryRoles.map((role) => [role.id, role])).values()];
	const allRoles = [
		...uniqueRoles,
		...data.policy.roles
			.filter((role) => !uniqueRoles.some((discord) => discord.id === role.roleId))
			.map((role) => ({ id: role.roleId, name: role.roleName })),
	];

	const roleRows = allRoles.length
		? allRoles.map((role) => {
				const mapping = data.policy.roles.find((entry) => entry.roleId === role.id);
				const overrides = mapping?.overrides ? JSON.stringify(mapping.overrides, null, 2) : "";
				const current = mapping?.profileId ?? "";
				const currentName = profiles.find((profile) => profile.id === current)?.name;

				return h`<div class="mapping"><div class="mapping-top"><input type="hidden" name="rolename:${role.id}" value="${role.name ?? role.id}"><div class="mapping-main"><div class="row-title">${role.name ?? role.id}</div><div class="row-sub">${currentName ? "Mapped to " + currentName : "Blocked by default"}</div></div><div class="mapping-control"><label class="sr-only" for="role-${role.id}">Profile for ${role.name ?? role.id}</label><select class="select" id="role-${role.id}" name="role:${role.id}"><option value="">Blocked</option>${profiles.map((profile) => option(profile.id, profile.name, current === profile.id))}</select></div></div><details class="disclosure"><summary>${icon("chevron-right")} Per-role overrides (JSON)</summary><div class="disclosure-body"><label class="sr-only" for="overrides-${role.id}">Overrides for ${role.name ?? role.id}</label><textarea class="textarea code" id="overrides-${role.id}" name="overrides:${role.id}" placeholder='{"invoke": true}' spellcheck="false">${overrides}</textarea><p class="hint">Applied after the profile. Leave empty to use the profile as-is.</p></div></details></div>`;
			})
		: h`<div class="panel-body">${emptyState({
				icon: "users",
				title: "No Discord roles yet",
				description: "Connect Discord and its roles will appear here, ready to map to a profile.",
				action: h`<a class="btn btn-outline btn-sm" href="${serverHref(data.id, "connections")}">Open connections</a>`,
			})}</div>`;

	const channelRows = data.conversations.length
		? data.conversations.map((conversation) => {
				const override = data.policy.channelOverrides?.[conversation.channelId];
				const value = override ? JSON.stringify(override, null, 2) : "";

				return h`<details class="disclosure"><summary>${icon("chevron-right")} ${conversation.name ?? conversation.channelId}<span class="badge">${providerName(conversation.provider)}</span></summary><div class="disclosure-body"><label class="sr-only" for="channel-${conversation.channelId}">Overrides for ${conversation.name ?? conversation.channelId}</label><textarea class="textarea code" id="channel-${conversation.channelId}" name="channel:${conversation.channelId}" placeholder="Leave empty to inherit role access" spellcheck="false">${value}</textarea><p class="hint">A sparse override applied after the role merge for this conversation.</p></div></details>`;
			})
		: h`<div class="panel-body">${emptyState({ icon: "message", title: "No conversations", description: "Channel overrides appear once a conversation is attached." })}</div>`;

	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Access",
		description: "Who may talk to this agent, and what they may ask it to do.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${alert("info", "Whoever connected each Discord guild, and each iMessage connection's owner number, always have full access. Everyone else starts blocked until you map a role to a profile.")}<form method="post" action="${base(data)}/access/save" class="stack"><section class="panel"><div class="panel-head"><div><div class="panel-title">Default access</div><div class="panel-desc">Applied to anyone whose roles are not mapped below.</div></div></div><div class="panel-body"><div class="field field-narrow"><label class="label" for="defaultProfile">Default profile</label><select class="select" id="defaultProfile" name="defaultProfile">${profiles.map((profile) => option(profile.id, profile.name, data.policy.defaultProfileId === profile.id))}</select></div></div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Discord roles</div><div class="panel-desc">One profile per role. Overrides refine it for that role only.</div></div><span class="badge">${allRoles.length}</span></div><div>${roleRows}</div></section><section class="panel"><div class="panel-head"><div><div class="panel-title">Conversation overrides</div><div class="panel-desc">Sparse JSON applied after the role merge for one conversation.</div></div><span class="badge">${data.conversations.length}</span></div><div class="panel-body">${channelRows}</div></section><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("check")} Save access</button><span class="hint">Changes apply to the next message.</span></div></form></div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	const [conversations, discordDirectories] = await Promise.all([
		target.conversations(),
		target.discordDirectories().catch(() => ({})),
	]);

	return { conversations, discordDirectories };
}

/** Parse one JSON override field, or say which field is wrong. */
function overridesOf(raw: string, label: string): PermissionOverrides | undefined {
	if (!raw.trim()) return undefined;
	let parsed: unknown;

	try {
		parsed = JSON.parse(raw);
	} catch {
		throw new Error("Overrides for " + label + " are not valid JSON.");
	}

	const decoded = Schema.decodeUnknownOption(PermissionOverridesSchema)(parsed);

	if (decoded._tag !== "Some") throw new Error("Overrides for " + label + " are not valid.");

	return decoded.value;
}

export const actions: ActionMap = {
	"access/save": async ({ env, id, origin, fields }) => {
		const target = fromWorker(env, origin).server(id);
		const current = await target.policy();
		const roles: RoleMapping[] = [];
		const channelOverrides: Record<string, PermissionOverrides> = {};

		for (const [key, value] of Object.entries(fields)) {
			if (key.startsWith("role:") && value) {
				const roleId = key.slice("role:".length);
				const roleName =
					field(fields, "rolename:" + roleId) || current.roles.find((role) => role.roleId === roleId)?.roleName || roleId;
				const overrides = overridesOf(field(fields, "overrides:" + roleId), roleName);

				roles.push(overrides ? { roleId, roleName, profileId: value, overrides } : { roleId, roleName, profileId: value });
			}

			if (key.startsWith("channel:")) {
				const channelId = key.slice("channel:".length);
				const overrides = overridesOf(value, "conversation " + channelId);

				if (overrides) channelOverrides[channelId] = overrides;
			}
		}

		await target.setPolicy({ defaultProfileId: field(fields, "defaultProfile"), roles, channelOverrides });

		return { ok: "Access saved." };
	},
};
