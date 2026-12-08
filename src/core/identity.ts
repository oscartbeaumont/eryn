/**
 * Who a messaging person is.
 *
 * A messaging surface names a speaker by a Discord user id or a phone number,
 * while the console knows people by account. This is the one normalisation both
 * sides use, so an identity written once is found again however the surface
 * happens to format it.
 */

import { Schema } from "effect";

import type { IdentityKind } from "./schema.ts";

/**
 * A phone number in the one form Eryn stores: `+` and digits.
 *
 * SendBlue reports numbers formatted for a person, and someone types their own
 * with spaces or dashes. Both are reduced here; a value without a plausible
 * subscriber length is not a number and has no normalised form.
 */
export function normaliseNumber(value: string): string | undefined {
	const digits = value.replaceAll(/\D/g, "");
	// An international dialling prefix means the same thing as a leading `+`.
	const national = digits.startsWith("00") ? digits.slice(2) : digits;

	// E.164 is at most fifteen digits, and fewer than seven names no real line.
	if (national.length < 7 || national.length > 15) return undefined;

	return "+" + national;
}

/**
 * Whether two phone numbers are the same, tolerating formatting differences and
 * one side missing its country code.
 */
export function sameNumber(left: string, right: string): boolean {
	const a = left.replaceAll(/\D/g, "");
	const b = right.replaceAll(/\D/g, "");
	const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];

	// Compare the subscriber part so "+1 555 010 4477" matches "5550104477".
	return shorter.length >= 7 && longer.endsWith(shorter);
}

/**
 * A messaging identity's external id in the form Eryn stores it.
 *
 * Discord user ids are opaque, so only whitespace is cleaned. A number has one
 * canonical spelling, and an input that is not one has no identity at all.
 */
export function normaliseIdentity(kind: IdentityKind, externalId: string): string | undefined {
	if (kind === "imessage") return normaliseNumber(externalId);
	const trimmed = externalId.trim();

	return trimmed === "" ? undefined : trimmed;
}

/**
 * A link code waiting for its number to text it back.
 *
 * The code itself is never stored: its hash is enough to check the text, and an
 * attempt counter bounds guessing. One number has at most one pending link.
 */
export const IdentityLinkSchema = Schema.Struct({
	number: Schema.String,
	userId: Schema.String,
	hash: Schema.String,
	expiresAt: Schema.Finite,
	attempts: Schema.Finite,
	createdAt: Schema.Finite,
});

export type IdentityLink = typeof IdentityLinkSchema.Type;
