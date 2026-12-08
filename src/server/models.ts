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
	/** The messaging connection that owns this conversation, when known. */
	readonly connectionId?: string;
	readonly name?: string;
}

/** An MCP endpoint that prompts one conversation from another agent. */
export const McpTriggerSchema = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	/** The conversation whose session the trigger prompts. */
	channelId: Schema.String,
	/** The console user whose identity a trigger turn speaks as. */
	ownerUserId: Schema.String,
	createdAt: Schema.Finite,
});

export type McpTrigger = typeof McpTriggerSchema.Type;

/** A trigger as the console may show it: no secret is stored or returned. */
export interface PublicTrigger extends McpTrigger {
	/** The conversation's current display name, when it still exists. */
	readonly channelName?: string;
	readonly url: string;
}

export interface TriggerPromptResult {
	readonly channelId: string;
	readonly sessionID: string;
	readonly status: "completed" | "running";
	readonly text?: string;
}

export interface TriggerReadResult {
	readonly channelId: string;
	readonly status: "completed" | "running";
	readonly text?: string;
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
