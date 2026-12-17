/**
 * Who may use an Eryn server, and what they may do, as OpenCode permission rules.
 *
 * Eryn has no permission language of its own. A role is a list of OpenCode
 * rules (`{ action, resource, effect }`), the same shape as the `permissions`
 * array in `opencode.jsonc`, and they are evaluated with OpenCode's own
 * last-match-wins policy. Eryn adds three actions to that vocabulary:
 *
 * - `eryn.invoke`        resource: the conversation id. May start a turn there.
 * - `eryn.cross_channel` resource: the target conversation. May act outside the current one.
 * - `eryn.admin`         resource: `*`. May configure the server in the console.
 *
 * A turn's rules are layered, later layers winning:
 *
 *   server config `permissions` → the speaker's role → the conversation's rules → session grants
 *
 * Nothing here touches storage or the network.
 */

import { PermissionPolicy } from "@opencode/core/permission/policy";
import { Schema } from "effect";

import { IdentityKindSchema } from "./schema.ts";

// --- Rules -------------------------------------------------------------------

export const EffectSchema = Schema.Literals(["allow", "ask", "deny"]);

export type Effect = typeof EffectSchema.Type;

/** One OpenCode permission rule. */
export const RuleSchema = Schema.Struct({
	action: Schema.String,
	resource: Schema.String,
	effect: EffectSchema,
});

export type Rule = typeof RuleSchema.Type;

export const RulesSchema = Schema.Array(RuleSchema);

/** The actions Eryn evaluates in addition to OpenCode's tool actions. */
export const ERYN_ACTIONS = {
	invoke: "eryn.invoke",
	crossChannel: "eryn.cross_channel",
	admin: "eryn.admin",
} as const;

// --- Roles, members, and assignments ----------------------------------------

/** A named rule list. Roles are ordered: the first in the list has the highest priority. */
export const RoleSchema = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	description: Schema.optional(Schema.String),
	rules: RulesSchema,
	builtin: Schema.optional(Schema.Boolean),
});

export type Role = typeof RoleSchema.Type;

/** A console user who belongs to the server. Their linked identities speak with this role. */
export const MemberSchema = Schema.Struct({
	userId: Schema.String,
	email: Schema.String,
	roleId: Schema.String,
	addedAt: Schema.Finite,
});

export type Member = typeof MemberSchema.Type;

/**
 * A role given to everyone matching a subject who is not a member.
 *
 * `subject` is `discord-role:<guildId>:<roleId>`. The label is the role's name
 * when it was assigned, for display only.
 */
export const AssignmentSchema = Schema.Struct({
	subject: Schema.String,
	roleId: Schema.String,
	label: Schema.optional(Schema.String),
});

export type Assignment = typeof AssignmentSchema.Type;

export const AccessPolicySchema = Schema.Struct({
	/** Ordered, highest priority first. */
	roles: Schema.Array(RoleSchema),
	/** The role for a speaker who is neither a member nor matched by an assignment. */
	defaultRoleId: Schema.String,
	members: Schema.Array(MemberSchema),
	assignments: Schema.Array(AssignmentSchema),
	/** Rules for one conversation, layered after the speaker's role. Keyed by conversation id. */
	conversations: Schema.Record(Schema.String, RulesSchema),
	updatedAt: Schema.Finite,
});

export type AccessPolicy = typeof AccessPolicySchema.Type;

/**
 * The speaker of a turn and the rules they carry, as Hub freezes it.
 *
 * `rules` is already the role's rules followed by the conversation's rules;
 * the server config rules go in front and session grants after, at evaluation.
 */
export const PrincipalSchema = Schema.Struct({
	channel: Schema.String,
	/** The surface identity: a Discord user id, an E.164 number, or `trigger:<id>`. */
	authorId: Schema.String,
	name: Schema.String,
	/** The console user this identity is linked to, when it is. */
	userId: Schema.optional(Schema.String),
	/**
	 * The surface `authorId` belongs to. A speaker with no console user can
	 * still connect personal MCP accounts under this identity.
	 */
	identityKind: Schema.optional(IdentityKindSchema),
	roleId: Schema.String,
	rules: RulesSchema,
	updatedAt: Schema.Finite,
});

export type Principal = typeof PrincipalSchema.Type;

/** The identity of a speaker as the resolver sees it. */
export interface Speaker {
	/** The console user the speaker's identity is linked to, if any. */
	readonly userId?: string;
	/** `discord-role:<guildId>:<roleId>` subjects the speaker matches. */
	readonly subjects?: readonly string[];
}

// --- Built-in roles -----------------------------------------------------------

const OWNER: Role = {
	id: "owner",
	name: "Owner",
	description: "Everything, including the console.",
	builtin: true,
	rules: [{ action: "*", resource: "*", effect: "allow" }],
};

const MEMBER: Role = {
	id: "member",
	name: "Member",
	description: "Conversation and workspace work. The shell and other conversations ask first.",
	builtin: true,
	rules: [
		{ action: "*", resource: "*", effect: "allow" },
		{ action: "bash", resource: "*", effect: "ask" },
		{ action: ERYN_ACTIONS.crossChannel, resource: "*", effect: "ask" },
		{ action: ERYN_ACTIONS.admin, resource: "*", effect: "deny" },
	],
};

const GUEST: Role = {
	id: "guest",
	name: "Guest",
	description: "May talk to the agent and nothing else.",
	builtin: true,
	rules: [
		{ action: "*", resource: "*", effect: "deny" },
		{ action: ERYN_ACTIONS.invoke, resource: "*", effect: "allow" },
		{ action: "eryn_send_message", resource: "*", effect: "allow" },
		{ action: "eryn_read_history", resource: "*", effect: "allow" },
		{ action: "eryn_current_channel", resource: "*", effect: "allow" },
	],
};

const BLOCKED: Role = {
	id: "blocked",
	name: "Blocked",
	description: "Ignored by the agent.",
	builtin: true,
	rules: [{ action: "*", resource: "*", effect: "deny" }],
};

export function builtinRoles(): Role[] {
	return [OWNER, MEMBER, GUEST, BLOCKED];
}

/** A server's first policy: the owner is a member with the owner role, everyone else is blocked. */
export function defaultPolicy(owner?: { readonly userId: string; readonly email: string }): AccessPolicy {
	return {
		roles: builtinRoles(),
		defaultRoleId: BLOCKED.id,
		members: owner ? [{ userId: owner.userId, email: owner.email, roleId: OWNER.id, addedAt: Date.now() }] : [],
		assignments: [],
		conversations: {},
		updatedAt: Date.now(),
	};
}

/** A role by id, falling back to the blocked role so an unknown id never grants anything. */
export function roleFor(policy: AccessPolicy, id: string): Role {
	return policy.roles.find((role) => role.id === id) ?? BLOCKED;
}

/**
 * The role a speaker resolves to.
 *
 * A member's role wins. Otherwise the highest-priority role among the
 * speaker's assignments, otherwise the default. There is no merging: a person
 * has exactly one role, like a Discord role hierarchy.
 */
export function resolveRole(policy: AccessPolicy, speaker: Speaker): Role {
	const member = speaker.userId ? policy.members.find((entry) => entry.userId === speaker.userId) : undefined;

	if (member) return roleFor(policy, member.roleId);

	const subjects = new Set(speaker.subjects ?? []);
	const assigned = new Set(policy.assignments.filter((entry) => subjects.has(entry.subject)).map((entry) => entry.roleId));
	const best = policy.roles.find((role) => assigned.has(role.id));

	return best ?? roleFor(policy, policy.defaultRoleId);
}

/** The rules a speaker carries in one conversation: their role, then the conversation's rules. */
export function speakerRules(policy: AccessPolicy, role: Role, channel: string): Rule[] {
	return [...role.rules, ...(policy.conversations[channel] ?? [])];
}

// --- Evaluation ---------------------------------------------------------------

/**
 * Evaluate layered rules for one action, last match winning, with OpenCode's
 * own wildcard semantics. No match at all is `deny`: Eryn's default is closed.
 */
export function evaluate(
	layers: ReadonlyArray<ReadonlyArray<Rule>>,
	action: string,
	resources: ReadonlyArray<string> = ["*"],
): Effect {
	const rules: Rule[] = [{ action: "*", resource: "*", effect: "deny" }, ...layers.flat()];
	const policy = PermissionPolicy.fromRules(rules);

	return PermissionPolicy.evaluateAll(policy, action, resources.length ? resources : ["*"]);
}

/** The stricter of two effects. Deny beats ask beats allow. */
export function stricter(a: Effect, b: Effect): Effect {
	if (a === "deny" || b === "deny") return "deny";
	if (a === "ask" || b === "ask") return "ask";

	return "allow";
}

/** Whether rules let a speaker start a turn in a conversation. `ask` is not enough. */
export function mayInvoke(rules: ReadonlyArray<Rule>, channel: string): boolean {
	return evaluate([rules], ERYN_ACTIONS.invoke, [channel]) === "allow";
}

/** Whether rules let a console user configure the server. */
export function mayAdmin(rules: ReadonlyArray<Rule>): boolean {
	return evaluate([rules], ERYN_ACTIONS.admin, ["*"]) === "allow";
}

/** The rule an `always` approval adds for the rest of a session. */
export function grantRule(action: string): Rule {
	return { action, resource: "*", effect: "allow" };
}