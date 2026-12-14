/** Helpers shared by the members and roles sections: rule editors, role options, and admin checks. */

import type { AccessPolicy, Effect, Rule } from "../../core/policy.ts";
import { botError } from "../../errors.ts";
import { field } from "../../platform/clients.ts";
import type { ServerAccess } from "../../server/do.ts";
import { badge } from "../components.ts";
import { escapeHtml, h, raw } from "../markup.ts";
import type { Markup } from "../markup.ts";
import { option } from "../pages.ts";

/** A rule's effect as a label, with the tone that makes it readable at a glance. */
export function effectBadge(effect: Effect): Markup {
	if (effect === "allow") return badge("Allow", "success");
	if (effect === "ask") return badge("Ask", "warning");

	return badge("Deny", "destructive");
}

/** Editable rule rows. The last two are blank so a new rule needs no JavaScript. */
export function ruleEditor(rules: readonly Rule[] = [], describedBy?: string): Markup {
	const rows: ReadonlyArray<Rule | undefined> = [...rules, undefined, undefined];
	const described = describedBy ? raw(' aria-describedby="' + escapeHtml(describedBy) + '"') : "";

	return h`<div class="stack-sm">${rows.map(
		(rule, index) =>
			h`<div class="grid-3"><input class="input" name="action-${index}" value="${rule?.action ?? ""}" placeholder="Action, e.g. read" aria-label="Action" autocomplete="off" spellcheck="false"${described}><input class="input" name="resource-${index}" value="${rule?.resource ?? "*"}" placeholder="Resource, e.g. *" aria-label="Resource" autocomplete="off" spellcheck="false"${described}><select class="select" name="effect-${index}" aria-label="Effect"${described}>${option("allow", "Allow", (rule?.effect ?? "allow") === "allow")}${option("ask", "Ask", rule?.effect === "ask")}${option("deny", "Deny", rule?.effect === "deny")}</select></div>`,
	)}</div>`;
}

/** Rules as a read-only list, for people who cannot change them. */
export function ruleList(rules: readonly Rule[]): Markup {
	if (rules.length === 0) {
		return h`<div class="panel-body"><p class="hint">No rules, so everything is denied.</p></div>`;
	}

	return h`<div class="rows">${rules.map(
		(rule) =>
			h`<div class="row"><div class="row-main"><div class="row-title"><span class="mono truncate">${rule.action}</span></div><div class="row-sub"><span class="mono">${rule.resource}</span></div></div><div class="row-actions">${effectBadge(rule.effect)}</div></div>`,
	)}</div>`;
}

/** Every rule row in a posted form, in the order the rows appear. */
export function rulesOf(fields: Record<string, string>): Rule[] {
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
export function slugId(name: string, taken: ReadonlySet<string>): string {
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
export function roleOptions(policy: AccessPolicy, selected: string): Markup {
	return h`${policy.roles.map((role) => option(role.id, role.name, role.id === selected))}`;
}

/** Access is an admin concern; the router enforces this too. */
export function requireAdmin(access: ServerAccess): void {
	if (!access.admin) throw botError("Only an admin can change access.");
}
