import assert from "node:assert/strict";
import { test } from "node:test";

import {
	defaultPolicy,
	evaluate,
	grantRule,
	mayAdmin,
	mayInvoke,
	resolveRole,
	roleFor,
	speakerRules,
	stricter,
} from "./policy.ts";
import type { AccessPolicy, Role } from "./policy.ts";

/** A policy with the built-in roles and the given owner, so tests can layer on it. */
function policyFor(ownerUserId?: string): AccessPolicy {
	return ownerUserId === undefined
		? defaultPolicy()
		: defaultPolicy({ userId: ownerUserId, email: ownerUserId + "@example.com" });
}

function builtin(policy: AccessPolicy, id: string): Role {
	const found = policy.roles.find((role) => role.id === id);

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

	assert.equal(policy.defaultRoleId, "blocked");
	assert.equal(resolveRole(policy, { userId: "u-owner" }).id, "owner");
	assert.equal(resolveRole(policy, { userId: "u-stranger" }).id, "blocked");
	assert.equal(resolveRole(policy, { subjects: ["discord-role:g1:r1"] }).id, "blocked");
});

test("a member outranks a Discord role assignment, which outranks the default", () => {
	const base = policyFor("u-owner");
	const policy: AccessPolicy = {
		...base,
		members: [
			...base.members,
			{ userId: "u-member", email: "member@example.com", roleId: "guest", addedAt: Date.now() },
		],
		assignments: [
			{ subject: "discord-role:g1:r-member", roleId: "member" },
			{ subject: "discord-role:g1:r-guest", roleId: "guest" },
		],
	};

	// Membership wins even though the speaker also matches an assignment.
	assert.equal(
		resolveRole(policy, { userId: "u-member", subjects: ["discord-role:g1:r-member"] }).id,
		"guest",
	);

	// The highest-priority matching assignment wins: roles order is owner, member, guest, blocked.
	assert.equal(
		resolveRole(policy, { subjects: ["discord-role:g1:r-guest", "discord-role:g1:r-member"] }).id,
		"member",
	);

	// Someone with an unassigned role falls through to the default.
	assert.equal(resolveRole(policy, { subjects: ["discord-role:g1:r-unknown"] }).id, "blocked");
});

test("the @everyone assignment applies to every guild member", () => {
	const base = policyFor("u-owner");
	const policy: AccessPolicy = {
		...base,
		assignments: [{ subject: "discord-role:g1:g1", roleId: "guest", label: "@everyone" }],
	};

	assert.equal(resolveRole(policy, { subjects: ["discord-role:g1:g1"] }).id, "guest");
	assert.equal(
		resolveRole(policy, { subjects: ["discord-role:g1:g1", "discord-role:g1:r-unknown"] }).id,
		"guest",
	);
	assert.equal(resolveRole(policy, { subjects: ["discord-role:g2:g2"] }).id, "blocked");
});

test("an unknown role id grants nothing", () => {
	const base = policyFor("u-owner");
	const policy: AccessPolicy = {
		...base,
		members: [
			...base.members,
			{ userId: "u-ghost", email: "ghost@example.com", roleId: "deleted-role", addedAt: Date.now() },
		],
	};

	assert.equal(resolveRole(policy, { userId: "u-ghost" }).id, "blocked");
	assert.equal(roleFor(policy, "deleted-role").id, "blocked");
	assert.equal(mayInvoke(roleFor(policy, "deleted-role").rules, "c1"), false);
});

test("a conversation's rules layer after the member's role", () => {
	const policy: AccessPolicy = {
		...policyFor(),
		conversations: {
			c1: [{ action: "bash", resource: "*", effect: "deny" }],
			c2: [{ action: "bash", resource: "git *", effect: "allow" }],
		},
	};
	const member = builtin(policy, "member");

	assert.equal(evaluate([speakerRules(policy, member, "c1")], "bash", ["ls"]), "deny");
	assert.equal(evaluate([speakerRules(policy, member, "c2")], "bash", ["git status"]), "allow");
	// The member's own ask survives in a conversation with no override.
	assert.equal(evaluate([speakerRules(policy, member, "c3")], "bash", ["ls"]), "ask");
	// A conversation cannot take away the ability to start a turn unless it says so.
	assert.equal(mayInvoke(speakerRules(policy, member, "c1"), "c1"), true);
});

test("a wildcard action targets every tool of one MCP server", () => {
	const linear: Role = {
		id: "linear",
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
		id: "shell",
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
		id: "no-shell",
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
