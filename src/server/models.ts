/** Records the server object keeps beyond its shared schemas. */

import { Schema } from "effect";

import { ConnectionIdSchema, ConversationIdSchema } from "../core/schema.ts";
import type { ConnectionId, ProviderKind, Rule } from "../core/schema.ts";

/**
 * The agent's side of one conversation: its OpenCode session and the message
 * watch the agent created in it. Everything else about the conversation —
 * its surface, its name — is Hub's binding, keyed by the same id.
 */
export const ProjectSchema = Schema.Struct({
	channelId: ConversationIdSchema,
	sessionID: Schema.optional(Schema.String),
	automationID: Schema.optional(Schema.String),
});

export type Project = typeof ProjectSchema.Type;

/** A bound conversation joined with its project, as the agent works with it. */
export interface Conversation extends Project {
	readonly provider: ProviderKind;
	/** The messaging connection that owns this conversation, when known. */
	readonly connectionId?: ConnectionId;
	readonly name?: string;
	/** Rules layered after the speaker's role in this conversation. */
	readonly rules?: readonly Rule[];
}

/**
 * A URL that prompts one conversation from outside: an MCP endpoint for
 * another agent, or a webhook anything can POST to.
 */
export const McpTriggerSchema = Schema.Struct({
	id: ConnectionIdSchema,
	/** Absent on triggers made before webhooks existed, which are all MCP. */
	kind: Schema.optional(Schema.Literals(["mcp", "webhook"])),
	name: Schema.String,
	/** A webhook's URL secret. MCP triggers use a signed token instead. */
	secret: Schema.optional(Schema.String),
	/**
	 * The conversation whose session the trigger prompts. Absent on a webhook
	 * that creates a new conversation for each request.
	 */
	channelId: Schema.optional(ConversationIdSchema),
	/** The console user whose identity a trigger turn speaks as. */
	ownerUserId: Schema.String,
	createdAt: Schema.Finite,
});

export type McpTrigger = typeof McpTriggerSchema.Type;

/** A trigger as the console may show it: no secret is stored or returned. */
export type TriggerKind = NonNullable<McpTrigger["kind"]>;

export interface PublicTrigger extends Omit<McpTrigger, "secret"> {
	/** The conversation's current display name, when it still exists. */
	readonly channelName?: string;
	readonly url: string;
	/**
	 * The server's personal MCP servers and whether the trigger's owner has
	 * connected each one. A trigger runs as its owner and nobody can sign in
	 * mid-run, so these are connected in the console beforehand.
	 */
	readonly personalAccounts: readonly PersonalAccountStatus[];
}

/** One personal MCP server and whether one person has connected it. */
export interface PersonalAccountStatus {
	readonly linkId: string;
	readonly title: string;
	readonly connected: boolean;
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
	/** Credential ids that existed before this attempt, so the new one can be found. */
	credentialIDs: Schema.optional(Schema.Array(Schema.String)),
	/** Optional name for the connection this attempt will create. */
	label: Schema.optional(Schema.String),
	createdAt: Schema.Finite,
});

export type PendingOAuth = typeof PendingOAuthSchema.Type;
