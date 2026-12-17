/** The members cards: who belongs to a server, and the default role for everyone else. */

import type { Member } from "../../core/policy.ts";
import { asRoleId } from "../../core/schema.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { badge, card, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { requireAdmin, roleOptions } from "./rules.ts";
import { base } from "./shared.ts";
import type { ActionMap, ServerPageData } from "./shared.ts";

/** The role a member's messages speak with, as a name. */
function roleName(data: ServerPageData, roleId: string): string {
	return data.policy.roles.find((role) => role.id === roleId)?.name ?? "No role";
}

/** One member: their email, their role, and, for admins, the controls to change it. */
function memberRow(data: ServerPageData, member: Member, admin: boolean): Markup {
	const owner = member.roleId === "owner";
	const controls = owner
		? ""
		: admin
			? h`<form method="post" action="${base(data)}/access/members/role" class="inline"><input type="hidden" name="userId" value="${member.userId}"><div class="mapping-control"><select class="select" name="roleId" aria-label="Role for ${member.email}">${roleOptions(data.policy, member.roleId)}</select></div><button class="btn btn-outline btn-sm" type="submit" aria-label="Save role for ${member.email}">Save</button></form><form method="post" action="${base(data)}/access/members/remove"><input type="hidden" name="userId" value="${member.userId}"><button class="btn-link danger" type="submit" aria-label="Remove ${member.email}">Remove</button></form>`
			: badge(roleName(data, member.roleId), "info");

	return h`<div class="row"><span class="mark">${icon("users")}</span><div class="row-main"><div class="row-title"><span class="truncate" title="${member.email}">${member.email}</span>${owner ? badge("Owner", "brand") : ""}</div><div class="row-sub">${owner ? "The server owner. Always an admin." : "Signs in with email and speaks through their linked identities."}</div></div><div class="row-actions">${controls}</div></div>`;
}

/** The invite form: email, role, and Invite on one row, with the hint below it. */
function inviteForm(data: ServerPageData): Markup {
	const policy = data.policy;
	const inviteRoleId = policy.roles.some((role) => role.id === "member") ? "member" : (policy.roles[0]?.id ?? "");

	return h`<div class="panel-body"><form method="post" action="${base(data)}/access/members/invite" class="form-grid"><div class="grid-3"><div class="field"><label class="label" for="inviteEmail">Email</label><input class="input" id="inviteEmail" name="email" type="email" required placeholder="person@example.com" autocomplete="off" aria-describedby="inviteEmail-hint"></div><div class="field"><label class="label" for="inviteRole">Role</label><select class="select" id="inviteRole" name="roleId">${roleOptions(policy, inviteRoleId)}</select></div><div class="field"><span class="label" aria-hidden="true">&nbsp;</span><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Invite</button></div></div></div><p class="hint" id="inviteEmail-hint">A new email address gets an Eryn account when it is invited.</p></form></div>`;
}

/** The members list, and for admins the form that adds one. */
export function membersCard(data: ServerPageData, admin: boolean): Markup {
	const rows = data.policy.members.map((member) => memberRow(data, member, admin));
	const list = rows.length
		? h`<div class="rows">${rows}</div>`
		: h`<div class="panel-body">${emptyState({ icon: "users", title: "No members", description: "Invite someone by email to give them a role on this server." })}`;

	return card({
		title: "Members",
		description: "People with an Eryn login. Their linked Discord and iMessage identities speak with their role.",
		action: badge(String(data.policy.members.length)),
		flush: true,
		body: admin ? h`${list}${inviteForm(data)}` : list,
	});
}

/** The role that applies to anyone who is not a member and has no surface role mapped. */
export function defaultRoleCard(data: ServerPageData): Markup {
	const form = h`<form id="default-role-form" method="post" action="${base(data)}/access/default" class="form-grid"><div class="field field-narrow"><label class="label" for="defaultRole">Default role</label><select class="select" id="defaultRole" name="roleId" aria-describedby="defaultRole-hint">${roleOptions(data.policy, data.policy.defaultRoleId)}</select><p class="hint" id="defaultRole-hint">Blocked ignores strangers entirely. A connection can set its own fallback role instead.</p></div></form>`;

	return card({
		title: "Everyone else",
		description: "The role for a speaker who is not a member and matches no connection-specific mapping.",
		body: form,
		footer: h`<button class="btn btn-primary" type="submit" form="default-role-form">${icon("check")} Save default role</button>`,
	});
}

export const actions: ActionMap = {
	"access/members/invite": async ({ env, id, origin, fields, access, track }) => {
		requireAdmin(access);
		const email = field(fields, "email").trim().toLowerCase();

		if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw botError("Enter an email address.");
		const roleId = field(fields, "roleId");
		const target = fromWorker(env, origin).server(id);
		const policy = await target.policy();

		if (!policy.roles.some((role) => role.id === roleId)) throw botError("Choose a role that exists.");
		if (policy.members.some((member) => member.email.toLowerCase() === email)) {
			throw botError("That email is already a member. Change their role in the member list instead.");
		}
		await target.addMember(email, asRoleId(roleId));
		track("eryn_member_invited", { role: roleId });

		return { ok: email + " was added to the server." };
	},
	"access/members/role": async ({ env, id, origin, fields, access, track }) => {
		requireAdmin(access);
		const userId = field(fields, "userId");

		if (!userId) throw botError("That member no longer exists.");
		const roleId = field(fields, "roleId");

		await fromWorker(env, origin).server(id).setMemberRole(userId, asRoleId(roleId));
		track("eryn_member_role_updated", { role: roleId });

		return { ok: "Member role saved." };
	},
	"access/members/remove": async ({ env, id, origin, fields, access, track }) => {
		requireAdmin(access);
		const userId = field(fields, "userId");

		if (!userId) throw botError("That member no longer exists.");
		await fromWorker(env, origin).server(id).removeMember(userId);
		track("eryn_member_removed");

		return { ok: "Member removed." };
	},
	"access/default": async ({ env, id, origin, fields, access, track }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const policy = await target.policy();
		const roleId = field(fields, "roleId");
		const chosen = policy.roles.find((role) => role.id === roleId);

		if (!chosen) throw botError("Choose a role that exists.");
		await target.setPolicy({ ...policy, defaultRoleId: chosen.id });
		track("eryn_default_role_updated", { role: roleId });

		return { ok: "Default role saved." };
	},
};
