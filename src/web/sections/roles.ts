/** The roles section: roles as OpenCode rule lists, and per-conversation rules. */

import { ERYN_ACTIONS } from "../../core/policy.ts";
import type { Role } from "../../core/policy.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { alert, badge, emptyState } from "../components.ts";
import { icon } from "../icons.ts";
import { h } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { serverHref } from "../pages.ts";
import { requireAdmin, ruleEditor, ruleList, rulesOf, slugId } from "./rules.ts";
import { base, masthead, providerBadge } from "./shared.ts";
import type { ActionMap, SectionData, SectionScope, ServerPageData } from "./shared.ts";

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

/** What the rules can name, kept collapsed so it does not crowd the page. */
function cheatSheet(): Markup {
	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">What rules can name</div><div class="panel-desc">The action decides what is being asked for; the resource narrows it, and * means everything.</div></div></div><div class="panel-body"><details class="disclosure"><summary>${icon("chevron-right")} Show the action reference</summary><div class="disclosure-body">${actionCheatSheet()}</div></details></div></section>`;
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

/** Roles, highest priority first, each one an expandable rule table. */
function rolesPanel(data: ServerPageData): Markup {
	const policy = data.policy;

	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Roles</div><div class="panel-desc">Roles are ordered, highest priority first. A person has exactly one: their membership role, otherwise the first of their assigned Discord roles, otherwise the default.</div></div><span class="badge">${policy.roles.length}</span></div><div class="panel-body stack">${policy.roles.map((role, index) => roleDisclosure(data, role, index, policy.roles.length))}<form method="post" action="${base(data)}/access/roles/add" class="form-grid"><div class="field"><label class="label" for="newRoleName">New role</label><input class="input" id="newRoleName" name="name" placeholder="Beta testers" required maxlength="60" autocomplete="off"><p class="hint">A new role may start a turn and nothing else until you add rules.</p></div><div class="form-actions"><button class="btn btn-outline" type="submit">${icon("plus")} Add role</button></div></form></div></section>`;
}

/** Per-conversation rules, layered after the speaker's role. */
function conversationsPanel(data: ServerPageData): Markup {
	const rows = data.conversations.map((conversation) => {
		const rules = data.policy.conversations[conversation.channelId] ?? [];

		return h`<details class="disclosure"><summary>${icon("chevron-right")} <span class="truncate">${conversation.name ?? conversation.channelId}</span>${providerBadge(conversation.provider)}${rules.length ? badge(String(rules.length)) : ""}</summary><div class="disclosure-body"><form method="post" action="${base(data)}/access/conversation" class="form-grid"><input type="hidden" name="channelId" value="${conversation.channelId}">${ruleEditor(rules)}<p class="hint">Applied after the speaker's role. Clear every action to remove this conversation's rules.</p><div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">${icon("check")} Save rules</button></div></form></div></details>`;
	});

	return h`<section class="panel"><div class="panel-head"><div><div class="panel-title">Conversation rules</div><div class="panel-desc">Extra rules for one conversation. They run after the speaker's role, so they can tighten or loosen that role here.</div></div><span class="badge">${data.conversations.length}</span></div>${rows.length ? h`<div class="panel-body stack-sm">${rows}</div>` : h`<div class="panel-body">${emptyState({ icon: "message", title: "No conversations", description: "Rules for one conversation appear once a channel is connected.", action: h`<a class="btn btn-outline btn-sm" href="${serverHref(data.id, "channels")}">Open channels</a>` })}</div>`}</section>`;
}

/** The roles page: rule lists, conversation overrides, and the action reference. */
export function roles(data: ServerPageData): Markup {
	const notices = h`${data.error ? alert("destructive", data.error) : ""}${data.ok ? alert("success", data.ok) : ""}`;

	if (!data.viewer.admin) {
		const header = masthead({
			title: "Your role",
			description: "What you may ask the agent to do in this server.",
		});

		return h`<div class="page-enter stack">${header}${notices}${readOnly(data)}</div>`;
	}

	const header = masthead({
		title: "Roles",
		description: "What people may ask the agent to do, from the highest priority role down.",
	});
	const rulesAlert = alert(
		"info",
		"A role is a list of OpenCode permission rules. They are evaluated after the server config's permissions, the last match wins, and no match is a deny.",
	);

	return h`<div class="page-enter stack">${header}${notices}${rulesAlert}${rolesPanel(data)}${conversationsPanel(data)}${cheatSheet()}</div>`;
}

export async function load({ target }: SectionScope): Promise<SectionData> {
	const [conversations, discordDirectories] = await Promise.all([
		target.conversations(),
		target.discordDirectories().catch(() => ({})),
	]);

	return { conversations, discordDirectories };
}

export const actions: ActionMap = {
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
