/** The members cards: who belongs to a server, which Discord roles map to a role, and the default. */

import type { Member } from "../../core/policy.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { badge, card, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option, serverHref } from "../pages.ts";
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
			? h`<form method="post" action="${base(data)}/access/members/role" class="inline"><input type="hidden" name="userId" value="${member.userId}"><div class="mapping-control"><select class="select" name="roleId" aria-label="Role for ${member.email}">${roleOptions(data.policy, member.roleId)}</select></div><button class="btn btn-outline btn-sm" type="submit">Save</button></form><form method="post" action="${base(data)}/access/members/remove"><input type="hidden" name="userId" value="${member.userId}"><button class="btn-link danger" type="submit">Remove</button></form>`
			: badge(roleName(data, member.roleId), "info");

	return h`<div class="row"><span class="mark">${icon("users")}</span><div class="row-main"><div class="row-title"><span class="truncate" title="${member.email}">${member.email}</span>${owner ? badge("Owner", "brand") : ""}</div><div class="row-sub">${owner ? "The server owner. Always an admin." : "Signs in with email and speaks through their linked identities."}</div></div><div class="row-actions">${controls}</div></div>`;
}

/** The invite form: email, role, and Invite on one row, with the hint below it. */
function inviteForm(data: ServerPageData): Markup {
	const policy = data.policy;
	const inviteRoleId = policy.roles.some((role) => role.id === "member") ? "member" : (policy.roles[0]?.id ?? "");

	return h`<div class="panel-body"><form method="post" action="${base(data)}/access/members/invite" class="form-grid"><div class="grid-3"><div class="field"><label class="label" for="inviteEmail">Email</label><input class="input" id="inviteEmail" name="email" type="email" required placeholder="person@example.com" autocomplete="off"></div><div class="field"><label class="label" for="inviteRole">Role</label><select class="select" id="inviteRole" name="roleId">${roleOptions(policy, inviteRoleId)}</select></div><div class="field"><span class="label" aria-hidden="true">&nbsp;</span><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Invite</button></div></div></div><p class="hint">A new email address gets an Eryn account when it is invited.</p></form></div>`;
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

/** The role that applies to anyone who is not a member and has no Discord role mapped. */
export function defaultRoleCard(data: ServerPageData): Markup {
	const form = h`<form id="default-role-form" method="post" action="${base(data)}/access/default" class="form-grid"><div class="field field-narrow"><label class="label" for="defaultRole">Default role</label><select class="select" id="defaultRole" name="roleId">${roleOptions(data.policy, data.policy.defaultRoleId)}</select><p class="hint">Blocked ignores strangers entirely.</p></div></form>`;

	return card({
		title: "Everyone else",
		description: "The role for a speaker who is not a member and matches no Discord role mapping.",
		body: form,
		footer: h`<button class="btn btn-primary" type="submit" form="default-role-form">${icon("check")} Save default role</button>`,
	});
}

/** Discord roles mapped to Eryn roles, one expandable form per connected guild. */
export function assignmentsCard(data: ServerPageData): Markup {
	const policy = data.policy;
	const assigned = new Map(policy.assignments.map((entry) => [entry.subject, entry.roleId]));
	const guilds = data.connections.flatMap((connection) => {
		const guildId = connection.discord?.guildId;

		if (!guildId) return [];
		const roles = data.discordDirectories[connection.id]?.roles ?? [];
		const prefix = "discord-role:" + guildId + ":";
		const open = roles.some((role) => assigned.has(prefix + role.id));
		const fields = roles.map((role) => {
			const current = assigned.get(prefix + role.id) ?? "";
			const id = "assign-" + connection.id + "-" + role.id;

			return h`<div class="field"><label class="label" for="${id}">${role.name ?? role.id}</label><select class="select" id="${id}" name="assign-${role.id}">${option("", "— none —", current === "")}${roleOptions(policy, current)}</select></div>`;
		});

		return [
			h`<details class="disclosure"${open ? " open" : ""}><summary>${icon("chevron-right")} <span class="truncate">${connection.discord?.guildName ?? connection.name}</span>${connection.scope === "personal" ? badge("Personal") : ""}<span class="faint">${roles.length} role${roles.length === 1 ? "" : "s"}</span></summary><div class="disclosure-body"><form method="post" action="${base(data)}/access/assignments" class="form-grid"><input type="hidden" name="connectionId" value="${connection.id}">${roles.length ? h`<div class="form-grid two">${fields}</div>` : h`<p class="hint">The bot cannot see this guild's roles right now. Reconnect Discord to refresh them.</p>`}<div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">${icon("check")} Save assignments</button></div></form></div></details>`,
		];
	});

	const body = guilds.length
		? h`<div class="stack-sm">${guilds}</div>`
		: emptyState({
				icon: "discord",
				title: "No Discord servers",
				description: "Connect a Discord server and its roles appear here, ready to give people a role automatically.",
				action: h`<a class="btn btn-outline btn-sm" href="${serverHref(data.id, "channels")}">Open channels</a>`,
			});

	return card({
		title: "Discord role mapping",
		description: "Give a Discord role an Eryn role. Membership still wins, and a mapping only applies to someone with no membership.",
		action: badge(String(guilds.length)),
		body,
	});
}

export const actions: ActionMap = {
	"access/members/invite": async ({ env, id, origin, fields, access }) => {
		requireAdmin(access);
		const email = field(fields, "email").trim().toLowerCase();

		if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw botError("Enter an email address.");
		const roleId = field(fields, "roleId");
		const policy = await fromWorker(env, origin).server(id).policy();

		if (!policy.roles.some((role) => role.id === roleId)) throw botError("Choose a role that exists.");
		if (policy.members.some((member) => member.email.toLowerCase() === email)) {
			throw botError("That email is already a member. Change their role in the member list instead.");
		}
		await fromWorker(env, origin).server(id).addMember(email, roleId);

		return { ok: email + " was added to the server." };
	},
	"access/members/role": async ({ env, id, origin, fields, access }) => {
		requireAdmin(access);
		const userId = field(fields, "userId");

		if (!userId) throw botError("That member no longer exists.");
		await fromWorker(env, origin).server(id).setMemberRole(userId, field(fields, "roleId"));

		return { ok: "Member role saved." };
	},
	"access/members/remove": async ({ env, id, origin, fields, access }) => {
		requireAdmin(access);
		const userId = field(fields, "userId");

		if (!userId) throw botError("That member no longer exists.");
		await fromWorker(env, origin).server(id).removeMember(userId);

		return { ok: "Member removed." };
	},
	"access/default": async ({ env, id, origin, fields, access }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const policy = await target.policy();
		const roleId = field(fields, "roleId");

		if (!policy.roles.some((role) => role.id === roleId)) throw botError("Choose a role that exists.");
		await target.setPolicy({ ...policy, defaultRoleId: roleId });

		return { ok: "Default role saved." };
	},
	"access/assignments": async ({ env, id, origin, fields, access }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const connectionId = field(fields, "connectionId");
		const connection = await target.connectionView(connectionId);
		const guildId = connection?.discord?.guildId;

		if (!connection || !guildId) throw botError("That Discord server is no longer connected.");
		const policy = await target.policy();
		const directory = (await target.discordDirectories())[connectionId];
		const prefix = "discord-role:" + guildId + ":";
		const assignments = policy.assignments.filter((entry) => !entry.subject.startsWith(prefix));
		const roles = directory?.roles ?? [];

		if (roles.length === 0) throw botError("Discord's roles could not be read, so nothing was changed.");
		for (const role of roles) {
			const roleId = field(fields, "assign-" + role.id);

			if (!roleId) continue;
			if (!policy.roles.some((entry) => entry.id === roleId)) {
				throw botError('Choose a role that exists for "' + (role.name ?? role.id) + '".');
			}
			assignments.push({ subject: prefix + role.id, roleId, label: role.name ?? role.id });
		}

		await target.setPolicy({ ...policy, assignments });

		return { ok: "Discord role mapping saved." };
	},
};
