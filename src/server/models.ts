/** Records the server object keeps beyond its shared schemas. */

import { Schema } from "effect";

import type { ProviderKind } from "../core/schema.ts";

/**
 * The agent's side of one conversation: its OpenCode session and the message
 * watch the agent created in it. Everything else about the conversation —
 * its surface, its name — is Hub's binding, keyed by the same id.
 */
export const ProjectSchema = Schema.Struct({
	channelId: Schema.String,
	sessionID: Schema.optional(Schema.String),
	automationID: Schema.optional(Schema.String),
});

export type Project = typeof ProjectSchema.Type;

/** A bound conversation joined with its project, as the agent works with it. */
export interface Conversation extends Project {
	readonly provider: ProviderKind;
	readonly name?: string;
}

/** A provider OAuth attempt that has started and not finished. */
export const PendingOAuthSchema = Schema.Struct({
	integrationID: Schema.String,
	attemptID: Schema.String,
	url: Schema.String,
	instructions: Schema.String,
	mode: Schema.Literals(["auto", "code"]),
	createdAt: Schema.Finite,
});

export type PendingOAuth = typeof PendingOAuthSchema.Type;
