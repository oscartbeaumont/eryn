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
 * The server policy holds only things shared by every surface: roles, members,
 * and the default role. How a surface maps its people to a role lives on the
 * connection record, and a conversation's rule overrides live on its binding.
 */

import { PermissionPolicy } from "@opencode/core/permission/policy";
import { Schema } from "effect";

import { IdentityKindSchema, RoleIdSchema, RulesSchema, asRoleId } from "./schema.ts";
import type {
	DiscordRoleId,
	Effect,
	MessagingConnection,
	RoleId,
	Rule,
} from "./schema.ts";

export { EffectSchema, RuleSchema, RulesSchema } from "./schema.ts";
export type { Effect, Rule, DiscordRoleMapping } from "./schema.ts";

/** The actions Eryn evaluates in addition to OpenCode's tool actions. */
export const ERYN_ACTIONS = {
	invoke: "eryn.invoke",
	crossChannel: "eryn.cross_channel",
	admin: "eryn.admin",
} as const;

// --- Roles, members -----------------------------------------------------------

/** A named rule list. Roles are ordered: the first in the list has the highest priority. */
export const RoleSchema = Schema.Struct({
	id: RoleIdSchema,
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
	roleId: RoleIdSchema,
	addedAt: Schema.Finite,
});

export type Member = typeof MemberSchema.Type;

export const AccessPolicySchema = Schema.Struct({
	/** Ordered, highest priority first. */
	roles: Schema.Array(RoleSchema),
	/** The role for a speaker who is neither a member nor matched by a connection's own access rules. */
	defaultRoleId: RoleIdSchema,
	members: Schema.Array(MemberSchema),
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
	roleId: RoleIdSchema,
	rules: RulesSchema,
	updatedAt: Schema.Finite,
});

export type Principal = typeof PrincipalSchema.Type;

// --- Built-in roles -----------------------------------------------------------

const BUILTIN_IDS = {
	owner: asRoleId("owner"),
	member: asRoleId("member"),
	guest: asRoleId("guest"),
	blocked: asRoleId("blocked"),
} as const satisfies Record<string, RoleId>;

const OWNER: Role = {
	id: BUILTIN_IDS.owner,
	name: "Owner",
	description: "Everything, including the console.",
	builtin: true,
	rules: [{ action: "*", resource: "*", effect: "allow" }],
};

const MEMBER: Role = {
	id: BUILTIN_IDS.member,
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
	id: BUILTIN_IDS.guest,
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
	id: BUILTIN_IDS.blocked,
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
		defaultRoleId: BUILTIN_IDS.blocked,
		members: owner ? [{ userId: owner.userId, email: owner.email, roleId: BUILTIN_IDS.owner, addedAt: Date.now() }] : [],
		updatedAt: Date.now(),
	};
}

/** A role by id, falling back to the blocked role so an unknown id never grants anything. */
export function roleFor(policy: AccessPolicy, id: RoleId): Role {
	return policy.roles.find((role) => role.id === id) ?? BLOCKED;
}

// --- Surface resolution -------------------------------------------------------

/** The member's own role, before any surface role mapping. */
function memberRole(policy: AccessPolicy, userId: string | undefined): Role | undefined {
	if (!userId) return undefined;

	const member = policy.members.find((entry) => entry.userId === userId);

	return member ? roleFor(policy, member.roleId) : undefined;
}

/** The server default role. */
export function defaultRole(policy: AccessPolicy): Role {
	return roleFor(policy, policy.defaultRoleId);
}

/** A shared connection's fallback role, or the server default when it does not set one. */
export function connectionFallbackRole(policy: AccessPolicy, fallbackRoleId?: RoleId): Role {
	return fallbackRoleId ? roleFor(policy, fallbackRoleId) : defaultRole(policy);
}

/** A console user with no surface role mapping: membership wins, then the server default. */
export function resolveMemberRole(policy: AccessPolicy, userId: string | undefined): Role {
	return memberRole(policy, userId) ?? defaultRole(policy);
}

/** The access fields a Discord connection owns. The kind tag stops another surface's record being passed here. */
export type DiscordAccess = Pick<
	Extract<MessagingConnection, { readonly kind: "discord" }>,
	"kind" | "fallbackRoleId" | "roleMappings"
>;

/** The access fields an iMessage connection owns. */
export type ImessageAccess = Pick<
	Extract<MessagingConnection, { readonly kind: "imessage" }>,
	"kind" | "fallbackRoleId"
>;

/** A shared Discord server: membership wins, then mapped Discord roles by role priority, then the connection fallback. */
export function resolveDiscordRole(
	policy: AccessPolicy,
	access: DiscordAccess,
	speaker: { readonly userId?: string; readonly discordRoleIds: readonly DiscordRoleId[] },
): Role {
	const member = memberRole(policy, speaker.userId);

	if (member) return member;

	const matched = new Set(
		(access.roleMappings ?? [])
			.filter((mapping) => speaker.discordRoleIds.includes(mapping.discordRoleId))
			.map((mapping) => mapping.roleId),
	);
	const best = policy.roles.find((role) => matched.has(role.id));

	return best ?? connectionFallbackRole(policy, access.fallbackRoleId);
}

/** A shared iMessage number: membership wins, then the connection fallback. */
export function resolveImessageRole(
	policy: AccessPolicy,
	access: ImessageAccess,
	speaker: { readonly userId?: string },
): Role {
	return memberRole(policy, speaker.userId) ?? connectionFallbackRole(policy, access.fallbackRoleId);
}

/** A personal connection belongs to one owner; their membership decides their role as everywhere else. */
export function resolvePersonalRole(policy: AccessPolicy, speaker: { readonly userId?: string }): Role {
	return resolveMemberRole(policy, speaker.userId);
}

/** The rules a speaker carries in one conversation: their role, then the conversation's overrides. */
export function speakerRules(role: Role, conversationRules?: readonly Rule[]): Rule[] {
	return [...role.rules, ...(conversationRules ?? [])];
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
