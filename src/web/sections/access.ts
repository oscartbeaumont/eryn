/** The access section: members, roles as OpenCode rule lists, and per-conversation rules. */

import { ERYN_ACTIONS } from "../../core/policy.ts";
import type { AccessPolicy, Effect, Role, Rule } from "../../core/policy.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import type { ServerAccess } from "../../server/do.ts";
import { alert, badge, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option, serverHref } from "../pages.ts";
import { base, masthead, providerBadge } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

/** A rule's effect as a label, with the tone that makes it readable at a glance. */
function effectBadge(effect: Effect): Markup {
	if (effect === "allow") return badge("Allow", "success");
	if (effect === "ask") return badge("Ask", "warning");

	return badge("Deny", "destructive");
}

/** Editable rule rows. The last two are blank so a new rule needs no JavaScript. */
function ruleEditor(rules: readonly Rule[] = []): Markup {
	const rows: ReadonlyArray<Rule | undefined> = [...rules, undefined, undefined];

	return h`<div class="stack-sm">${rows.map(
		(rule, index) =>
			h`<div class="grid-3"><input class="input" name="action-${index}" value="${rule?.action ?? ""}" placeholder="Action, e.g. read" aria-label="Action" autocomplete="off" spellcheck="false"><input class="input" name="resource-${index}" value="${rule?.resource ?? "*"}" placeholder="Resource, e.g. *" aria-label="Resource" autocomplete="off" spellcheck="false"><select class="select" name="effect-${index}" aria-label="Effect">${option("allow", "Allow", (rule?.effect ?? "allow") === "allow")}${option("ask", "Ask", rule?.effect === "ask")}${option("deny", "Deny", rule?.effect === "deny")}</select></div>`,
	)}</div>`;
}

/** Rules as a read-only list, for people who cannot change them. */
function ruleList(rules: readonly Rule[]): Markup {
	if (rules.length === 0) {
		return h`<div class="panel-body"><p class="hint">No rules, so everything is denied.</p></div>`;
	}

	return h`<div class="rows">${rules.map(
		(rule) =>
			h`<div class="row"><div class="row-main"><div class="row-title"><span class="mono truncate">${rule.action}</span></div><div class="row-sub"><span class="mono">${rule.resource}</span></div></div><div class="row-actions">${effectBadge(rule.effect)}</div></div>`,
	)}</div>`;
}

/** Every rule row in a posted form, in the order the rows appear. */
function rulesOf(fields: Record<string, string>): Rule[] {
	const indexes = Object.keys(fields)
		.map((key) => /^action-(\d+)$/.exec(key)?.[1])
		.filter((index): index is string => index !== undefined)
		.map(Number)
		.sort((left, right) => left - right);
	const rules: Rule[] = [];

	for (const index of indexes) {
		const action = field(fields, "action-" + index).trim();

		if (!action) continue;
		const effect = field(fields, "effect-" + index);

		if (effect !== "allow" && effect !== "ask" && effect !== "deny") {
			throw botError("Choose allow, ask, or deny for the rule on " + action + ".");
		}
		rules.push({
			action,
			resource: field(fields, "resource-" + index).trim() || "*",
			effect,
		});
	}

	return rules;
}

/** A readable id for a new role, unique among the roles that already exist. */
function slugId(name: string, taken: ReadonlySet<string>): string {
	const base = name.trim().toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-+|-+$/g, "").slice(0, 40) || "role";
	let id = base;
	let suffix = 2;

	while (taken.has(id)) {
		id = base + "-" + suffix;
		suffix += 1;
	}

	return id;
}

/** Every role, as options for a select. */
function roleOptions(policy: AccessPolicy, selected: string): Markup {
	return h`${policy.roles.map((role) => option(role.id, role.name, role.id === selected))}`;
}

/** Access is an admin concern; the router enforces this too. */
function requireAdmin(access: ServerAccess): void {
	if (!access.admin) throw botError("Only an admin can change access.");
}

/** A one-sentence guide to what each action name means. */
function actionCheatSheet(): Markup {
	const entries: ReadonlyArray<{ action: string; description: string }> = [
		{ action: "*", description: "Every action and every resource." },
		{ action: "read, write, edit, list", description: "The agent's file tools inside its workspace." },
		{ action: "bash", description: "The shell. Ask makes it wait for a person in the chat." },
		{ action: "share_file", description: "Send a workspace file to the conversation." },
		{ action: "<server>_*", description: "Every tool from one MCP server, such as linear_*." },
		{ action: "eryn_send_message", description: "Send a message into the conversation." },
		{ action: "eryn_read_history", description: "Read earlier messages in the conversation." },
		{ action: "eryn_current_channel", description: "Look up where the agent is talking." },
		{ action: "eryn.invoke", description: "Start a turn. The resource is the conversation id." },
		{ action: "eryn.cross_channel", description: "Act in another conversation. The resource is its id." },
		{ action: "eryn.admin", description: "Change this server's settings in the console." },
	];

	return h`<div class="rows">${entries.map(
		(entry) =>
			h`<div class="row"><div class="row-main"><div class="row-title"><span class="mono truncate">${entry.action}</span></div><div class="row-sub">${entry.description}</div></div></div>`,
	)}</div>`;
}

/** What a non-admin sees: the role their messages speak with, and nothing to change. */
function readOnly(data: ServerPageData): Markup {
	const role = data.policy.roles.find((entry) => entry.id === data.viewer.roleId);

	return h`${alert("info", "Only an admin can change who has access. This page shows the role your messages speak with.")}<section class="panel"><div class="panel-head"><div><div class="panel-title">Your role</div><div class="panel-desc">${role?.description ?? "Your role decides what you may ask the agent to do."}</div></div>${badge(role?.name ?? "No role", "brand")}</div>${role ? ruleList(role.rules) : h`<div class="panel-body"><p class="hint">Ask an admin to give you a role.</p></div>`}</section>`;
}

/** One role, expandable, with its editable rule table and its move and delete controls. */
function roleDisclosure(data: ServerPageData, role: Role, index: number, count: number): Markup {
	const builtin = role.builtin === true;

	return h`<details class="disclosure"><summary>${icon("chevron-right")}<span class="faint">#${index + 1}</span><span class="truncate">${role.name}</span>${builtin ? badge("Built-in") : ""}<span class="faint">${role.rules.length} rule${role.rules.length === 1 ? "" : "s"}</span></summary><div class="disclosure-body stack-sm"><form method="post" action="${base(data)}/access/roles/save" class="form-grid"><input type="hidden" name="roleId" value="${role.id}"><div class="field"><label class="label" for="roleName-${role.id}">Name</label><input class="input" id="roleName-${role.id}" name="name" value="${role.name}" maxlength="60"${builtin ? " readonly" : " required"}></div><div class="field"><label class="label" for="roleDescription-${role.id}">Description</label><input class="input" id="roleDescription-${role.id}" name="description" value="${role.description ?? ""}" placeholder="What this role is for" maxlength="200"></div><div class="field"><span class="label">Rules</span>${ruleEditor(role.rules)}<p class="hint">Rows are checked in order and the last match wins. Clear an action to delete that rule; fill a blank row to add one.</p></div><div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">${icon("check")} Save role</button></div></form><div class="inline"><form method="post" action="${base(data)}/access/roles/move"><input type="hidden" name="roleId" value="${role.id}"><input type="hidden" name="direction" value="up"><button class="btn btn-ghost btn-sm" type="submit"${index === 0 ? " disabled" : ""}>Move up</button></form><form method="post" action="${base(data)}/access/roles/move"><input type="hidden" name="roleId" value="${role.id}"><input type="hidden" name="direction" value="down"><button class="btn btn-ghost btn-sm" type="submit"${index === count - 1 ? " disabled" : ""}>Move down</button></form>${builtin ? "" : h`<form method="post" action="${base(data)}/access/roles/delete"><input type="hidden" name="roleId" value="${role.id}"><button class="btn-link danger" type="submit">Delete role</button></form>`}</div></div></details>`;
}

/** The members table: an invite form, then one row per console user. */
function membersPanel(data: ServerPageData): Markup {
	const policy = data.policy;
	const inviteRoleId = policy.roles.some((role) => role.id === "member") ? "member" : (policy.roles[0]?.id ?? "");
	const rows = policy.members.map((member) => {
		const owner = member.roleId === "owner";

		return h`<div class="row"><span class="mark">${icon("users")}</span><div class="row-main"><div class="row-title"><span class="truncate" title="${member.email}">${member.email}</span>${owner ? badge("Owner", "brand") : ""}</div><div class="row-sub">${owner ? "The server owner. Always an admin." : "Signs in with email and speaks through their linked identities."}</div></div><div class="row-actions">${owner ? "" : h`<form method="post" action="${base(data)}/access/members/role" class="inline"><input type="hidden" name="userId" value="${member.userId}"><div class="mapping-control"><select class="select" name="roleId" aria-label="Role for ${member.email}">${roleOptions(policy, member.roleId)}</select></div><button class="btn btn-outline btn-sm" type="submit">Save</button></form><form method="post" action="${base(data)}/access/members/remove"><input type="hidden" name="userId" value="${member.userId}"><button class="btn-link danger" type="submit">Remove</button></form>`}</div></div>`;
	});

	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Members</div><div class="panel-desc">Members are people with an Eryn login. Their linked Discord and iMessage identities speak with their role.</div></div><span class="badge">${policy.members.length}</span></div>${rows.length ? h`<div class="rows">${rows}</div>` : h`<div class="panel-body">${emptyState({ icon: "users", title: "No members", description: "Invite someone by email to give them a role on this server." })}</div>`}<div class="panel-body"><form method="post" action="${base(data)}/access/members/invite" class="form-grid two"><div class="field"><label class="label" for="inviteEmail">Invite by email</label><input class="input" id="inviteEmail" name="email" type="email" required placeholder="person@example.com" autocomplete="off"><p class="hint">A new email address gets an Eryn account when it is invited.</p></div><div class="field"><label class="label" for="inviteRole">Role</label><select class="select" id="inviteRole" name="roleId">${roleOptions(policy, inviteRoleId)}</select></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("plus")} Invite</button></div></form></div></section>`;
}

/** Roles, highest priority first, each one an expandable rule table. */
function rolesPanel(data: ServerPageData): Markup {
	const policy = data.policy;

	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Roles</div><div class="panel-desc">Roles are ordered, highest priority first. A person has exactly one: their membership role, otherwise the first of their assigned Discord roles, otherwise the default.</div></div><span class="badge">${policy.roles.length}</span></div><div class="panel-body stack">${policy.roles.map((role, index) => roleDisclosure(data, role, index, policy.roles.length))}<form method="post" action="${base(data)}/access/roles/add" class="form-grid"><div class="field"><label class="label" for="newRoleName">New role</label><input class="input" id="newRoleName" name="name" placeholder="Beta testers" required maxlength="60" autocomplete="off"><p class="hint">A new role may start a turn and nothing else until you add rules.</p></div><div class="form-actions"><button class="btn btn-outline" type="submit">${icon("plus")} Add role</button></div></form></div></section>`;
}

/** The default role, for speakers who are neither members nor assigned. */
function defaultPanel(data: ServerPageData): Markup {
	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Default role</div><div class="panel-desc">For a speaker who is not a member and matches no Discord role assignment.</div></div></div><div class="panel-body"><form method="post" action="${base(data)}/access/default" class="form-grid"><div class="field field-narrow"><label class="label" for="defaultRole">Default role</label><select class="select" id="defaultRole" name="roleId">${roleOptions(data.policy, data.policy.defaultRoleId)}</select><p class="hint">Blocked ignores strangers entirely.</p></div><div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">${icon("check")} Save default</button></div></form></div></section>`;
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

	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Discord role assignments</div><div class="panel-desc">Give a Discord role an Eryn role. Membership still wins, and a role in the list here only applies when someone has no membership.</div></div><span class="badge">${guilds.length}</span></div>${guilds.length ? h`<div class="panel-body stack-sm">${guilds}</div>` : h`<div class="panel-body">${emptyState({ icon: "discord", title: "No Discord servers", description: "Connect a Discord server and its roles appear here, ready to give people a role automatically.", action: h`<a class="btn btn-outline btn-sm" href="${serverHref(data.id, "connections")}">Open channels</a>` })}</div>`}</section>`;
}

/** Per-conversation rules, layered after the speaker's role. */
function conversationsPanel(data: ServerPageData): Markup {
	const rows = data.conversations.map((conversation) => {
		const rules = data.policy.conversations[conversation.channelId] ?? [];

		return h`<details class="disclosure"><summary>${icon("chevron-right")} <span class="truncate">${conversation.name ?? conversation.channelId}</span>${providerBadge(conversation.provider)}${rules.length ? badge(String(rules.length)) : ""}</summary><div class="disclosure-body"><form method="post" action="${base(data)}/access/conversation" class="form-grid"><input type="hidden" name="channelId" value="${conversation.channelId}">${ruleEditor(rules)}<p class="hint">Applied after the speaker's role. Clear every action to remove this conversation's rules.</p><div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">${icon("check")} Save rules</button></div></form></div></details>`;
	});

	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Conversation rules</div><div class="panel-desc">Extra rules for one conversation. They run after the speaker's role, so they can tighten or loosen that role here.</div></div><span class="badge">${data.conversations.length}</span></div>${rows.length ? h`<div class="panel-body stack-sm">${rows}</div>` : h`<div class="panel-body">${emptyState({ icon: "message", title: "No conversations", description: "Rules for one conversation appear once a channel is connected.", action: h`<a class="btn btn-outline btn-sm" href="${serverHref(data.id, "connections")}">Open channels</a>` })}</div>`}</section>`;
}

export function access(data: ServerPageData): Markup {
	return h`<div class="page-enter stack">${masthead({
		eyebrow: "Server",
		title: "Access",
		description: "Who may talk to this agent, and what they may ask it to do.",
	})}${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}${data.viewer.admin ? h`${alert("info", "A role is a list of OpenCode permission rules. They are evaluated after the server config's permissions, the last match wins, and no match is a deny.")}${membersPanel(data)}${rolesPanel(data)}<section class="panel"><div class="panel-head"><div><div class="panel-title">What rules can name</div><div class="panel-desc">The action decides what is being asked for; the resource narrows it, and * means everything.</div></div></div>${actionCheatSheet()}</section>${defaultPanel(data)}${assignmentsPanel(data)}${conversationsPanel(data)}` : readOnly(data)}</div>`;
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
	"access/roles/save": async ({ env, id, origin, fields, access }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const policy = await target.policy();
		const roleId = field(fields, "roleId");
		const role = policy.roles.find((entry) => entry.id === roleId);

		if (!role) throw botError("That role no longer exists.");
		const name = field(fields, "name").trim();

		if (role.builtin !== true && !name) throw botError("Give the role a name.");
		const description = field(fields, "description").trim();
		const rules = rulesOf(fields);
		const roles = policy.roles.map((entry) =>
			entry.id === roleId
				? {
						...entry,
						name: entry.builtin === true ? entry.name : name,
						description: description || undefined,
						rules,
					}
				: entry,
		);

		await target.setPolicy({ ...policy, roles });

		return { ok: "Role saved." };
	},
	"access/roles/add": async ({ env, id, origin, fields, access }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const policy = await target.policy();
		const name = field(fields, "name").trim();

		if (!name) throw botError("Give the new role a name.");
		const idForRole = slugId(name, new Set(policy.roles.map((role) => role.id)));
		const role: Role = {
			id: idForRole,
			name,
			rules: [{ action: ERYN_ACTIONS.invoke, resource: "*", effect: "allow" }],
		};

		await target.setPolicy({ ...policy, roles: [...policy.roles, role] });

		return { ok: 'Role "' + name + '" added.' };
	},
	"access/roles/delete": async ({ env, id, origin, fields, access }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const policy = await target.policy();
		const roleId = field(fields, "roleId");
		const role = policy.roles.find((entry) => entry.id === roleId);

		if (!role) throw botError("That role no longer exists.");
		if (role.builtin === true) throw botError("Built-in roles cannot be deleted.");
		if (policy.defaultRoleId === roleId) {
			throw botError("That role is the default for new speakers. Choose a different default first.");
		}
		const member = policy.members.find((entry) => entry.roleId === roleId);

		if (member) throw botError("That role is given to " + member.email + ". Change their role first.");
		const assignment = policy.assignments.find((entry) => entry.roleId === roleId);

		if (assignment) {
			throw botError(
				"That role is assigned to the Discord role " + (assignment.label ?? assignment.subject) + ". Remove the assignment first.",
			);
		}
		await target.setPolicy({ ...policy, roles: policy.roles.filter((entry) => entry.id !== roleId) });

		return { ok: "Role deleted." };
	},
	"access/roles/move": async ({ env, id, origin, fields, access }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const policy = await target.policy();
		const roleId = field(fields, "roleId");
		const direction = field(fields, "direction");

		if (direction !== "up" && direction !== "down") throw botError("Choose a direction to move the role.");
		const index = policy.roles.findIndex((entry) => entry.id === roleId);

		if (index < 0) throw botError("That role no longer exists.");
		const destination = direction === "up" ? index - 1 : index + 1;

		if (destination < 0 || destination >= policy.roles.length) {
			return { ok: "That role is already at the " + (direction === "up" ? "top." : "bottom.") };
		}
		const roles = [...policy.roles];
		const moved = roles[index];
		const other = roles[destination];

		if (!moved || !other) throw botError("That role could not be moved.");
		roles[index] = other;
		roles[destination] = moved;
		await target.setPolicy({ ...policy, roles });

		return { ok: "Role moved " + direction + "." };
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
	"access/conversation": async ({ env, id, origin, fields, access }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const channelId = field(fields, "channelId").trim();

		if (!channelId) throw botError("Choose a conversation.");
		const policy = await target.policy();
		const rules = rulesOf(fields);
		const conversations = { ...policy.conversations };

		if (rules.length) conversations[channelId] = rules;
		else delete conversations[channelId];
		await target.setPolicy({ ...policy, conversations });

		return { ok: rules.length ? "Conversation rules saved." : "Conversation rules removed." };
	},
};
