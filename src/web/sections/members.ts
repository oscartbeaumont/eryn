/** The members section: who belongs to a server, and the role each one gets. */

import type { Member } from "../../core/policy.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { alert, badge, card, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option, serverHref } from "../pages.ts";
import { requireAdmin, roleOptions } from "./rules.ts";
import { base, masthead } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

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

/** The members list, and for admins the form that adds one. */
function membersCard(data: ServerPageData, admin: boolean): Markup {
	const policy = data.policy;
	const rows = policy.members.map((member) => memberRow(data, member, admin));
	const list = rows.length
		? h`<div class="rows">${rows}</div>`
		: h`<div class="panel-body">${emptyState({ icon: "users", title: "No members", description: "Invite someone by email to give them a role on this server." })}`;

	if (!admin) {
		return card({
			title: "Members",
			description: "People with an Eryn login. Their linked Discord and iMessage identities speak with their role.",
			action: badge(String(policy.members.length)),
			flush: true,
			body: list,
		});
	}

	const inviteRoleId = policy.roles.some((role) => role.id === "member") ? "member" : (policy.roles[0]?.id ?? "");
	const invite = h`<div class="panel-body"><form method="post" action="${base(data)}/access/members/invite" class="form-grid two"><div class="field"><label class="label" for="inviteEmail">Invite by email</label><input class="input" id="inviteEmail" name="email" type="email" required placeholder="person@example.com" autocomplete="off"><p class="hint">A new email address gets an Eryn account when it is invited.</p></div><div class="field"><label class="label" for="inviteRole">Role</label><select class="select" id="inviteRole" name="roleId">${roleOptions(policy, inviteRoleId)}</select></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Invite</button></div></form></div>`;

	return card({
		title: "Members",
		description: "People with an Eryn login. Their linked Discord and iMessage identities speak with their role.",
		action: badge(String(policy.members.length)),
		flush: true,
		body: h`${list}${invite}`,
	});
}

/** The default role, for speakers who are neither members nor assigned. */
function defaultCard(data: ServerPageData): Markup {
	return card({
		title: "Default role",
		description: "For a speaker who is not a member and matches no Discord role assignment.",
		body: h`<form method="post" action="${base(data)}/access/default" class="form-grid"><div class="field field-narrow"><label class="label" for="defaultRole">Default role</label><select class="select" id="defaultRole" name="roleId">${roleOptions(data.policy, data.policy.defaultRoleId)}</select><p class="hint">Blocked ignores strangers entirely.</p></div><div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">${icon("check")} Save default</button></div></form>`,
	});
}

/** Discord roles mapped to Eryn roles, one expandable form per connected guild. */
function assignmentsPanel(data: ServerPageData): Markup {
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

	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Discord role assignments</div><div class="panel-desc">Give a Discord role an Eryn role. Membership still wins, and a role in the list here only applies when someone has no membership.</div></div><span class="badge">${guilds.length}</span></div>${guilds.length ? h`<div class="panel-body stack-sm">${guilds}</div>` : h`<div class="panel-body">${emptyState({ icon: "discord", title: "No Discord servers", description: "Connect a Discord server and its roles appear here, ready to give people a role automatically.", action: h`<a class="btn btn-outline btn-sm" href="${serverHref(data.id, "channels")}">Open channels</a>` })}</div>`}</section>`;
}

/** The members page: the list, the default role, and Discord role assignments. */
export function members(data: ServerPageData): Markup {
	const header = masthead({
		title: "Members",
		description: "People who can use this server, and the role each one gets.",
	});
	const notices = h`${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}`;

	if (!data.viewer.admin) {
		return h`<div class="page-enter stack">${header}${notices}${alert("info", "Only admins can invite, remove, or reassign members. This list is read-only.")}${membersCard(data, false)}</div>`;
	}

	return h`<div class="page-enter stack">${header}${notices}${membersCard(data, true)}${defaultCard(data)}${assignmentsPanel(data)}</div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	const [conversations, discordDirectories] = await Promise.all([
		target.conversations(),
		target.discordDirectories().catch(() => ({})),
	]);

	return { conversations, discordDirectories };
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

		return { ok: "Discord role assignments saved." };
	},
};
