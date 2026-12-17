/**
 * Whose credential a personal MCP call uses.
 *
 * A personal credential is stored under a subject. A console user's subject is
 * their user id. Someone who has only ever talked to Eryn from Discord or
 * iMessage has no account, so their subject is the messaging identity itself:
 * they can connect an account from the chat without signing up first.
 *
 * When that person later links the identity to a console account, the
 * credential is still found through the identity and moved to the account on
 * its next use, so nobody has to connect twice.
 */

import type { IdentityKind } from "../core/schema.ts";

const PREFIX = "identity:";

/** The subject for a messaging identity with no console account. */
export function identitySubject(kind: IdentityKind, externalId: string): string {
	return PREFIX + kind + ":" + externalId;
}

/** Whether a subject is a messaging identity rather than a console user. */
export function isIdentitySubject(subject: string): boolean {
	return subject.startsWith(PREFIX);
}

/** The speaker behind a turn, as far as a personal call needs to know it. */
export interface SubjectSource {
	readonly userId?: string;
	readonly authorId?: string;
	readonly identityKind?: IdentityKind;
}

/**
 * Every subject a speaker's credential may be stored under, preferred first.
 *
 * A console user comes first, so a new credential lands on the account. The
 * identity follows, so one connected before the account existed still works.
 */
export function speakerSubjects(speaker: SubjectSource): string[] {
	const subjects: string[] = [];

	if (speaker.userId) subjects.push(speaker.userId);
	if (speaker.identityKind && speaker.authorId) subjects.push(identitySubject(speaker.identityKind, speaker.authorId));

	return subjects;
}