/** The members cards: who belongs to a server, which Discord roles map to a role, and the default. */

import type { Member } from "../../core/policy.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import type { ConnectionView } from "../../server/do.ts";
import { badge, card, emptyState } from "../components.ts";
import { brandIcon, icon } from "../icons.ts";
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

/** The role that applies to anyone who is not a member and has no Discord role mapped. */
export function defaultRoleCard(data: ServerPageData): Markup {
	const form = h`<form id="default-role-form" method="post" action="${base(data)}/access/default" class="form-grid"><div class="field field-narrow"><label class="label" for="defaultRole">Default role</label><select class="select" id="defaultRole" name="roleId" aria-describedby="defaultRole-hint">${roleOptions(data.policy, data.policy.defaultRoleId)}</select><p class="hint" id="defaultRole-hint">Blocked ignores strangers entirely.</p></div></form>`;

	return card({
		title: "Everyone else",
		description: "The role for a speaker who is not a member and matches no Discord role mapping.",
		body: form,
		footer: h`<button class="btn btn-primary" type="submit" form="default-role-form">${icon("check")} Save default role</button>`,
	});
}

/** A role as a link to the role editor, so a mapping can be followed to its rules. */
function roleLink(data: ServerPageData, roleId: string): Markup {
	const role = data.policy.roles.find((entry) => entry.id === roleId);

	return h`<a class="role-link" href="${serverHref(data.id, "permissions")}#role-${encodeURIComponent(roleId)}">${role?.name ?? "No role"}</a>`;
}

/** The per-guild Discord access: the @everyone default and the roles given a specific Eryn role. */
export function discordAccessCard(data: ServerPageData, connection: ConnectionView, returnTo: string): Markup {
	const guildId = connection.discord?.guildId;

	if (!guildId) {
		return card({
			title: "Who can talk here",
			description: "The rules that decide who may reach the agent through this connection.",
			body: h`<p class="hint">The Discord server's roles could not be read. Reconnect Discord to refresh them.</p>`,
		});
	}

	const policy = data.policy;
	const prefix = "discord-role:" + guildId + ":";
	const everyoneSubject = prefix + guildId;
	const assigned = new Map(policy.assignments.map((entry) => [entry.subject, entry.roleId]));
	const everyone = assigned.get(everyoneSubject) ?? "";
	const roles = (data.discordDirectories[connection.id]?.roles ?? []).filter((role) => role.id !== guildId);
	const names = new Map(roles.map((role) => [role.id, role.name ?? role.id]));
	const mapped = policy.assignments
		.filter((entry) => entry.subject.startsWith(prefix) && entry.subject !== everyoneSubject)
		.map((entry) => ({ roleId: entry.subject.slice(prefix.length), role: entry.roleId }));
	const mappedIds = new Set(mapped.map((entry) => entry.roleId));
	const available = roles.filter((role) => !mappedIds.has(role.id));
	const back = returnTo ? h`<input type="hidden" name="returnTo" value="${returnTo}">` : "";

	if (!data.viewer.admin) {
		const rows = mapped.length
			? h`<div class="rows">${mapped.map(
					(entry) =>
						h`<div class="row"><span class="mark">${icon("users")}</span><div class="row-main"><div class="row-title"><span class="truncate">${names.get(entry.roleId) ?? entry.roleId}</span></div><div class="row-sub">Speaks with ${roleName(data, entry.role)}.</div></div></div>`,
				)}</div>`
			: h`<div class="panel-body"><p class="hint">No Discord roles have their own Eryn role.</p></div>`;

		return card({
			title: "Who can talk here",
			description: "Everyone else in the Discord server speaks with the @everyone role.",
			action: badge("Discord", "discord"),
			flush: true,
			body: h`<div class="rows"><div class="row"><span class="mark mark-discord">${brandIcon("discord")}</span><div class="row-main"><div class="row-title">@everyone</div><div class="row-sub">${everyone ? roleName(data, everyone) : "The server's default role"}</div></div></div></div>${rows}`,
		});
	}

	const everyoneForm = h`<form method="post" action="${base(data)}/access/assignments/everyone" class="form-grid"><input type="hidden" name="connectionId" value="${connection.id}">${back}<div class="field field-narrow"><label class="label" for="everyoneRole">Eryn role</label><select class="select" id="everyoneRole" name="roleId" aria-describedby="everyoneRole-hint">${option("", "Use the server default", everyone === "")}${roleOptions(policy, everyone)}</select><p class="hint" id="everyoneRole-hint">This is the role for everyone in the Discord server who is not a member and matches no role below.</p></div><div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">${icon("check")} Save @everyone</button></div></form>`;

	const mappedRows = mapped.length
		? h`<div class="rows">${mapped.map(
				(entry) =>
					h`<div class="row"><span class="mark">${icon("users")}</span><div class="row-main"><div class="row-title"><span class="truncate">${names.get(entry.roleId) ?? entry.roleId}</span></div><div class="row-sub">Speaks with ${roleLink(data, entry.role)}.</div></div><div class="row-actions"><form method="post" action="${base(data)}/access/assignments/remove"><input type="hidden" name="connectionId" value="${connection.id}"><input type="hidden" name="discordRoleId" value="${entry.roleId}">${back}<button class="btn-link danger" type="submit" aria-label="Remove ${names.get(entry.roleId) ?? entry.roleId} mapping">Remove</button></form></div></div>`,
			)}</div>`
		: h`<div class="panel-body"><p class="hint">No roles yet. Add one of this Discord server's roles and give it an Eryn role.</p></div>`;

	const addForm = available.length
		? h`<form method="post" action="${base(data)}/access/assignments/add" class="form-grid"><input type="hidden" name="connectionId" value="${connection.id}">${back}<div class="form-grid two"><div class="field"><label class="label" for="discordRole">Discord role</label><select class="select" id="discordRole" name="discordRoleId" required>${available.map((role) => option(role.id, role.name ?? role.id))}</select></div><div class="field"><label class="label" for="discordRoleEryn">Eryn role</label><select class="select" id="discordRoleEryn" name="roleId" required>${roleOptions(policy, policy.roles.find((role) => role.id === "guest")?.id ?? "")}</select></div></div><div class="form-actions"><button class="btn btn-outline btn-sm" type="submit">${icon("plus")} Add role</button></div></form>`
		: roles.length
			? h`<div class="panel-body"><p class="hint">Every role in this Discord server has a mapping. Remove one to change it.</p></div>`
			: h`<div class="panel-body"><p class="hint">The bot cannot see this server's roles right now. Reconnect Discord to refresh them.</p></div>`;

	return h`<div class="stack">${card({
		title: "@everyone",
		description: "The default for everyone in the Discord server.",
		action: badge("Discord", "discord"),
		body: everyoneForm,
	})}${card({
		title: "Roles",
		description: "Give a Discord role its own Eryn role. Membership still wins, and the highest-priority matching role is used.",
		action: badge(String(mapped.length)),
		flush: true,
		body: h`${mappedRows}<div class="panel-body">${addForm}</div>`,
	})}</div>`;
}

export const actions: ActionMap = {
	"access/members/invite": async ({ env, id, origin, fields, access, track }) => {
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
		track("eryn_member_invited", { role: roleId });

		return { ok: email + " was added to the server." };
	},
	"access/members/role": async ({ env, id, origin, fields, access, track }) => {
		requireAdmin(access);
		const userId = field(fields, "userId");

		if (!userId) throw botError("That member no longer exists.");
		const roleId = field(fields, "roleId");

		await fromWorker(env, origin).server(id).setMemberRole(userId, roleId);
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

		if (!policy.roles.some((role) => role.id === roleId)) throw botError("Choose a role that exists.");
		await target.setPolicy({ ...policy, defaultRoleId: roleId });
		track("eryn_default_role_updated", { role: roleId });

		return { ok: "Default role saved." };
	},
	"access/assignments/add": async ({ env, id, origin, fields, access, track }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const connectionId = field(fields, "connectionId");
		const connection = await target.connectionView(connectionId);
		const guildId = connection?.discord?.guildId;

		if (!connection || !guildId) throw botError("That Discord server is no longer connected.");
		const discordRoleId = field(fields, "discordRoleId").trim();

		if (!discordRoleId || discordRoleId === guildId) throw botError("Choose a Discord role to map.");
		const policy = await target.policy();
		const roleId = field(fields, "roleId");

		if (!policy.roles.some((role) => role.id === roleId)) throw botError("Choose an Eryn role that exists.");
		const directory = (await target.discordDirectories())[connectionId];
		const role = (directory?.roles ?? []).find((entry) => entry.id === discordRoleId);
		const subject = "discord-role:" + guildId + ":" + discordRoleId;
		const assignments = policy.assignments.filter((entry) => entry.subject !== subject);

		assignments.push({ subject, roleId, label: role?.name ?? discordRoleId });
		await target.setPolicy({ ...policy, assignments });
		track("eryn_discord_role_mapped", { role: roleId });

		return { ok: "Discord role mapped." };
	},
	"access/assignments/remove": async ({ env, id, origin, fields, access, track }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const connectionId = field(fields, "connectionId");
		const connection = await target.connectionView(connectionId);
		const guildId = connection?.discord?.guildId;

		if (!connection || !guildId) throw botError("That Discord server is no longer connected.");
		const discordRoleId = field(fields, "discordRoleId").trim();
		const subject = "discord-role:" + guildId + ":" + discordRoleId;
		const policy = await target.policy();

		await target.setPolicy({ ...policy, assignments: policy.assignments.filter((entry) => entry.subject !== subject) });
		track("eryn_discord_role_unmapped");

		return { ok: "Discord role removed." };
	},
	"access/assignments/everyone": async ({ env, id, origin, fields, access, track }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const connectionId = field(fields, "connectionId");
		const connection = await target.connectionView(connectionId);
		const guildId = connection?.discord?.guildId;

		if (!connection || !guildId) throw botError("That Discord server is no longer connected.");
		const policy = await target.policy();
		const roleId = field(fields, "roleId");
		const subject = "discord-role:" + guildId + ":" + guildId;
		const assignments = policy.assignments.filter((entry) => entry.subject !== subject);

		if (roleId) {
			if (!policy.roles.some((role) => role.id === roleId)) throw botError("Choose an Eryn role that exists.");
			assignments.push({ subject, roleId, label: "@everyone" });
		}

		await target.setPolicy({ ...policy, assignments });
		track("eryn_discord_everyone_role_updated", roleId ? { role: roleId } : {});

		return { ok: roleId ? "@everyone role saved." : "@everyone uses the server default." };
	},
};
