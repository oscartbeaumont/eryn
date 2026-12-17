/** The access cards: roles as OpenCode rule lists, the default role, and the action reference. */

import { ERYN_ACTIONS } from "../../core/policy.ts";
import type { Role } from "../../core/policy.ts";
import { asRoleId } from "../../core/schema.ts";
import { botError } from "../../errors.ts";
import { field, fromWorker } from "../../platform/clients.ts";
import { badge, card } from "../components.ts";
import { icon } from "../icons.ts";
import { h, raw } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { serverHref } from "../pages.ts";
import { requireAdmin, roleOptions, ruleEditor, rulesOf, slugId } from "./rules.ts";
import { base } from "./shared.ts";
import type { ActionMap, ServerPageData } from "./shared.ts";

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

/** One role, expandable, with its editable rule table and its move and delete controls. */
function roleDisclosure(data: ServerPageData, role: Role, index: number, count: number): Markup {
	const builtin = role.builtin === true;

	return h`<details class="disclosure" id="role-${role.id}"><summary>${icon("chevron-right")}<span class="faint">#${index + 1}</span><span class="truncate">${role.name}</span>${builtin ? badge("Built-in") : ""}<span class="faint">${role.rules.length} rule${role.rules.length === 1 ? "" : "s"}</span></summary><div class="disclosure-body stack-sm"><form method="post" action="${base(data)}/access/roles/save" class="form-grid"><input type="hidden" name="roleId" value="${role.id}"><div class="field"><label class="label" for="roleName-${role.id}">Name</label><input class="input" id="roleName-${role.id}" name="name" value="${role.name}" maxlength="60"${builtin ? " readonly" : " required"}></div><div class="field"><label class="label" for="roleDescription-${role.id}">Description</label><input class="input" id="roleDescription-${role.id}" name="description" value="${role.description ?? ""}" placeholder="What this role is for" maxlength="200"></div><fieldset class="field"><legend class="label">Rules</legend>${ruleEditor(role.rules, "rules-hint-" + role.id)}<p class="hint" id="rules-hint-${role.id}">Rows are checked in order and the last match wins. Clear an action to delete that rule; fill a blank row to add one.</p></fieldset><div class="form-actions"><button class="btn btn-primary btn-sm" type="submit" aria-label="Save role ${role.name}">${icon("check")} Save role</button></div></form><div class="inline"><form method="post" action="${base(data)}/access/roles/move"><input type="hidden" name="roleId" value="${role.id}"><input type="hidden" name="direction" value="up"><button class="btn btn-ghost btn-sm" type="submit" aria-label="Move up ${role.name}"${index === 0 ? " disabled" : ""}>Move up</button></form><form method="post" action="${base(data)}/access/roles/move"><input type="hidden" name="roleId" value="${role.id}"><input type="hidden" name="direction" value="down"><button class="btn btn-ghost btn-sm" type="submit" aria-label="Move down ${role.name}"${index === count - 1 ? " disabled" : ""}>Move down</button></form>${builtin ? "" : h`<form method="post" action="${base(data)}/access/roles/delete"><input type="hidden" name="roleId" value="${role.id}"><button class="btn-link danger" type="submit" aria-label="Delete role ${role.name}">Delete role</button></form>`}</div></div></details>`;
}

/** Roles, highest priority first, each one an expandable rule table. */
export function rolesCard(data: ServerPageData): Markup {
	const policy = data.policy;

	return card({
		title: "Roles",
		description: "Ordered highest priority first. A speaker gets the first role that matches on the connection they used, otherwise that connection's fallback or the server default.",
		action: badge(String(policy.roles.length)),
		body: h`<div class="stack">${policy.roles.map((role, index) => roleDisclosure(data, role, index, policy.roles.length))}${raw('<script>if (location.hash.startsWith("#role-")) document.getElementById(location.hash.slice(1))?.setAttribute("open", "");</script>')}<form method="post" action="${base(data)}/access/roles/add" class="form-grid"><div class="field"><label class="label" for="newRoleName">New role</label><input class="input" id="newRoleName" name="name" placeholder="Beta testers" required maxlength="60" autocomplete="off" aria-describedby="newRoleName-hint"><p class="hint" id="newRoleName-hint">A new role may start a turn and nothing else until you add rules.</p></div><div class="form-actions"><button class="btn btn-outline" type="submit">${icon("plus")} Add role</button></div></form><p class="hint">Discord role mapping, connection fallback roles, and per-conversation rules are set on each <a href="${serverHref(data.id, "connections")}">connection</a>.</p></div>`,
	});
}

/** The action reference, kept collapsed so it does not crowd the page. */
export function referenceCard(): Markup {
	return card({
		title: "What rules can name",
		description: "The action decides what is being asked for; the resource narrows it, and * means everything.",
		body: h`<details class="disclosure"><summary>${icon("chevron-right")} Show the action reference</summary><div class="disclosure-body">${actionCheatSheet()}</div></details>`,
	});
}

/** The role that applies when a connection has no matching role mapping or fallback of its own. */
export function defaultRoleCard(data: ServerPageData): Markup {
	const form = h`<form id="default-role-form" method="post" action="${base(data)}/access/default" class="form-grid"><div class="field field-narrow"><label class="label" for="defaultRole">Default role</label><select class="select" id="defaultRole" name="roleId" aria-describedby="defaultRole-hint">${roleOptions(data.policy, data.policy.defaultRoleId)}</select><p class="hint" id="defaultRole-hint">Blocked ignores strangers entirely. A connection can set its own fallback role instead.</p></div></form>`;

	return card({
		title: "Everyone else",
		description: "The role for a speaker whose connection does not map them to a role or set a fallback of its own.",
		body: form,
		footer: h`<button class="btn btn-primary" type="submit" form="default-role-form">${icon("check")} Save default role</button>`,
	});
}

export const actions: ActionMap = {
	"access/roles/save": async ({ env, id, origin, fields, access, track }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const policy = await target.policy();
		const roleId = field(fields, "roleId");
		const role = policy.roles.find((entry) => (entry.id as string) === roleId);

		if (!role) throw botError("That role no longer exists.");
		const name = field(fields, "name").trim();

		if (role.builtin !== true && !name) throw botError("Give the role a name.");
		const description = field(fields, "description").trim();
		const rules = rulesOf(fields);
		const roles = policy.roles.map((entry) =>
			entry.id === role.id
				? {
						...entry,
						name: entry.builtin === true ? entry.name : name,
						description: description || undefined,
						rules,
					}
				: entry,
		);

		await target.setPolicy({ ...policy, roles });
		track("eryn_role_updated");

		return { ok: "Role saved." };
	},
	"access/roles/add": async ({ env, id, origin, fields, access, track }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const policy = await target.policy();
		const name = field(fields, "name").trim();

		if (!name) throw botError("Give the new role a name.");
		const idForRole = slugId(name, new Set(policy.roles.map((role) => role.id as string)));
		const role: Role = {
			id: asRoleId(idForRole),
			name,
			rules: [{ action: ERYN_ACTIONS.invoke, resource: "*", effect: "allow" }],
		};

		await target.setPolicy({ ...policy, roles: [...policy.roles, role] });
		track("eryn_role_created");

		return { ok: 'Role "' + name + '" added.' };
	},
	"access/roles/delete": async ({ env, id, origin, fields, access, track, user }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const policy = await target.policy();
		const roleId = field(fields, "roleId");
		const role = policy.roles.find((entry) => (entry.id as string) === roleId);

		if (!role) throw botError("That role no longer exists.");
		if (role.builtin === true) throw botError("Built-in roles cannot be deleted.");
		if (policy.defaultRoleId === role.id) {
			throw botError("That role is the default for new speakers. Choose a different default first.");
		}
		const connections = await target.connectionViews(user.id);
		const using = connections.find(
			(connection) =>
				connection.fallbackRoleId === role.id ||
				connection.discord?.roleMappings.some((mapping) => mapping.roleId === role.id),
		);

		if (using) throw botError("That role is used by " + using.name + ". Choose a different role for it first.");
		await target.setPolicy({ ...policy, roles: policy.roles.filter((entry) => entry.id !== role.id) });
		track("eryn_role_deleted");

		return { ok: "Role deleted." };
	},
	"access/roles/move": async ({ env, id, origin, fields, access, track }) => {
		requireAdmin(access);
		const target = fromWorker(env, origin).server(id);
		const policy = await target.policy();
		const roleId = field(fields, "roleId");
		const direction = field(fields, "direction");
		const role = policy.roles.find((entry) => (entry.id as string) === roleId);

		if (direction !== "up" && direction !== "down") throw botError("Choose a direction to move the role.");
		if (!role) throw botError("That role no longer exists.");
		const index = policy.roles.indexOf(role);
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
		track("eryn_role_moved", { direction });

		return { ok: "Role moved " + direction + "." };
	},
};
