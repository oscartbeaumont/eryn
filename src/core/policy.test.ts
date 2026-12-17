import assert from "node:assert/strict";
import { test } from "node:test";

import {
	connectionFallbackRole,
	defaultPolicy,
	evaluate,
	grantRule,
	mayAdmin,
	mayInvoke,
	resolveDiscordRole,
	resolveImessageRole,
	resolveMemberRole,
	resolvePersonalRole,
	roleFor,
	speakerRules,
	stricter,
} from "./policy.ts";
import type { AccessPolicy, Role } from "./policy.ts";
import { asDiscordRoleId, asRoleId } from "./schema.ts";

/** A policy with the built-in roles and the given owner, so tests can layer on it. */
function policyFor(ownerUserId?: string): AccessPolicy {
	return ownerUserId === undefined
		? defaultPolicy()
		: defaultPolicy({ userId: ownerUserId, email: ownerUserId + "@example.com" });
}

function builtin(policy: AccessPolicy, id: string): Role {
	const found = policy.roles.find((role) => role.id === asRoleId(id));

	assert.ok(found, "the built-in roles include " + id);

	return found;
}

test("the built-in roles carry the effects the product describes", () => {
	const policy = policyFor();
	const owner = builtin(policy, "owner");
	const member = builtin(policy, "member");
	const guest = builtin(policy, "guest");
	const blocked = builtin(policy, "blocked");

	assert.equal(mayInvoke(owner.rules, "c1"), true);
	assert.equal(mayAdmin(owner.rules), true);

	assert.equal(mayInvoke(member.rules, "c1"), true);
	assert.equal(mayAdmin(member.rules), false);
	assert.equal(evaluate([member.rules], "bash", ["ls"]), "ask");
	assert.equal(evaluate([member.rules], "send_message", ["c1"]), "allow");

	// A guest may talk to the agent and nothing else.
	assert.equal(mayInvoke(guest.rules, "c1"), true);
	assert.equal(mayAdmin(guest.rules), false);
	assert.equal(evaluate([guest.rules], "read", ["/workspace/secret"]), "deny");
	assert.equal(evaluate([guest.rules], "eryn_send_message", ["c1"]), "allow");

	assert.equal(mayInvoke(blocked.rules, "c1"), false);
	assert.equal(mayAdmin(blocked.rules), false);
	assert.equal(evaluate([blocked.rules], "eryn_send_message", ["c1"]), "deny");
});

test("a fresh policy only speaks for its owner", () => {
	const policy = policyFor("u-owner");

	assert.equal(policy.defaultRoleId, asRoleId("blocked"));
	assert.equal(resolveMemberRole(policy, "u-owner").id, asRoleId("owner"));
	assert.equal(resolveMemberRole(policy, "u-stranger").id, asRoleId("blocked"));
	assert.equal(connectionFallbackRole(policy).id, asRoleId("blocked"));
});

test("a member outranks a Discord role mapping, which outranks the connection fallback", () => {
	const base = policyFor("u-owner");
	const policy: AccessPolicy = {
		...base,
		members: [
			...base.members,
			{ userId: "u-member", email: "member@example.com", roleId: asRoleId("guest"), addedAt: Date.now() },
		],
	};
	const access = {
		kind: "discord" as const,
		fallbackRoleId: asRoleId("blocked"),
		roleMappings: [
			{ discordRoleId: asDiscordRoleId("r-member"), roleId: asRoleId("member") },
			{ discordRoleId: asDiscordRoleId("r-guest"), roleId: asRoleId("guest") },
		],
	};

	// Membership wins even though the speaker also matches a mapping.
	assert.equal(
		resolveDiscordRole(policy, access, {
			userId: "u-member",
			discordRoleIds: [asDiscordRoleId("r-member")],
		}).id,
		asRoleId("guest"),
	);

	// The highest-priority matching mapping wins: roles order is owner, member, guest, blocked.
	assert.equal(
		resolveDiscordRole(policy, access, {
			discordRoleIds: [asDiscordRoleId("r-guest"), asDiscordRoleId("r-member")],
		}).id,
		asRoleId("member"),
	);

	// Someone with an unmatched role falls through to the connection fallback.
	assert.equal(
		resolveDiscordRole(policy, access, { discordRoleIds: [asDiscordRoleId("r-unknown")] }).id,
		asRoleId("blocked"),
	);
});

test("the connection fallback applies to @everyone and overrides the server default", () => {
	const base = policyFor("u-owner");
	const policy: AccessPolicy = { ...base, defaultRoleId: asRoleId("guest") };
	const access = { kind: "discord" as const, fallbackRoleId: asRoleId("member"), roleMappings: [] };

	assert.equal(resolveDiscordRole(policy, access, { discordRoleIds: [] }).id, asRoleId("member"));
	assert.equal(
		resolveDiscordRole(policy, access, { discordRoleIds: [asDiscordRoleId("r-unknown")] }).id,
		asRoleId("member"),
	);
	assert.equal(
		resolveImessageRole(policy, { kind: "imessage", fallbackRoleId: asRoleId("blocked") }, {}).id,
		asRoleId("blocked"),
	);
	assert.equal(resolveImessageRole(policy, { kind: "imessage" }, {}).id, asRoleId("guest"));
	assert.equal(resolvePersonalRole(policy, { userId: "u-owner" }).id, asRoleId("owner"));
	assert.equal(resolvePersonalRole(policy, { userId: "u-stranger" }).id, asRoleId("guest"));
});

test("an unknown role id grants nothing", () => {
	const base = policyFor("u-owner");
	const policy: AccessPolicy = {
		...base,
		members: [
			...base.members,
			{ userId: "u-ghost", email: "ghost@example.com", roleId: asRoleId("deleted-role"), addedAt: Date.now() },
		],
	};

	assert.equal(resolveMemberRole(policy, "u-ghost").id, asRoleId("blocked"));
	assert.equal(roleFor(policy, asRoleId("deleted-role")).id, asRoleId("blocked"));
	assert.equal(mayInvoke(roleFor(policy, asRoleId("deleted-role")).rules, "c1"), false);
});

test("conversation rules layer after the member's role", () => {
	const policy = policyFor();
	const member = builtin(policy, "member");
	const c1 = [{ action: "bash", resource: "*", effect: "deny" }] as const;
	const c2 = [{ action: "bash", resource: "git *", effect: "allow" }] as const;

	assert.equal(evaluate([speakerRules(member, c1)], "bash", ["ls"]), "deny");
	assert.equal(evaluate([speakerRules(member, c2)], "bash", ["git status"]), "allow");
	// The member's own ask survives in a conversation with no override.
	assert.equal(evaluate([speakerRules(member)], "bash", ["ls"]), "ask");
	// A conversation cannot take away the ability to start a turn unless it says so.
	assert.equal(mayInvoke(speakerRules(member, c1), "c1"), true);
});

test("a wildcard action targets every tool of one MCP server", () => {
	const linear: Role = {
		id: asRoleId("linear"),
		name: "Linear",
		rules: [
			{ action: "*", resource: "*", effect: "deny" },
			{ action: "linear_*", resource: "*", effect: "allow" },
		],
	};

	assert.equal(evaluate([linear.rules], "linear_create_issue", ["*"]), "allow");
	assert.equal(evaluate([linear.rules], "linear_list_teams", ["*"]), "allow");
	assert.equal(evaluate([linear.rules], "github_create_issue", ["*"]), "deny");
});

test("bash patterns allow git and ask for everything else", () => {
	const shell: Role = {
		id: asRoleId("shell"),
		name: "Shell",
		// Last match wins, so the specific allow follows the general ask.
		rules: [
			{ action: "*", resource: "*", effect: "deny" },
			{ action: "bash", resource: "*", effect: "ask" },
			{ action: "bash", resource: "git *", effect: "allow" },
		],
	};

	assert.equal(evaluate([shell.rules], "bash", ["git status"]), "allow");
	assert.equal(evaluate([shell.rules], "bash", ["rm -rf /"]), "ask");
	assert.equal(evaluate([shell.rules], "write", ["/workspace/file"]), "deny");

	// Several resources settle on the strictest effect: one command needing
	// approval makes the whole call ask.
	assert.equal(evaluate([shell.rules], "bash", ["git status", "rm -rf /"]), "ask");
	assert.equal(stricter("allow", "ask"), "ask");
	assert.equal(stricter("ask", "deny"), "deny");
});

test("an always approval lifts a deny for the rest of the session", () => {
	const blockedBash: Role = {
		id: asRoleId("no-shell"),
		name: "No shell",
		rules: [
			{ action: "*", resource: "*", effect: "allow" },
			{ action: "bash", resource: "*", effect: "deny" },
		],
	};

	assert.equal(evaluate([blockedBash.rules], "bash", ["ls"]), "deny");
	assert.equal(evaluate([blockedBash.rules, [grantRule("bash")]], "bash", ["ls"]), "allow");
	// A grant is for one action, not a blanket permission.
	assert.equal(evaluate([blockedBash.rules, [grantRule("edit")]], "bash", ["ls"]), "deny");
});
