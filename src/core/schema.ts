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

/** A surface a person can prove they own and link to their console account. */
export const IdentityKindSchema = Schema.Literals(["discord", "imessage"]);

export type IdentityKind = typeof IdentityKindSchema.Type;

/**
 * A messaging identity linked to a console user.
 *
 * Linking is how a chat speaker becomes a person Eryn knows: their role comes
 * from server membership, and personal connections use their credentials. An
 * identity belongs to at most one user. Discord is proven with Discord OAuth;
 * an iMessage number is proven by texting a code to an Eryn number.
 */
export const IdentitySchema = Schema.Struct({
	kind: IdentityKindSchema,
	/** A Discord user id, or an E.164 phone number. */
	externalId: Schema.String,
	userId: Schema.String,
	/** A Discord username or the number, for display. */
	label: Schema.optional(Schema.String),
	linkedAt: Schema.Finite,
});

export type Identity = typeof IdentitySchema.Type;

/**
 * Whether a connection serves everyone or one person.
 *
 * A `shared` connection belongs to the server: its credential is used for
 * every turn, and the access policy decides who may use it. A `personal`
 * connection belongs to one console user: a messaging connection only answers
 * that user's linked identities, and a personal MCP server uses each speaker's
 * own credential.
 */
export const ConnectionScopeSchema = Schema.Literals(["shared", "personal"]);

export type ConnectionScope = typeof ConnectionScopeSchema.Type;

// --- Access primitives --------------------------------------------------------

/** Branded ids for the access and connection model, so one kind of id cannot stand in for another. */
export const ConnectionIdSchema = Schema.String.pipe(Schema.brand("ConnectionId"));
export type ConnectionId = typeof ConnectionIdSchema.Type;

export const ConversationIdSchema = Schema.String.pipe(Schema.brand("ConversationId"));
export type ConversationId = typeof ConversationIdSchema.Type;

export const RoleIdSchema = Schema.String.pipe(Schema.brand("RoleId"));
export type RoleId = typeof RoleIdSchema.Type;

export const GuildIdSchema = Schema.String.pipe(Schema.brand("GuildId"));
export type GuildId = typeof GuildIdSchema.Type;

export const DiscordRoleIdSchema = Schema.String.pipe(Schema.brand("DiscordRoleId"));
export type DiscordRoleId = typeof DiscordRoleIdSchema.Type;

export const asConnectionId = (value: string): ConnectionId => value as ConnectionId;
export const asConversationId = (value: string): ConversationId => value as ConversationId;
export const asRoleId = (value: string): RoleId => value as RoleId;
export const asGuildId = (value: string): GuildId => value as GuildId;
export const asDiscordRoleId = (value: string): DiscordRoleId => value as DiscordRoleId;

/** How an OpenCode permission rule answers matching calls. */
export const EffectSchema = Schema.Literals(["allow", "ask", "deny"]);
export type Effect = typeof EffectSchema.Type;

/** One OpenCode permission rule, the same shape as the permissions array in opencode.jsonc. */
export const RuleSchema = Schema.Struct({
	action: Schema.String,
	resource: Schema.String,
	effect: EffectSchema,
});
export type Rule = typeof RuleSchema.Type;

export const RulesSchema = Schema.Array(RuleSchema);

/** A Discord role mapped to an Eryn role on one Discord connection. The label is only for display. */
export const DiscordRoleMappingSchema = Schema.Struct({
	discordRoleId: DiscordRoleIdSchema,
	roleId: RoleIdSchema,
	label: Schema.optional(Schema.String),
});
export type DiscordRoleMapping = typeof DiscordRoleMappingSchema.Type;

// --- Messaging ----------------------------------------------------------------

export const ProviderKindSchema = Schema.Literals(["discord", "imessage", "webhook"]);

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
	connectionId: Schema.optional(ConnectionIdSchema),
	externalId: ConversationIdSchema,
	name: Schema.optional(Schema.String),
	/** Rules layered after the speaker's role in this conversation. */
	rules: Schema.optional(RulesSchema),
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
	connectionId: Schema.optional(ConnectionIdSchema),
	/** The Discord guild, for routing a message that predates connection ids. */
	guildId: Schema.optional(GuildIdSchema),
	/** The binding's external id: channel, thread, or phone number. */
	channel: ConversationIdSchema,
	/** The thread inside the channel, when the surface has threads. */
	thread: Schema.optional(ConversationIdSchema),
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

/** One Discord guild connected to a server. A server may have many. */
export const DiscordConnectionSchema = Schema.Struct({
	kind: Schema.Literal("discord"),
	id: ConnectionIdSchema,
	name: Schema.String,
	guildId: GuildIdSchema,
	guildName: Schema.optional(Schema.String),
	/** The guild's icon hash, so the console can show its logo. */
	guildIcon: Schema.optional(Schema.String),
	/** A free-form note the console shows beside the guild's name. */
	note: Schema.optional(Schema.String),
	scope: ConnectionScopeSchema,
	/** The role for a shared server's @everyone members who match no mapped Discord role. Falls back to the server default. */
	fallbackRoleId: Schema.optional(RoleIdSchema),
	/** Discord roles mapped to Eryn roles for this guild. */
	roleMappings: Schema.optional(Schema.Array(DiscordRoleMappingSchema)),
	/** The console user who added the connection; the only speaker of a personal one. */
	ownerUserId: Schema.String,
	/** The Discord user who authorized the bot for this guild, for display. */
	installerDiscordId: Schema.optional(Schema.String),
	createdAt: Schema.Finite,
	updatedAt: Schema.Finite,
});

/** One SendBlue account/number connected to a server. A server may have many. */
export const SendBlueConnectionSchema = Schema.Struct({
	kind: Schema.Literal("imessage"),
	id: ConnectionIdSchema,
	name: Schema.String,
	apiKeyId: Schema.String,
	apiSecret: Schema.String,
	fromNumber: Schema.String,
	scope: ConnectionScopeSchema,
	/** The role for a shared number's unknown speakers. Falls back to the server default. */
	fallbackRoleId: Schema.optional(RoleIdSchema),
	/** The console user who added the connection; the only speaker of a personal one. */
	ownerUserId: Schema.String,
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
	/** The person's timezone, used for dates, schedules, and the agent's local time. */
	timeZone: Schema.optional(Schema.String),
	createdAt: Schema.Finite,
	updatedAt: Schema.Finite,
});

export type ServerSettings = typeof ServerSettingsSchema.Type;

/** One inference credential a server has connected. */
export const ProviderConnectionSchema = Schema.Struct({
	/** Stable id for this connection; older records omit it and use the integration id. */
	id: Schema.optional(Schema.String),
	/** What people call this connection when a provider allows more than one. */
	label: Schema.optional(Schema.String),
	/** The credential OpenCode stored for this connection, when known. */
	credentialID: Schema.optional(Schema.String),
	integrationID: Schema.String,
	method: Schema.String,
	key: Schema.String,
	/** The chat model chosen for this connection. Defaults to its first model. */
	model: Schema.optional(Schema.String),
	/** Whether this is the connection the agent answers with. At most one connection is active. */
	active: Schema.optional(Schema.Boolean),
	createdAt: Schema.optional(Schema.Finite),
});

export type ProviderConnection = typeof ProviderConnectionSchema.Type;

/** One tool an MCP server offers, as the last probe described it. */
export const McpToolSchema = Schema.Struct({
	name: Schema.String,
	title: Schema.optional(Schema.String),
	description: Schema.optional(Schema.String),
	readOnly: Schema.optional(Schema.Boolean),
	destructive: Schema.optional(Schema.Boolean),
	/** The tool's JSON Schema input, so a personal server can list tools without a credential. */
	inputSchema: Schema.optional(Schema.Unknown),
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
	/**
	 * Shared links hold one credential below. Personal links hold none: each
	 * console user's credential is a {@link PersonalCredential}.
	 */
	scope: ConnectionScopeSchema,
	/** The console user who added the link. */
	ownerUserId: Schema.optional(Schema.String),
	/** The OAuth scope a sign-in requested, kept so a reconnect can ask again. */
	oauthScope: Schema.optional(Schema.String),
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
	scope: ConnectionScopeSchema,
	ownerUserId: Schema.optional(Schema.String),
	enabled: Schema.optional(Schema.Boolean),
	auth: Schema.optional(McpAuthSchema),
	/** What the link actually holds: an OAuth token, a static token, or nothing. Personal links report the viewer's own. */
	credential: Schema.optional(Schema.Literals(["oauth", "token", "none"])),
	header: Schema.optional(Schema.String),
	prefix: Schema.optional(Schema.String),
	/** The OAuth scope the sign-in requested or was granted. */
	oauthScope: Schema.optional(Schema.String),
	catalogueId: Schema.optional(Schema.String),
	source: Schema.optional(Schema.Literals(["manual", "catalogue"])),
	tools: Schema.optional(Schema.Array(McpToolSchema)),
	checkedAt: Schema.optional(Schema.Finite),
	elicitation: Schema.optional(Schema.Literals(["off", "chat", "browser", "agent"])),
	createdAt: Schema.Finite,
});

export type PublicLink = typeof PublicLinkSchema.Type;

/** The OAuth state a link keeps after a sign-in, shared or personal. */
export const McpOAuthSchema = Schema.Struct({
	refreshToken: Schema.optional(Schema.String),
	clientId: Schema.String,
	clientSecret: Schema.optional(Schema.String),
	tokenEndpoint: Schema.String,
	expiresAt: Schema.Finite,
	scope: Schema.optional(Schema.String),
	resource: Schema.optional(Schema.String),
});

export type McpOAuth = typeof McpOAuthSchema.Type;

/** One console user's credential for a personal MCP link. Stored sealed. */
export const PersonalCredentialSchema = Schema.Struct({
	linkId: Schema.String,
	userId: Schema.String,
	/** A static token, sent with the link's header and prefix. */
	token: Schema.optional(Schema.String),
	/** An OAuth access token; refreshed with `oauth`. */
	accessToken: Schema.optional(Schema.String),
	oauth: Schema.optional(McpOAuthSchema),
	createdAt: Schema.Finite,
	updatedAt: Schema.Finite,
});

export type PersonalCredential = typeof PersonalCredentialSchema.Type;

// --- Plugins ------------------------------------------------------------------

/**
 * A plugin from the config's `plugins` array, resolved and fetched.
 *
 * The bundle itself lives in R2 under `plugins/<integrity>.json`; this lock
 * entry is what a host build reads, so a wake never resolves a version again.
 */
export const PluginLockSchema = Schema.Struct({
	/** The entry as written in the config: a package name, `name@range`, or an https:// URL. */
	spec: Schema.String,
	/** What it resolved to: `name@1.2.3`, or the final URL. */
	resolved: Schema.optional(Schema.String),
	/** sha256 of the bundle, hex. The R2 key and the Worker Loader isolate id. */
	integrity: Schema.optional(Schema.String),
	/** The module the sandbox imports first. */
	entry: Schema.optional(Schema.String),
	fetchedAt: Schema.Finite,
	/** Why it could not be installed, when it could not. */
	error: Schema.optional(Schema.String),
});

export type PluginLock = typeof PluginLockSchema.Type;
