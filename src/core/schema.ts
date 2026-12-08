/**
 * The records every part of Eryn shares.
 *
 * A record is parsed when it is read from storage and when it crosses an
 * internal route, so an old or malformed value fails at the boundary instead of
 * becoming a runtime surprise deep inside an agent turn.
 */

import { Schema } from "effect";

// --- Identity -----------------------------------------------------------------

/** A user account. The email is the login identity and the id never changes. */
export const UserSchema = Schema.Struct({
	id: Schema.String,
	email: Schema.String,
	createdAt: Schema.Finite,
	updatedAt: Schema.Finite,
});

export type User = typeof UserSchema.Type;

/** One browser session. The cookie carries the id; this record is the proof. */
export const AuthSessionSchema = Schema.Struct({
	id: Schema.String,
	userId: Schema.String,
	createdAt: Schema.Finite,
	expiresAt: Schema.Finite,
	userAgent: Schema.optional(Schema.String),
});

export type AuthSession = typeof AuthSessionSchema.Type;

/** A login code that has been sent but not used. Only its hash is stored. */
export const LoginCodeSchema = Schema.Struct({
	email: Schema.String,
	hash: Schema.String,
	expiresAt: Schema.Finite,
	attempts: Schema.Finite,
	createdAt: Schema.Finite,
});

export type LoginCode = typeof LoginCodeSchema.Type;

/** One Eryn server: the unit a person configures and an agent runs in. */
export const ServerRefSchema = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	ownerId: Schema.String,
	createdAt: Schema.Finite,
	updatedAt: Schema.Finite,
});

export type ServerRef = typeof ServerRefSchema.Type;

// --- Messaging ----------------------------------------------------------------

export const ProviderKindSchema = Schema.Literals(["discord", "imessage"]);

export type ProviderKind = typeof ProviderKindSchema.Type;

/** A file or image a message carried. */
export const AttachmentSchema = Schema.Struct({
	url: Schema.String,
	name: Schema.optional(Schema.String),
	contentType: Schema.optional(Schema.String),
	size: Schema.optional(Schema.Finite),
});

export type Attachment = typeof AttachmentSchema.Type;

/** The person or bot that sent a message. */
export const AuthorSchema = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	handle: Schema.optional(Schema.String),
	bot: Schema.optional(Schema.Boolean),
	/** Discord role ids, used to resolve the speaker's policy. */
	roles: Schema.optional(Schema.Array(Schema.String)),
});

export type Author = typeof AuthorSchema.Type;

/**
 * A conversation with a messaging surface, as Hub binds it.
 *
 * This is the one record of a conversation. `externalId` is whatever the
 * provider addresses messages with: a Discord channel or thread id, or an
 * E.164 phone number or group id for iMessage. The Server keeps only its
 * OpenCode session for it, keyed by the same id.
 */
export const ChannelBindingSchema = Schema.Struct({
	provider: ProviderKindSchema,
	/** The messaging connection that owns this conversation, when known. */
	connectionId: Schema.optional(Schema.String),
	externalId: Schema.String,
	name: Schema.optional(Schema.String),
	/** How the binding was made. */
	source: Schema.Literals(["manual", "thread", "mention"]),
	enabled: Schema.Boolean,
	createdAt: Schema.Finite,
});

export type ChannelBinding = typeof ChannelBindingSchema.Type;

/** A normalised inbound message, whatever surface it arrived on. */
export const InboundMessageSchema = Schema.Struct({
	id: Schema.String,
	provider: ProviderKindSchema,
	/** The messaging connection that received this message. */
	connectionId: Schema.optional(Schema.String),
	/** The Discord guild, for routing a message that predates connection ids. */
	guildId: Schema.optional(Schema.String),
	/** The binding's external id: channel, thread, or phone number. */
	channel: Schema.String,
	/** The thread inside the channel, when the surface has threads. */
	thread: Schema.optional(Schema.String),
	author: AuthorSchema,
	text: Schema.String,
	attachments: Schema.Array(AttachmentSchema),
	mentions: Schema.Array(AuthorSchema),
	replyTo: Schema.optional(Schema.String),
	createdAt: Schema.Finite,
	/** Whether the bot itself sent it, so it is not fed back to the agent. */
	outbound: Schema.optional(Schema.Boolean),
	/** Whether the message names the agent, so an unbound channel may open. */
	addressed: Schema.optional(Schema.Boolean),
	/** A display name for the channel, used when a binding is created. */
	channelName: Schema.optional(Schema.String),
});

export type InboundMessage = typeof InboundMessageSchema.Type;

// --- Messaging configuration --------------------------------------------------

/** Discord: the guild this Eryn server is bound to. */
export const DiscordConfigSchema = Schema.Struct({
	kind: Schema.Literal("discord"),
	guildId: Schema.String,
	guildName: Schema.optional(Schema.String),
});

/** iMessage through SendBlue. */
export const SendBlueConfigSchema = Schema.Struct({
	kind: Schema.Literal("imessage"),
	apiKeyId: Schema.String,
	apiSecret: Schema.String,
	fromNumber: Schema.String,
	/** The one number that speaks with the owner's authority. */
	ownerNumber: Schema.optional(Schema.String),
});

export const MessagingConfigSchema = Schema.Union([DiscordConfigSchema, SendBlueConfigSchema]);

export type MessagingConfig = typeof MessagingConfigSchema.Type;

/** One Discord guild connected to a server. A server may have many. */
export const DiscordConnectionSchema = Schema.Struct({
	kind: Schema.Literal("discord"),
	id: Schema.String,
	name: Schema.String,
	guildId: Schema.String,
	guildName: Schema.optional(Schema.String),
	/** The Discord user who authorized the bot for this guild. */
	ownerDiscordId: Schema.String,
	createdAt: Schema.Finite,
	updatedAt: Schema.Finite,
});

/** One SendBlue account/number connected to a server. A server may have many. */
export const SendBlueConnectionSchema = Schema.Struct({
	kind: Schema.Literal("imessage"),
	id: Schema.String,
	name: Schema.String,
	apiKeyId: Schema.String,
	apiSecret: Schema.String,
	fromNumber: Schema.String,
	ownerNumber: Schema.optional(Schema.String),
	webhookToken: Schema.String,
	createdAt: Schema.Finite,
	updatedAt: Schema.Finite,
});

export const MessagingConnectionSchema = Schema.Union([DiscordConnectionSchema, SendBlueConnectionSchema]);

export type MessagingConnection = typeof MessagingConnectionSchema.Type;

// --- Server settings ----------------------------------------------------------

/** What a server has configured, without secrets. */
export const ServerSettingsSchema = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	ownerId: Schema.String,
	model: Schema.String,
	createdAt: Schema.Finite,
	updatedAt: Schema.Finite,
});

export type ServerSettings = typeof ServerSettingsSchema.Type;

/** One inference credential a server has connected. */
export const ProviderConnectionSchema = Schema.Struct({
	integrationID: Schema.String,
	method: Schema.String,
	key: Schema.String,
});

export type ProviderConnection = typeof ProviderConnectionSchema.Type;

/** One tool an MCP server offers, as the last probe described it. */
export const McpToolSchema = Schema.Struct({
	name: Schema.String,
	title: Schema.optional(Schema.String),
	description: Schema.optional(Schema.String),
	readOnly: Schema.optional(Schema.Boolean),
	destructive: Schema.optional(Schema.Boolean),
});

export type McpTool = typeof McpToolSchema.Type;

/** How a link authenticates: automatic discovery, OAuth, a static token, or none. */
export const McpAuthSchema = Schema.Literals(["automatic", "oauth", "token", "none"]);

export type McpAuth = typeof McpAuthSchema.Type;

/** One MCP server a server has linked. */
export const McpLinkSchema = Schema.Struct({
	id: Schema.String,
	/** The slug the agent prefixes this server's tools with. */
	name: Schema.String,
	/** The name people see in the console. */
	title: Schema.optional(Schema.String),
	description: Schema.optional(Schema.String),
	url: Schema.String,
	/** The scope an OAuth sign-in requested, kept so a reconnect can ask again. */
	scope: Schema.optional(Schema.String),
	/** Whether the host should load this server. Defaults to true. */
	enabled: Schema.optional(Schema.Boolean),
	/** How the link authenticates, for display and for editing. */
	auth: Schema.optional(McpAuthSchema),
	/** The header a static token travels in. Defaults to Authorization. */
	header: Schema.optional(Schema.String),
	/** What comes before the token in that header. Defaults to "Bearer ". */
	prefix: Schema.optional(Schema.String),
	/** A catalogue entry this link was added from, when it was. */
	catalogueId: Schema.optional(Schema.String),
	source: Schema.optional(Schema.Literals(["manual", "catalogue"])),
	/** The tools the last successful probe listed. */
	tools: Schema.optional(Schema.Array(McpToolSchema)),
	checkedAt: Schema.optional(Schema.Finite),
	elicitation: Schema.optional(Schema.Literals(["off", "chat", "browser", "agent"])),
	token: Schema.optional(Schema.String),
	oauth: Schema.optional(
		Schema.Struct({
			refreshToken: Schema.optional(Schema.String),
			clientId: Schema.String,
			clientSecret: Schema.optional(Schema.String),
			tokenEndpoint: Schema.String,
			expiresAt: Schema.Finite,
			scope: Schema.optional(Schema.String),
			resource: Schema.optional(Schema.String),
		}),
	),
	createdAt: Schema.Finite,
});

export type McpLink = typeof McpLinkSchema.Type;

/** A link without its secrets. */
export const PublicLinkSchema = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	title: Schema.optional(Schema.String),
	description: Schema.optional(Schema.String),
	url: Schema.String,
	enabled: Schema.optional(Schema.Boolean),
	auth: Schema.optional(McpAuthSchema),
	/** What the link actually holds: an OAuth token, a static token, or nothing. */
	credential: Schema.optional(Schema.Literals(["oauth", "token", "none"])),
	header: Schema.optional(Schema.String),
	prefix: Schema.optional(Schema.String),
	/** The scope the OAuth sign-in requested or was granted. */
	scope: Schema.optional(Schema.String),
	catalogueId: Schema.optional(Schema.String),
	source: Schema.optional(Schema.Literals(["manual", "catalogue"])),
	tools: Schema.optional(Schema.Array(McpToolSchema)),
	checkedAt: Schema.optional(Schema.Finite),
	elicitation: Schema.optional(Schema.Literals(["off", "chat", "browser", "agent"])),
	createdAt: Schema.Finite,
});

export type PublicLink = typeof PublicLinkSchema.Type;
