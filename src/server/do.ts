/**
 * One Eryn server: settings, inference credentials, MCP links, config, and the
 * OpenCode host. Messaging lives in Hub; this object decides what the agent
 * can do and where its files are, and is the one path every inbound message
 * takes on its way to the agent.
 */

import { Option, Schema } from "effect";

import { capture } from "../analytics.ts";
import type { AnalyticsEvent, AnalyticsProperties } from "../analytics.ts";
import { DEFAULT_MODEL, KEYS, log, optional } from "../config.ts";
import { randomToken, sameSecret } from "../crypto.ts";
import { newId } from "../core/ids.ts";
import { SERVER_ROOT } from "../core/paths.ts";
import { builtinRoles, defaultPolicy, mayAdmin, roleFor } from "../core/policy.ts";
import { DEFAULT_TIME_ZONE, isTimeZone } from "../core/timezone.ts";
import type { AccessPolicy, Member } from "../core/policy.ts";
import {
	McpLinkSchema,
	PersonalCredentialSchema,
	ProviderConnectionSchema,
	ServerSettingsSchema,
	asConnectionId,
	asConversationId,
	asDiscordRoleId,
	asGuildId,
	asRoleId,
} from "../core/schema.ts";
import type {
	ConnectionId,
	ConnectionScope,
	DiscordRoleMapping,
	GuildId,
	InboundMessage,
	McpLink,
	PersonalCredential,
	ProviderConnection,
	ProviderKind,
	PublicLink,
	RoleId,
	Rule,
	ServerSettings,
} from "../core/schema.ts";
import { recordStore } from "../core/store.ts";
import type { RecordStore } from "../core/store.ts";
import { discordRest } from "../discord/api.ts";
import { control } from "../control/index.ts";
import { registerGuild, unregisterGuild } from "../discord/guilds.ts";
import { botError, describeError } from "../errors.ts";
import { isHeaderName } from "../mcp/credentials.ts";
import { beginAuthorization, finishAuthorization, refreshLink, refreshLinks, testLink } from "../mcp/links.ts";
import type { LinkStore } from "../mcp/links.ts";
import type { ProbeOptions, ProbeResult } from "../mcp/probe.ts";
import type { Mutable } from "../mutable.ts";
import { CONNECT_ACTION, CONNECT_PATH, IDENTITY_LINK_PATH, MCP_TRIGGER_PATH, WEBHOOK_TRIGGER_PATH } from "../mcp/paths.ts";
import { installPlugins } from "../plugins/remote/install.ts";
import type { PluginEntry } from "../plugins/remote/install.ts";
import { pluginStatus } from "../plugins/remote/index.ts";
import type { PluginStatus } from "../plugins/remote/index.ts";
import { mintTriggerToken } from "../mcp/token.ts";
import { PendingMcpAuthSchema } from "../mcp/types.ts";
import { fromObject } from "../platform/clients.ts";
import { RpcObject } from "../platform/object.ts";
import { groupIdOf, parseWebhook } from "../providers/imessage.ts";
import { speakerSubjects } from "../mcp/subject.ts";
import type { TurnPrincipal } from "../mcp/host-fetch.ts";
import type { ChannelRef } from "../providers/types.ts";
import { experimentSettingsFor, experimentState, saveExperimentSettings } from "../experiments/config.ts";
import type { ExperimentInput, ExperimentSettings } from "../experiments/config.ts";
import { inboundWithExperiments } from "../experiments/ingress.ts";
import type { HostInterface } from "../agent/host.ts";
import { ServerAgent } from "./agent.ts";
import type { ApprovalField } from "./approvals.ts";
import { reconcileConnections, sortModels } from "./inference.ts";
import type { InferenceModel } from "./inference.ts";
import {
	addConfigurationPlugin as addPluginSource,
	readConfiguration,
	removeConfigurationPlugin as removePluginSource,
	saveConfiguration as saveConfigurationDocument,
} from "./configuration.ts";
import type { ServerConfiguration } from "./configuration.ts";
import { McpTriggerSchema, PendingOAuthSchema, ProjectSchema } from "./models.ts";
import type {
	Conversation,
	McpTrigger,
	PendingOAuth,
	Project,
	PersonalAccountStatus,
	PublicTrigger,
	TriggerKind,
	TriggerPromptResult,
	TriggerReadResult,
} from "./models.ts";
import { seedServer } from "./seed.ts";

const AWAKE_MS = 2 * 60_000;

/** How long after its last call a server with a live host counts as busy. */
const BUSY_MS = 5 * 60_000;

/** A connection as the console lists it: messaging or MCP trigger. */
export interface ConnectionView {
	readonly id: ConnectionId;
	readonly kind: ProviderKind | TriggerKind;
	readonly name: string;
	readonly createdAt: number;
	readonly summary: string;
	/** Whether the connection serves the whole server or only its owner. */
	readonly scope: ConnectionScope;
	/** The role for a shared connection's speakers who match no surface role. Falls back to the server default. */
	readonly fallbackRoleId?: RoleId;
	/** The console user who added the connection. */
	readonly ownerUserId: string;
	readonly discord?: {
		readonly guildId: GuildId;
		readonly guildName?: string;
		readonly guildIcon?: string;
		readonly note?: string;
		readonly roleMappings: readonly DiscordRoleMapping[];
	};
	readonly imessage?: {
		readonly fromNumber: string;
		readonly webhookUrl?: string;
	};
	readonly trigger?: PublicTrigger;
}

/** What a console user may do in one server. */
export interface ServerAccess {
	readonly member: boolean;
	readonly admin: boolean;
	readonly owner: boolean;
	readonly roleId?: RoleId;
}

/** A server as the console's list shows it, without starting its host. */
export interface ServerBrief {
	readonly id: string;
	readonly name: string;
	readonly model: string;
	readonly ready: boolean;
	readonly conversations: number;
	readonly connections: number;
	readonly discord: number;
	readonly imessage: number;
	readonly mcp: number;
	readonly webhook: number;
}

/** One option on a provider sign-in form field. */
export interface ProviderFormOptionView {
	readonly value: string;
	readonly label: string;
	readonly description?: string;
}

/** One field a provider sign-in method asks for before it can start. */
export interface ProviderFormFieldView {
	readonly key: string;
	readonly type: "string" | "number" | "integer" | "boolean" | "multiselect" | "external";
	readonly title?: string;
	readonly description?: string;
	readonly required?: boolean;
	readonly hidden?: boolean;
	/** Whether the field only applies when another field has a particular value. */
	readonly conditional?: boolean;
	readonly placeholder?: string;
	readonly default?: string | number | boolean | readonly string[];
	readonly options?: readonly ProviderFormOptionView[];
	readonly custom?: boolean;
	readonly url?: string;
}

/** A sign-in method a provider publishes that the console can run. */
export interface ProviderMethodView {
	readonly type: "oauth" | "key";
	/** The OAuth method id; key sign-in has none. */
	readonly id?: string;
	readonly label: string;
	readonly fields?: readonly ProviderFormFieldView[];
}

/** An inference provider the host knows, and whether it has a credential. */
export interface ProviderView {
	readonly id: string;
	readonly name: string;
	readonly connected: boolean;
	readonly methods: readonly ProviderMethodView[];
	/** The chat model selected for this provider, once connected. */
	readonly model?: string;
	/** Whether this provider is the active inference provider. */
	readonly active?: boolean;
	/** How many credentials are connected for this provider. */
	readonly connectionCount?: number;
}

/** One connected inference credential, as the Inference pages show it. */
export interface ProviderConnectionView {
	readonly id: string;
	readonly integrationID: string;
	readonly providerName: string;
	readonly label: string;
	readonly method: string;
	readonly model?: string;
	readonly active: boolean;
}

/** A chat model offered by a connected provider. */
export interface ModelView {
	readonly id: string;
	readonly name: string;
	readonly providerName: string;
	readonly providerID: string;
	readonly integrationID: string;
}

type HostIntegration = Awaited<ReturnType<HostInterface["integration"]["list"]>>["data"][number];
type HostProvider = Awaited<ReturnType<HostInterface["provider"]["list"]>>["data"][number];
type HostModel = Awaited<ReturnType<HostInterface["model"]["list"]>>["data"][number];
export type RawAnswer = Record<string, string | readonly string[]>;
type FormAnswer = Record<string, string | number | boolean | string[]>;

const ProviderFormOptionInput = Schema.Struct({
	value: Schema.String,
	label: Schema.String,
	description: Schema.optional(Schema.String),
});

const ProviderFormFieldInput = Schema.Struct({
	key: Schema.String,
	type: Schema.Literals(["string", "number", "integer", "boolean", "multiselect", "external"]),
	title: Schema.optional(Schema.String),
	description: Schema.optional(Schema.String),
	required: Schema.optional(Schema.Boolean),
	hidden: Schema.optional(Schema.Boolean),
	placeholder: Schema.optional(Schema.String),
	custom: Schema.optional(Schema.Boolean),
	url: Schema.optional(Schema.String),
	when: Schema.optional(Schema.Array(Schema.Unknown)),
	options: Schema.optional(Schema.Array(ProviderFormOptionInput)),
	default: Schema.optional(Schema.Union([Schema.String, Schema.Finite, Schema.Boolean, Schema.Array(Schema.String)])),
});

type ProviderFormFieldInputType = typeof ProviderFormFieldInput.Type;

function optionViews(options: readonly (typeof ProviderFormOptionInput.Type)[] | undefined): ProviderFormOptionView[] | undefined {
	if (!options || options.length === 0) return undefined;

	return options.map((entry) => ({
		value: entry.value,
		label: entry.label,
		description: entry.description,
	}));
}

function formFieldView(entry: ProviderFormFieldInputType): ProviderFormFieldView {
	let defaultValue: ProviderFormFieldView["default"];

	if (entry.type === "string" && typeof entry.default === "string") defaultValue = entry.default;
	else if ((entry.type === "number" || entry.type === "integer") && typeof entry.default === "number") defaultValue = entry.default;
	else if (entry.type === "boolean" && typeof entry.default === "boolean") defaultValue = entry.default;
	else if (entry.type === "multiselect" && Array.isArray(entry.default)) defaultValue = entry.default;

	return {
		key: entry.key,
		type: entry.type,
		title: entry.title,
		description: entry.description,
		required: entry.required,
		hidden: entry.hidden,
		conditional: (entry.when?.length ?? 0) > 0 ? true : undefined,
		placeholder: entry.placeholder,
		default: defaultValue,
		options: optionViews(entry.options),
		custom: entry.custom,
		url: entry.url,
	};
}

function formFieldViews(form: unknown): ProviderFormFieldView[] | undefined {
	const decoded = Option.getOrUndefined(Schema.decodeUnknownOption(Schema.Array(ProviderFormFieldInput))(form));

	if (!decoded || decoded.length === 0) return undefined;

	return decoded.map(formFieldView);
}

function providerMethodViews(integration: HostIntegration): ProviderMethodView[] {
	return integration.methods.flatMap((method): ProviderMethodView[] => {
		if (method.type === "oauth") {
			return [{ type: "oauth", id: method.id, label: method.label, fields: formFieldViews(method.form) }];
		}

		if (method.type === "key") {
			return [{ type: "key", label: method.label ?? "API key", fields: formFieldViews(method.form) }];
		}

		return [];
	});
}

function rawStrings(value: string | readonly string[] | undefined): string[] {
	if (value === undefined) return [];
	if (typeof value === "string") return [value];

	return [...value];
}

/** Turn flat form fields into the typed answers OpenCode's form schema expects. */
function normalizeAnswers(raw: RawAnswer | undefined, fields: readonly ProviderFormFieldView[] | undefined): FormAnswer | undefined {
	if (!fields || !raw) return undefined;
	const answer: FormAnswer = {};

	for (const field of fields) {
		const rawValue = raw[field.key];

		if (rawValue === undefined) {
			const fallback = field.default;

			if (field.hidden && fallback !== undefined) {
				if (typeof fallback === "string" || typeof fallback === "number" || typeof fallback === "boolean") {
					answer[field.key] = fallback;
				} else {
					answer[field.key] = [...fallback];
				}
			}

			continue;
		}

		const values = rawStrings(rawValue);
		const last = values.at(-1);

		if (field.type === "boolean") {
			answer[field.key] = last === "true" || last === "on" || last === "1";
			continue;
		}

		if (field.type === "multiselect") {
			const selected = values.filter((value) => value !== "");

			if (selected.length > 0) answer[field.key] = selected;
			continue;
		}

		if (last === undefined || last === "") continue;

		if (field.type === "number" || field.type === "integer") {
			const number = Number(last);

			if (Number.isFinite(number)) answer[field.key] = number;
			continue;
		}

		if (field.type === "external") {
			if (last === "true" || last === "on") answer[field.key] = true;
			continue;
		}

		answer[field.key] = last;
	}

	return Object.keys(answer).length > 0 ? answer : undefined;
}

export interface McpStatusEntry {
	readonly name: string;
	readonly title?: string;
	readonly status: string;
	readonly error?: string;
	/** The integration that supplied this server, when not a link. */
	readonly integrationID?: string;
}

interface MutableMcpStatusEntry {
	name: string;
	title?: string;
	status: string;
	error?: string;
	integrationID?: string;
}

export interface ServerStatus {
	readonly server: ServerSettings;
	readonly ready: boolean;
	readonly providers: ReadonlyArray<{ readonly integrationID: string; readonly method: string }>;
	readonly connections: readonly ConnectionView[];
	readonly mcp: ReadonlyArray<McpStatusEntry>;
	readonly policy: AccessPolicy;
}

export interface Automation {
	readonly channelId: string;
	readonly channelName?: string;
	readonly id: string;
	readonly name: string;
	readonly status: string;
	readonly runCount: number;
}

export interface LinkInput {
	/** The slug the agent prefixes this server's tools with. */
	readonly name?: string;
	/** The name people see. */
	readonly title?: string;
	readonly description?: string;
	readonly url: string;
	readonly token?: string;
	readonly auth?: McpLink["auth"];
	readonly header?: string;
	readonly prefix?: string;
	/** Whether the link serves the server or one person's account. */
	readonly scope: ConnectionScope;
	/** The console user adding the link. */
	readonly ownerUserId: string;
	/** The OAuth scope to ask for, when the console chose one. */
	readonly oauthScope?: string;
	readonly enabled?: boolean;
	readonly catalogueId?: string;
	readonly source?: McpLink["source"];
	readonly elicitation?: McpLink["elicitation"];
}

/** The fields a linked server may change without a new sign-in. */
export interface LinkUpdate {
	readonly title?: string;
	readonly description?: string;
	readonly elicitation?: McpLink["elicitation"];
	readonly enabled?: boolean;
	/** A replacement static token. */
	readonly token?: string;
	readonly header?: string;
	readonly prefix?: string;
}

export interface SendBlueInput {
	readonly name?: string;
	readonly apiKeyId: string;
	readonly apiSecret: string;
	readonly fromNumber: string;
}

export interface SendBlueUpdateInput {
	readonly name?: string;
	readonly apiKeyId?: string;
	readonly apiSecret?: string;
	readonly fromNumber?: string;
}

/** The bound guild's channels and roles, for the settings page's pickers. */
export interface DiscordDirectory {
	readonly channels: readonly ChannelRef[];
	readonly roles: readonly ChannelRef[];
}

/** Whether a link name is safe as an MCP server name. */
function serverName(value: string): string {
	return value.trim().toLowerCase().replaceAll(/[^a-z0-9._-]+/g, "-").replaceAll(/^-+|-+$/g, "").slice(0, 48);
}

/** A slug as a person-facing name, for a link that did not set one. */
/** What finishing an MCP sign-in tells the callback page. */
export interface CompletedSignIn {
	/** The link the sign-in created or connected. */
	readonly linkId?: string;
	/** It started from a link in chat, so the page sends the person back there. */
	readonly fromChat?: boolean;
}

/** How long a link sent in chat can connect an account. */
const CONNECT_LINK_TTL_MS = 15 * 60_000;

/** A chat connect link: which account it connects, for whom, and until when. */
interface ConnectLink {
	readonly linkId: string;
	readonly subject: string;
	readonly expiresAt: number;
}

function displayName(slug: string): string {
	const words = slug.split(/[-_.]+/).filter(Boolean).map((word) => word.charAt(0).toUpperCase() + word.slice(1));

	return words.join(" ") || slug;
}

function hostname(url: string): string {
	try {
		return new URL(url).hostname.replace(/^www\./, "").replace(/^(mcp|api)\./, "");
	} catch {
		return "";
	}
}

/** The header shape a static token uses. */
function tokenShape(header: string | undefined, prefix: string | undefined) {
	const candidate = header?.trim();
	const name = candidate && isHeaderName(candidate) ? candidate : "Authorization";
	const send = prefix !== undefined ? prefix : name.toLowerCase() === "authorization" ? "Bearer " : "";

	return { header: name, prefix: send };
}

function applyTokenShape(link: Mutable<McpLink>, token: string, header: string | undefined, prefix: string | undefined): void {
	const shape = tokenShape(header, prefix);

	link.token = token;
	link.header = shape.header;
	link.prefix = shape.prefix;
}

/** How a probe presents a static token: a bearer through the auth provider, or a header. */
function tokenCredentials(
	token: string,
	header: string | undefined,
	prefix: string | undefined,
): Pick<ProbeOptions, "token" | "headers"> {
	const shape = tokenShape(header, prefix);

	if (shape.header.toLowerCase() === "authorization" && shape.prefix.toLowerCase() === "bearer ") {
		return { token };
	}

	return { headers: { [shape.header]: shape.prefix + token } };
}

/** How long a machine job's result is quoted back into the conversation. */
const JOB_RESULT_LIMIT = 2_000;

/** The text a finished machine job should quote, bounded so a huge reply is not pasted in. */
function jobResultText(result: unknown): string {
	const quoted =
		typeof result === "string"
			? result
			: typeof result === "object" && result !== null && "text" in result && typeof result.text === "string"
				? result.text
				: result === undefined
					? ""
					: (() => {
							try {
								return JSON.stringify(result);
							} catch {
								return String(result);
							}
						})();

	return quoted.length > JOB_RESULT_LIMIT ? quoted.slice(0, JOB_RESULT_LIMIT) + "…" : quoted;
}

/** The message an iMessage sender uses to attach their number to their account. */
const IMESSAGE_LINK = /^\s*link\s*[.!]?\s*$/i;

/** Texting just "unlink" unlinks the number that sent it. */
const IMESSAGE_UNLINK = /^\s*unlink\s*[.!]?\s*$/i;

/** What a link holds for one viewer: a shared secret, or that viewer's own. */
function credentialKind(credential: PersonalCredential | undefined): NonNullable<PublicLink["credential"]> {
	if (!credential) return "none";
	if (credential.oauth || credential.accessToken) return "oauth";

	return credential.token ? "token" : "none";
}

/**
 * A link without its secrets.
 *
 * A personal link stores only its server and OAuth client registration, so the
 * only credential worth reporting is the viewer's own; a shared link reports
 * the one secret it holds. The registration is never a credential.
 */
function publicLink(link: McpLink, personal?: PersonalCredential): PublicLink {
	const { token, oauth, ...rest } = link;

	return {
		...rest,
		credential: link.scope === "personal" ? credentialKind(personal) : oauth ? "oauth" : token ? "token" : "none",
	};
}

/** The chat models the host reports, tagged with their integration. */
function hostModelViews(providers: readonly HostProvider[], models: readonly HostModel[]): InferenceModel[] {
	const providerByID = new Map(providers.map((provider) => [provider.id, provider]));

	return sortModels(
		models.map((model) => {
			const provider = providerByID.get(model.providerID);

			return {
				id: model.providerID + "/" + model.modelID,
				name: model.name,
				providerID: model.providerID,
				providerName: provider?.name ?? model.providerID,
				integrationID: String(provider?.integrationID ?? model.providerID),
			};
		}),
	);
}

export class Server extends RpcObject {
	private readonly serverId: string;
	private readonly store: RecordStore;
	private readonly agent: ServerAgent;
	private inFlight = 0;
	private lastActivityAt = Date.now();
	/** When each conversation last got the no-inference notice. */
	private readonly inferenceNotices = new Map<string, number>();

	constructor(state: DurableObjectState, env: Env) {
		super(state, env);
		this.serverId = state.id.name ?? "";
		this.store = recordStore(state.storage, env.ENCRYPTION_KEY);
		this.agent = new ServerAgent({
			env,
			storage: state.storage,
			serverId: this.serverId,
			origin: () => this.origin,
			conversations: async () => await this.conversations(),
			saveProject: async (project) => {
				await this.store.putPlain(KEYS.project + project.channelId, ProjectSchema, project);
			},
			settings: async () => await this.settings(),
			connections: async () => await this.providerConnections(),
			links: async () => await this.linksForHost(),
			linkStore: this.linkStore(),
			promptConnection: async (principal, link) => await this.promptConnection(principal, link),
		});
	}

	/** Count calls in flight, so a restart waits for a quiet moment. */
	protected override async around<T>(run: () => Promise<T>): Promise<T> {
		await this.knownOrigin();
		this.inFlight += 1;

		try {
			return await run();
		} finally {
			this.inFlight -= 1;
			this.lastActivityAt = Date.now();
		}
	}

	override async alarm(): Promise<void> {
		await this.knownOrigin();

		if (this.restartPending) {
			// A turn may still be running inside the host. Wait for the object to
			// be quiet before resetting into the new deploy.
			if (this.inFlight > 0 || (this.agent.hasHost() && Date.now() - this.lastActivityAt < BUSY_MS)) {
				await this.ctx.storage.setAlarm(Date.now() + 5_000);

				return;
			}

			await this.agent.close().catch(() => undefined);

			return await super.alarm();
		}

		if ((await this.hub().channels()).length > 0) {
			await this.agent.wake().catch((error: unknown) => log("server", "could not wake the host: " + describeError(error)));
		}

		await this.ctx.storage.setAlarm(Date.now() + AWAKE_MS);
	}

	// --- State ---------------------------------------------------------------

	private hub() {
		return fromObject(this.env).hub(this.serverId);
	}

	/** Coarse product analytics for this server; never blocks the call. */
	private track<E extends AnalyticsEvent>(event: E, properties?: AnalyticsProperties<E>): void {
		this.ctx.waitUntil(capture(this.env, event, properties, { serverId: this.serverId }));
	}

	private async settings(): Promise<ServerSettings> {
		return (
			(await this.store.plain(KEYS.server, ServerSettingsSchema)) ?? {
				id: this.serverId,
				name: "Eryn",
				ownerId: "",
				model: DEFAULT_MODEL,
				timeZone: DEFAULT_TIME_ZONE,
				createdAt: 0,
				updatedAt: 0,
			}
		);
	}

	private linkStore(): LinkStore {
		return {
			links: async () => await this.store.listSealed(KEYS.link, McpLinkSchema),
			getLink: async (id) => await this.store.sealed(KEYS.link + id, McpLinkSchema),
			putLink: async (link) => {
				await this.store.putSealed(KEYS.link + link.id, McpLinkSchema, link);
			},
			authAttempts: async () => await this.store.listSealed(KEYS.mcpAuth, PendingMcpAuthSchema),
			putAuthAttempt: async (attempt) => {
				await this.store.putSealed(KEYS.mcpAuth + attempt.attemptId, PendingMcpAuthSchema, attempt);
			},
			removeAuthAttempt: async (id) => {
				await this.store.remove(KEYS.mcpAuth + id);
			},
			personal: async (linkId, userId) =>
				await this.store.sealed(KEYS.mcpPersonal + linkId + ":" + userId, PersonalCredentialSchema),
			putPersonal: async (credential) => {
				await this.store.putSealed(
					KEYS.mcpPersonal + credential.linkId + ":" + credential.userId,
					PersonalCredentialSchema,
					credential,
				);
			},
			removePersonal: async (linkId, userId) => {
				await this.store.remove(KEYS.mcpPersonal + linkId + ":" + userId);
			},
			personals: async (linkId) =>
				await this.store.listSealed(KEYS.mcpPersonal + linkId + ":", PersonalCredentialSchema),
		};
	}

	private async linksForHost(): Promise<McpLink[]> {
		return await refreshLinks(this.linkStore(), await this.store.listSealed(KEYS.link, McpLinkSchema));
	}

	private publicOrigin(): string {
		if (!this.origin) throw botError("Eryn does not know its public URL yet. Open the site once.");

		return this.origin;
	}

	// --- Server --------------------------------------------------------------

	/**
	 * Create a server's state: settings, the owner's membership, and the access
	 * policy whose only member is that owner.
	 */
	async init(
		id: string,
		name: string,
		ownerId: string,
		ownerEmail: string,
		timeZone?: string,
	): Promise<ServerSettings> {
		const now = Date.now();
		const existing = await this.store.plain(KEYS.server, ServerSettingsSchema);
		const zone = timeZone?.trim() || existing?.timeZone || DEFAULT_TIME_ZONE;

		if (!isTimeZone(zone)) throw botError("That timezone is not valid.");
		const settings = {
			id,
			name,
			ownerId,
			model: existing?.model ?? DEFAULT_MODEL,
			timeZone: zone,
			createdAt: existing?.createdAt ?? now,
			updatedAt: now,
		};

		await this.store.putPlain(KEYS.server, ServerSettingsSchema, settings);
		await this.hub().setPolicy(defaultPolicy({ userId: ownerId, email: ownerEmail }));
		await this.hub().setOwner(ownerId);
		await control(this.env).addMembership(ownerId, this.serverId);
		await seedServer(this.ctx.storage, this.serverId);
		await this.ctx.storage.setAlarm(Date.now() + AWAKE_MS);

		return settings;
	}

	async wake(): Promise<{ ready: boolean }> {
		await this.agent.wake().catch((error: unknown) => log("server", describeError(error)));
		await this.ctx.storage.setAlarm(Date.now() + AWAKE_MS);

		return { ready: this.agent.ready() };
	}

	async status(viewerUserId?: string): Promise<ServerStatus> {
		const [settings, connections, conversations, messagingConnections, policy] = await Promise.all([
			this.settings(),
			this.providerConnections(),
			this.hub().channels(),
			this.connectionViews(viewerUserId),
			this.policy(),
		]);

		if (conversations.length > 0 && !this.agent.hasHost()) {
			await this.agent.wake().catch((error: unknown) => log("server", "could not start the host: " + describeError(error)));
		}

		const mcp: McpStatusEntry[] = [];

		if (this.agent.hasHost()) {
			try {
				const host = await this.agent.ensureHost();

				for (const entry of (await host.mcp.list()).data) {
					const failure = "error" in entry.status && typeof entry.status.error === "string" ? entry.status.error : undefined;
					const item: MutableMcpStatusEntry = {
						name: entry.name,
						status: entry.status.status,
					};

					if (entry.title) item.title = entry.title;
					if (failure) item.error = failure;
					if (entry.integrationID) item.integrationID = String(entry.integrationID);
					mcp.push(item);
				}
			} catch (error) {
				log("server", "could not list MCP servers: " + describeError(error));
			}
		}

		return {
			server: settings,
			ready: this.agent.hasHost(),
			providers: connections.map((entry) => ({ integrationID: entry.integrationID, method: entry.method })),
			connections: messagingConnections,
			mcp,
			policy,
		};
	}

	/** A cheap server summary for the console list; never starts the host. */
	async summary(): Promise<ServerBrief> {
		const [settings, channels, connections, triggers] = await Promise.all([
			this.settings(),
			this.hub().channels(),
			this.hub().publicConnections(),
			this.store.listPlain(KEYS.trigger, McpTriggerSchema),
		]);

		return {
			id: settings.id,
			name: settings.name,
			model: settings.model,
			ready: this.agent.hasHost(),
			conversations: channels.length,
			connections: connections.length + triggers.length,
			discord: connections.filter((connection) => connection.kind === "discord").length,
			imessage: connections.filter((connection) => connection.kind === "imessage").length,
			mcp: triggers.filter((trigger) => trigger.kind !== "webhook").length,
			webhook: triggers.filter((trigger) => trigger.kind === "webhook").length,
		};
	}

	async rename(name: string, timeZone?: string): Promise<ServerSettings> {
		const settings = await this.settings();
		const next = { ...settings, name: name.trim().slice(0, 80) || settings.name, updatedAt: Date.now() };

		let zoneChanged = false;

		if (timeZone !== undefined) {
			const zone = timeZone.trim() || settings.timeZone || DEFAULT_TIME_ZONE;

			if (!isTimeZone(zone)) throw botError("That timezone is not valid.");
			zoneChanged = zone !== settings.timeZone;
			next.timeZone = zone;
		}

		await this.store.putPlain(KEYS.server, ServerSettingsSchema, next);
		if (zoneChanged) await this.agent.reload().catch(() => undefined);

		return next;
	}

	/**
	 * Delete this server. The Worker removes the registry row; the object
	 * clears its own storage and the Hub's, after stopping the host.
	 */
	async destroy(confirmName: string): Promise<void> {
		const settings = await this.settings();

		if (confirmName.trim() !== settings.name) throw botError("Type the server's name to confirm.");
		const connections = await this.hub().publicConnections();

		for (const connection of connections) {
			if (connection.kind === "discord" && connection.discord) {
				await unregisterGuild(this.env, connection.discord.guildId, this.serverId).catch(() => undefined);
			}
		}

		await this.agent.close().catch((error: unknown) => log("server", "could not close the host: " + describeError(error)));
		await this.hub().destroy().catch((error: unknown) => log("server", "could not clear the hub: " + describeError(error)));
		await this.ctx.storage.deleteAll();
	}

	/** The experimental settings the console may show, when the account is allowed. */
	async experimentSettings(email: string): Promise<ExperimentSettings | undefined> {
		return await experimentSettingsFor(this.env, this.store, email);
	}

	/** Save the two experiments from the console. */
	async configureExperiments(email: string, input: ExperimentInput): Promise<void> {
		await saveExperimentSettings(this.env, this.store, email, input);
	}

	async reset(): Promise<number> {
		const removed = await this.store.removePrefix(KEYS.fs);

		await this.store.removePrefix(KEYS.workspaceSeed);
		await seedServer(this.ctx.storage, this.serverId);

		return removed;
	}

	// --- Inference -----------------------------------------------------------

	/** The models the host's connected providers offer, as \`provider/model\` ids. */
	async models(): Promise<Array<{ id: string; name: string }>> {
		const host = await this.agent.ensureHost();
		const listed = await host.model.list({ location: { directory: SERVER_ROOT } });

		return listed.data.map((model) => ({ id: model.providerID + "/" + model.modelID, name: model.name }));
	}

	/** Every connected credential, with an id and creation time for older records. */
	private async providerConnections(): Promise<ProviderConnection[]> {
		const records = await this.store.listSealed(KEYS.provider, ProviderConnectionSchema);

		return records
			.map((record) => ({
				...record,
				id: record.id ?? record.integrationID,
				createdAt: record.createdAt ?? 0,
			}))
			.sort((left, right) => (left.createdAt ?? 0) - (right.createdAt ?? 0));
	}

	private providerConnectionKey(connection: ProviderConnection): string {
		return KEYS.provider + (connection.id ?? connection.integrationID);
	}

	private async findProviderConnection(connectionID: string): Promise<ProviderConnection | undefined> {
		return (await this.providerConnections()).find((connection) => (connection.id ?? connection.integrationID) === connectionID);
	}

	private async loadInferenceSnapshot(): Promise<{
		readonly integrations: readonly HostIntegration[];
		readonly providers: readonly HostProvider[];
		readonly models: readonly HostModel[];
		readonly connections: readonly ProviderConnection[];
	}> {
		const host = await this.agent.ensureHost();
		const location = { directory: SERVER_ROOT };
		const [integrations, providers, models, connections] = await Promise.all([
			host.integration.list({ location }),
			host.provider.list({ location }),
			host.model.list({ location, types: ["chat"] }),
			this.providerConnections(),
		]);

		return {
			integrations: integrations.data,
			providers: providers.data,
			models: models.data,
			connections,
		};
	}

	/**
	 * Default each provider to its first model and keep exactly one active, then
	 * mirror the active provider's model onto the server setting the agent reads.
	 */
	private async syncInference(snapshot: {
		readonly providers: readonly HostProvider[];
		readonly models: readonly HostModel[];
		readonly connections: readonly ProviderConnection[];
	}): Promise<{ readonly connections: readonly ProviderConnection[]; readonly models: readonly InferenceModel[] }> {
		const models = hostModelViews(snapshot.providers, snapshot.models);
		const settings = await this.settings();
		const reconciled = reconcileConnections(snapshot.connections, models, settings.model);

		for (const [index, connection] of reconciled.connections.entries()) {
			const previous = snapshot.connections[index];

			if (previous && previous.model === connection.model && previous.active === connection.active) continue;

			await this.store.putSealed(this.providerConnectionKey(connection), ProviderConnectionSchema, connection);
		}

		if (settings.model !== reconciled.model) {
			await this.store.putPlain(KEYS.server, ServerSettingsSchema, {
				...settings,
				model: reconciled.model,
				updatedAt: Date.now(),
			});
		}

		return { connections: reconciled.connections, models };
	}

	private async reconcileProviders(): Promise<void> {
		const snapshot = await this.loadInferenceSnapshot();

		await this.syncInference(snapshot);
	}

	/**
	 * The providers the host can connect, and the chat models of the ones that
	 * are connected. Only OAuth and key methods are listed: the console cannot
	 * run a local command, and an environment variable is set on the deploy.
	 */
	async inference(): Promise<{
		readonly providers: ProviderView[];
		readonly models: ModelView[];
		readonly connections: ProviderConnectionView[];
	}> {
		const snapshot = await this.loadInferenceSnapshot();
		const { connections, models } = await this.syncInference(snapshot);
		const stored = new Map<string, ProviderConnection>();

		for (const connection of connections) {
			const existing = stored.get(connection.integrationID);

			if (!existing || connection.active === true) stored.set(connection.integrationID, connection);
		}
		const integrationConnected = new Set(
			snapshot.integrations.filter((integration) => integration.connections.length > 0).map((integration) => integration.id),
		);
		const connectionIntegrations = new Set(connections.map((connection) => connection.integrationID));
		const names = new Map(snapshot.integrations.map((integration) => [integration.id, integration.name]));
		const counts = new Map<string, number>();

		for (const connection of connections) {
			counts.set(connection.integrationID, (counts.get(connection.integrationID) ?? 0) + 1);
		}

		const known = new Set<string>();
		const views: ProviderView[] = snapshot.integrations.map((integration): ProviderView => {
			known.add(integration.id);
			const record = stored.get(integration.id);

			return {
				id: integration.id,
				name: integration.name,
				connected: integrationConnected.has(integration.id) || record !== undefined,
				methods: providerMethodViews(integration),
				model: record?.model,
				active: record?.active === true,
				connectionCount: counts.get(integration.id) ?? 0,
			};
		});

		for (const record of connections) {
			if (known.has(record.integrationID)) continue;

			if (!names.has(record.integrationID)) names.set(record.integrationID, record.integrationID);
			views.push({
				id: record.integrationID,
				name: record.integrationID,
				connected: true,
				methods: [],
				model: record.model,
				active: record.active === true,
				connectionCount: counts.get(record.integrationID) ?? 1,
			});
		}

		const usable = models
			.filter((model) => integrationConnected.has(model.integrationID) || connectionIntegrations.has(model.integrationID))
			.map(
				(model): ModelView => ({
					id: model.id,
					name: model.name,
					providerName: model.providerName,
					providerID: model.providerID,
					integrationID: model.integrationID,
				}),
			);
		const connectionViews = connections.map(
			(connection): ProviderConnectionView => ({
				id: connection.id ?? connection.integrationID,
				integrationID: connection.integrationID,
				providerName: names.get(connection.integrationID) ?? connection.integrationID,
				label: connection.label ?? names.get(connection.integrationID) ?? connection.integrationID,
				method: connection.method,
				model: connection.model,
				active: connection.active === true,
			}),
		);

		return {
			providers: views
				.filter((provider) => provider.methods.length > 0 || provider.connected)
				.sort((left, right) => left.name.localeCompare(right.name)),
			models: usable,
			connections: connectionViews,
		};
	}

	async connectProvider(integrationID: string, key: string, rawAnswers?: RawAnswer, label?: string): Promise<void> {
		const host = await this.agent.ensureHost();
		const trimmed = label?.trim() || undefined;
		let connected: { readonly label: string; readonly credentialID?: string };

		try {
			const integration = (await host.integration.get({ integrationID, location: { directory: SERVER_ROOT } })).data;
			const method = providerMethodViews(integration).find((entry) => entry.type === "key");
			const answer = normalizeAnswers(rawAnswers, method?.fields);
			const connectionLabel = trimmed ?? integration.name;
			const before = new Set((await host.credential.list().catch(() => [])).map((entry) => entry.id));

			await host.integration.connect.key({
				integrationID,
				key,
				answer,
				label: connectionLabel,
				location: { directory: SERVER_ROOT },
			});

			const after = await host.credential.list().catch(() => []);
			const candidates = after.filter((entry) => entry.integrationID === integrationID);
			const created =
				candidates.find((entry) => !before.has(entry.id)) ??
				candidates.find((entry) => entry.active) ??
				candidates.find((entry) => entry.value.type === "key" && entry.value.key === key);

			connected = created ? { label: connectionLabel, credentialID: created.id } : { label: connectionLabel };
		} catch (error) {
			throw botError("That key was not accepted: " + describeError(error));
		}

		const existing = await this.providerConnections();
		const hasActive = existing.some((connection) => connection.active === true);
		const baseConnection: ProviderConnection = {
			id: newId("con"),
			integrationID,
			label: connected.label,
			method: "key",
			key,
			active: !hasActive,
			createdAt: Date.now(),
		};
		const connection: ProviderConnection = connected.credentialID
			? { ...baseConnection, credentialID: connected.credentialID }
			: baseConnection;

		await this.store.putSealed(this.providerConnectionKey(connection), ProviderConnectionSchema, connection);
		// The host's model catalogue keeps models only for connected providers, so
		// rebuild for every new provider rather than only Console.
		await this.reloadHost("Provider connected");
		await this.reconcileProviders().catch((error: unknown) => {
			log("server", "could not reconcile providers: " + describeError(error));
		});
		await this.agent.refreshModels().catch(() => undefined);
		this.track("eryn_provider_connected", { provider: integrationID, method: "key" });
	}

	async disconnect(connectionID: string): Promise<void> {
		const connection = await this.findProviderConnection(connectionID);

		if (!connection) throw botError("That provider connection is gone.");
		const key = this.providerConnectionKey(connection);

		await this.store.remove(key);
		// Remove the credential from the host too. Disconnecting has to revoke,
		// not just forget: the sealed key otherwise keeps working.
		await this.agent.forgetCredential(connection.integrationID, connection.credentialID).catch((error: unknown) => {
			log("server", "could not forget the credential: " + describeError(error));
		});
		await this.reloadHost("Provider disconnected");
		await this.reconcileProviders().catch((error: unknown) => {
			log("server", "could not reconcile providers: " + describeError(error));
		});
		await this.agent.refreshModels().catch(() => undefined);
		this.track("eryn_provider_disconnected", { provider: connection.integrationID });
	}

	/** Choose the model one connected provider uses. */
	async setProviderModel(connectionID: string, model: string): Promise<void> {
		const connection = await this.findProviderConnection(connectionID);

		if (!connection) throw botError("Connect that provider first.");
		const host = await this.agent.ensureHost();
		const location = { directory: SERVER_ROOT };
		const [providers, models] = await Promise.all([
			host.provider.list({ location }),
			host.model.list({ location, types: ["chat"] }),
		]);
		const providerByID = new Map(providers.data.map((provider) => [provider.id, provider]));
		const offered = models.data.some(
			(model_) =>
				model_.providerID + "/" + model_.modelID === model &&
				(providerByID.get(model_.providerID)?.integrationID ?? model_.providerID) === connection.integrationID,
		);

		if (!offered) throw botError("That model is not offered by this provider.");

		await this.store.putSealed(this.providerConnectionKey(connection), ProviderConnectionSchema, { ...connection, model });
		await this.reconcileProviders();
		await this.agent.refreshModels().catch(() => undefined);
	}

	/** Make one connected credential the one the agent answers with. */
	async setActiveProvider(connectionID: string): Promise<void> {
		const connections = await this.providerConnections();
		const target = connections.find((connection) => (connection.id ?? connection.integrationID) === connectionID);

		if (!target) {
			throw botError("Connect that provider first.");
		}

		for (const connection of connections) {
			await this.store.putSealed(this.providerConnectionKey(connection), ProviderConnectionSchema, {
				...connection,
				active: (connection.id ?? connection.integrationID) === connectionID,
			});
		}

		await this.reconcileProviders();
		if (target.credentialID) await this.agent.activateCredential(target.credentialID).catch(() => undefined);
		await this.agent.refreshModels().catch(() => undefined);
		this.track("eryn_provider_activated", { provider: target.integrationID });
	}

	async oauthAttempt(attemptID: string): Promise<PendingOAuth | undefined> {
		const pending = await this.store.plain(KEYS.pendingOAuth, PendingOAuthSchema);

		return pending?.attemptID === attemptID ? pending : undefined;
	}

	async oauthStart(integrationID: string, methodID?: string, rawAnswers?: RawAnswer, label?: string): Promise<PendingOAuth> {
		const host = await this.agent.ensureHost();

		try {
			const integration = (await host.integration.get({ integrationID, location: { directory: SERVER_ROOT } })).data;
			const methods = providerMethodViews(integration);
			const method = methodID
				? methods.find((entry) => entry.type === "oauth" && entry.id === methodID)
				: methods.find((entry) => entry.type === "oauth");
			const answer = normalizeAnswers(rawAnswers, method?.fields);
			const connectionLabel = label?.trim() || integration.name;
			const before = (await host.credential.list().catch(() => []))
				.filter((entry) => entry.integrationID === integrationID)
				.map((entry) => entry.id);
			const attempt = await host.integration.oauth.connect({
				integrationID,
				methodID: methodID ?? method?.id ?? "oauth",
				answer,
				label: connectionLabel,
				location: { directory: SERVER_ROOT },
			});
			const pending = {
				integrationID,
				attemptID: attempt.data.attemptID,
				url: attempt.data.url,
				instructions: attempt.data.instructions,
				mode: attempt.data.mode,
				credentialIDs: before,
				label: connectionLabel,
				createdAt: Date.now(),
			};

			await this.store.putPlain(KEYS.pendingOAuth, PendingOAuthSchema, pending);

			return pending;
		} catch (error) {
			throw botError("That sign-in could not be started: " + describeError(error));
		}
	}

	/** Whether a device-code sign-in has finished. */
	async oauthStatus(integrationID: string, attemptID: string): Promise<{ status: string; message?: string }> {
		const host = await this.agent.ensureHost();

		try {
			const status = await host.integration.oauth.status({ integrationID, attemptID, location: { directory: SERVER_ROOT } });

			if (status.data.status === "complete") await this.finishOAuth(integrationID);

			return { status: status.data.status, message: status.data.status === "failed" ? status.data.message : undefined };
		} catch (error) {
			throw botError("That sign-in status could not be read: " + describeError(error));
		}
	}

	async oauthComplete(integrationID: string, attemptID: string, code?: string): Promise<void> {
		const host = await this.agent.ensureHost();

		try {
			await host.integration.oauth.complete({ integrationID, attemptID, code, location: { directory: SERVER_ROOT } });
			await this.finishOAuth(integrationID);
		} catch (error) {
			throw botError("That sign-in could not be completed: " + describeError(error));
		}
	}

	async oauthCancel(integrationID: string, attemptID: string): Promise<void> {
		const host = await this.agent.ensureHost();

		await host.integration.oauth.cancel({ integrationID, attemptID, location: { directory: SERVER_ROOT } }).catch(() => undefined);
		await this.store.remove(KEYS.pendingOAuth);
	}

	private async finishOAuth(integrationID: string): Promise<void> {
		const pending = await this.store.plain(KEYS.pendingOAuth, PendingOAuthSchema);
		const host = await this.agent.ensureHost();
		const credentials = await host.credential.list().catch(() => []);
		const candidates = credentials.filter((entry) => entry.integrationID === integrationID);
		const known = new Set(pending?.credentialIDs ?? []);
		const created =
			candidates.find((entry) => !known.has(entry.id)) ??
			candidates.find((entry) => entry.active) ??
			candidates.at(-1);
		const existing = await this.providerConnections();
		const hasActive = existing.some((connection) => connection.active === true);
		const baseConnection: ProviderConnection = {
			id: newId("con"),
			integrationID,
			label: pending?.label ?? integrationID,
			method: "oauth",
			key: "",
			active: !hasActive,
			createdAt: Date.now(),
		};
		const connection: ProviderConnection = created ? { ...baseConnection, credentialID: created.id } : baseConnection;

		await this.store.putSealed(this.providerConnectionKey(connection), ProviderConnectionSchema, connection);
		await this.store.remove(KEYS.pendingOAuth);
		await this.reloadHost("Provider sign-in finished");
		await this.reconcileProviders().catch((error: unknown) => {
			log("server", "could not reconcile providers: " + describeError(error));
		});
		await this.agent.refreshModels().catch(() => undefined);
		this.track("eryn_provider_connected", { provider: integrationID, method: "oauth" });
	}

	private async reloadHost(reason: string): Promise<void> {
		if (!this.agent.hasHost()) return;

		await this.agent.reload().catch((error: unknown) => {
			log("server", "could not reload after " + reason + ": " + describeError(error));
		});
	}

	// --- MCP links -----------------------------------------------------------

	/** Every link, with a personal link's credential taken from the viewer's own account. */
	async links(viewerUserId?: string): Promise<PublicLink[]> {
		const links = await this.linksForHost();
		const result: PublicLink[] = [];

		for (const link of links) {
			const personal =
				link.scope === "personal" && viewerUserId
					? await this.store.sealed(KEYS.mcpPersonal + link.id + ":" + viewerUserId, PersonalCredentialSchema)
					: undefined;

			result.push(publicLink(link, personal));
		}

		return result;
	}

	/**
	 * Link an MCP server. One that answers with a Bearer challenge starts an
	 * OAuth sign-in instead, and the returned URL is where the browser goes.
	 *
	 * Automatic is the default: probe first, and only fall into the OAuth flow
	 * when the server itself asks for it. A chosen OAuth or API key skips that
	 * guesswork, which is what the console's authentication picker offers.
	 */
	async addLink(input: LinkInput): Promise<{ signIn?: string; linkId?: string }> {
		if (!URL.canParse(input.url)) throw botError("That URL is not valid.");
		if (new URL(input.url).protocol !== "https:") throw botError("An MCP server must use HTTPS.");
		if (input.header && !isHeaderName(input.header)) throw botError("That header name is not valid.");

		const url = new URL(input.url).toString();
		const auth = input.auth ?? "automatic";
		const token = auth === "none" ? undefined : input.token?.trim() || undefined;

		if (auth === "token" && !token) throw botError("Add the API key this server asks for.");

		const name = await this.linkName(input, url);
		const title = input.title?.trim() || displayName(name);
		// New servers always start enabled; they can be disabled from the detail page.
		const enabled = true;

		// A personal link stores the server and the auth method, never a secret:
		// every member connects with their own credential later.
		if (input.scope === "personal") {
			const { probeServer } = await import("../mcp/probe.ts");
			let probe: ProbeResult | undefined;

			try {
				probe = token
					? await probeServer({ url, ...tokenCredentials(token, input.header, input.prefix) })
					: await probeServer({ url });
			} catch (error) {
				if (token) throw botError(describeError(error));
			}

			if (token && probe && !probe.ok) throw botError(probe.error ?? "The MCP server did not answer.");

			const personal: Mutable<McpLink> = {
				id: newId("mcp"),
				name,
				title,
				url,
				scope: "personal",
				ownerUserId: input.ownerUserId,
				enabled,
				auth: token ? "token" : auth,
				createdAt: Date.now(),
			};

			if (input.description) personal.description = input.description;
			if (input.oauthScope) personal.oauthScope = input.oauthScope;
			if (input.header) personal.header = input.header;
			if (input.prefix) personal.prefix = input.prefix;
			if (input.catalogueId) personal.catalogueId = input.catalogueId;
			if (input.source) personal.source = input.source;
			if (input.elicitation) personal.elicitation = input.elicitation;
			if (probe?.ok) {
				personal.tools = [...probe.tools];
				personal.checkedAt = Date.now();
			}

			await this.store.putSealed(KEYS.link + personal.id, McpLinkSchema, personal);
			await this.reloadLinks();
			this.track("eryn_mcp_server_added", {
				scope: "personal",
				auth: personal.auth ?? "none",
				source: input.source,
			});

			return { linkId: personal.id };
		}

		if (auth === "oauth") {
			return await this.startLinkSignIn({
				id: name,
				title,
				description: input.description,
				url,
				enabled,
				catalogueId: input.catalogueId,
				source: input.source ?? "manual",
				ownerUserId: input.ownerUserId,
				scope: input.oauthScope,
				elicitation: input.elicitation,
			});
		}

		const { probeServer } = await import("../mcp/probe.ts");
		const credentials = token ? tokenCredentials(token, input.header, input.prefix) : {};
		const probe = await probeServer({ url, ...credentials });

		if (auth === "automatic" && !token && !probe.ok && probe.needsAuth) {
			return await this.startLinkSignIn({
				id: name,
				title,
				description: input.description,
				url,
				enabled,
				catalogueId: input.catalogueId,
				source: input.source ?? "manual",
				resourceMetadataUrl: probe.resourceMetadataUrl,
				ownerUserId: input.ownerUserId,
				scope: probe.scope ?? input.oauthScope,
				elicitation: input.elicitation,
			});
		}

		if (!probe.ok) {
			const reason =
				auth === "none" && probe.needsAuth
					? "This server asks for a sign in. Connect it with OAuth or an API key."
					: (probe.error ?? "The MCP server did not answer.");

			throw botError(reason);
		}

		const link: Mutable<McpLink> = {
			id: newId("mcp"),
			name,
			title,
			url,
			scope: "shared",
			ownerUserId: input.ownerUserId,
			enabled,
			auth: token ? "token" : "none",
			tools: [...probe.tools],
			checkedAt: Date.now(),
			createdAt: Date.now(),
		};

		if (token) applyTokenShape(link, token, input.header, input.prefix);
		if (input.description) link.description = input.description;
		if (input.oauthScope) link.oauthScope = input.oauthScope;
		if (input.catalogueId) link.catalogueId = input.catalogueId;
		if (input.source) link.source = input.source;
		if (input.elicitation) link.elicitation = input.elicitation;

		await this.store.putSealed(KEYS.link + link.id, McpLinkSchema, link);
		await this.reloadLinks();
		this.track("eryn_mcp_server_added", {
			scope: "shared",
			auth: link.auth ?? "none",
			source: input.source,
		});

		return { linkId: link.id };
	}

	/** Start the browser half of an OAuth sign-in for a new or reconnected link. */
	private async startLinkSignIn(input: {
		id: string;
		title: string;
		description?: string;
		url: string;
		enabled: boolean;
		catalogueId?: string;
		source: McpLink["source"];
		replaces?: string;
		resourceMetadataUrl?: string;
		/** The connection scope for a link this sign-in creates. */
		linkScope?: ConnectionScope;
		/** The console user adding the link. */
		ownerUserId?: string;
		/** The OAuth scope to request. */
		scope?: string;
		elicitation?: McpLink["elicitation"];
	}): Promise<{ signIn: string }> {
		try {
			const started = await beginAuthorization({
				store: this.linkStore(),
				env: this.env,
				serverId: this.serverId,
				origin: this.publicOrigin(),
				name: input.id,
				title: input.title,
				url: input.url,
				enabled: input.enabled,
				catalogueId: input.catalogueId,
				source: input.source,
				replaces: input.replaces,
				resourceMetadataUrl: input.resourceMetadataUrl,
				linkScope: input.linkScope,
				ownerUserId: input.ownerUserId,
				scope: input.scope,
				elicitation: input.elicitation,
			});

			this.track("eryn_mcp_oauth_started", { scope: input.linkScope ?? "shared" });

			return { signIn: started.startUrl };
		} catch (error) {
			throw botError(describeError(error));
		}
	}

	/** Refresh the token and describe what a linked server offers right now. */
	async linkProbe(id: string): Promise<{ link: PublicLink; probe: ProbeResult }> {
		const link = await this.store.sealed(KEYS.link + id, McpLinkSchema);

		if (!link) throw botError("That link does not exist.");

		const refreshed = await refreshLink(this.linkStore(), link);
		const probe = await testLink(refreshed, 5_000);
		let current = refreshed;

		if (probe.ok) {
			current = { ...refreshed, tools: [...probe.tools], checkedAt: Date.now() };
			await this.store.putSealed(KEYS.link + current.id, McpLinkSchema, current);
		}

		return { link: publicLink(current), probe };
	}

	async testLink(id: string): Promise<void> {
		const { probe } = await this.linkProbe(id);

		this.track("eryn_mcp_server_tested", { success: probe.ok });
		if (!probe.ok) throw botError(probe.error ?? "The MCP server did not answer.");
	}

	/** Change the parts of a link that do not need a new sign-in. */
	async updateLink(id: string, input: LinkUpdate): Promise<void> {
		const link = await this.store.sealed(KEYS.link + id, McpLinkSchema);

		if (!link) throw botError("That link does not exist.");
		if (input.header && !isHeaderName(input.header)) throw botError("That header name is not valid.");

		const next: Mutable<McpLink> = { ...link };
		let credentialsChanged = false;

		if (input.title !== undefined) next.title = input.title.trim() || undefined;
		if (input.description !== undefined) next.description = input.description.trim() || undefined;
		if (input.elicitation !== undefined) next.elicitation = input.elicitation;
		if (input.enabled !== undefined) next.enabled = input.enabled;

		// A personal link has no shared secret to replace: its credentials belong
		// to each member and are connected from the detail page.
		if (input.token !== undefined && link.scope !== "personal") {
			const token = input.token.trim();

			credentialsChanged = true;

			if (token) {
				next.token = token;
				next.auth = "token";
				delete next.oauth;
				applyTokenShape(next, token, input.header, input.prefix);
			} else {
				delete next.token;
				delete next.oauth;
				delete next.header;
				delete next.prefix;
				next.auth = "none";
			}

			if (token) {
				const probe = await testLink(next);

				if (!probe.ok) throw botError(probe.error ?? "The MCP server did not answer.");
				next.tools = [...probe.tools];
				next.checkedAt = Date.now();
			} else {
				delete next.tools;
				delete next.checkedAt;
			}
		}

		await this.store.putSealed(KEYS.link + id, McpLinkSchema, next);
		if (credentialsChanged || input.enabled !== undefined || input.elicitation !== undefined) {
			await this.reloadLinks();
		}
		this.track("eryn_mcp_server_updated", { scope: link.scope });
	}

	/**
	 * Connect one member's own account to a personal MCP server.
	 *
	 * A static token is probed before it is stored, so a wrong key fails here
	 * rather than inside a turn. Without one, this starts the server's OAuth
	 * flow and returns the browser URL; the callback stores the credential.
	 */
	async connectPersonal(
		linkId: string,
		userId: string,
		token?: string,
		options: { readonly fromChat?: boolean } = {},
	): Promise<{ signIn?: string }> {
		const link = await this.store.sealed(KEYS.link + linkId, McpLinkSchema);

		if (!link) throw botError("That MCP server does not exist.");
		if (link.scope !== "personal") throw botError("That MCP server is shared, so an admin connects it for everyone.");

		const supplied = token?.trim();

		if (supplied) {
			const { probeServer } = await import("../mcp/probe.ts");
			const probe = await probeServer({
				url: link.url,
				...tokenCredentials(supplied, link.header, link.prefix),
			}).catch((error: unknown) => {
				throw botError(describeError(error));
			});

			if (!probe.ok) throw botError(probe.error ?? "The MCP server did not accept that key.");

			const now = Date.now();
			const previous = await this.linkStore().personal(linkId, userId);
			const credential: PersonalCredential = {
				linkId,
				userId,
				token: supplied,
				createdAt: previous?.createdAt ?? now,
				updatedAt: now,
			};

			await this.linkStore().putPersonal(credential);
			// The first connection teaches the link what the server offers, and
			// the host has to load those tools. Otherwise the host already lists
			// them, and a rebuild would cut off the turn waiting for this account.
			if (!link.tools?.length) {
				await this.store.putSealed(KEYS.link + linkId, McpLinkSchema, {
					...link,
					tools: [...probe.tools],
					checkedAt: now,
				});
				await this.reloadLinks();
			}
			this.agent.personalConnected(linkId, userId);
			this.track("eryn_mcp_personal_connected");

			return {};
		}

		try {
			const started = await beginAuthorization({
				store: this.linkStore(),
				env: this.env,
				serverId: this.serverId,
				origin: this.publicOrigin(),
				name: link.name,
				title: link.title ?? displayName(link.name),
				description: link.description,
				enabled: link.enabled !== false,
				catalogueId: link.catalogueId,
				source: link.source,
				url: link.url,
				personal: { linkId, userId },
				fromChat: options.fromChat === true,
				scope: link.oauthScope ?? link.oauth?.scope,
				elicitation: link.elicitation,
			});

			this.track("eryn_mcp_oauth_started", { scope: "personal" });

			return { signIn: started.startUrl };
		} catch (error) {
			throw botError(describeError(error));
		}
	}

	/** Forget one member's credential for a personal MCP server. */
	async disconnectPersonal(linkId: string, userId: string): Promise<void> {
		await this.linkStore().removePersonal(linkId, userId);
		this.track("eryn_mcp_personal_disconnected");
	}

	/** Turn a server on or off without removing its credentials. */
	async setLinkEnabled(id: string, enabled: boolean): Promise<void> {
		const link = await this.store.sealed(KEYS.link + id, McpLinkSchema);

		if (!link) throw botError("That link does not exist.");

		await this.store.putSealed(KEYS.link + id, McpLinkSchema, { ...link, enabled });
		await this.reloadLinks();
		this.track(enabled ? "eryn_mcp_server_enabled" : "eryn_mcp_server_disabled", { scope: link.scope });
	}

	/** Forget a server's credentials but keep the row and its URL. */
	async disconnectLink(id: string): Promise<void> {
		const link = await this.store.sealed(KEYS.link + id, McpLinkSchema);

		if (!link) throw botError("That link does not exist.");

		const next: Mutable<McpLink> = { ...link };

		// Remember how the link signed in, so the console can offer the same
		// route again after the credentials are gone.
		if (!next.auth) next.auth = next.oauth ? "oauth" : next.token ? "token" : "none";

		delete next.token;
		delete next.oauth;
		delete next.header;
		delete next.prefix;
		delete next.tools;
		delete next.checkedAt;

		// A personal link's secrets are per user, so disconnecting forgets them
		// all; the record and the auth method stay for the next connection.
		if (link.scope === "personal") {
			for (const credential of await this.linkStore().personals(id)) {
				await this.linkStore().removePersonal(id, credential.userId);
			}
		}

		await this.store.putSealed(KEYS.link + id, McpLinkSchema, next);
		await this.reloadLinks();
		this.track("eryn_mcp_server_disconnected", { scope: link.scope });
	}

	/** Start a fresh OAuth sign-in for an existing shared OAuth link. */
	async reconnectLink(id: string): Promise<{ signIn: string }> {
		const link = await this.store.sealed(KEYS.link + id, McpLinkSchema);

		if (!link) throw botError("That link does not exist.");
		if (link.scope === "personal") throw botError("Connect your own account from the MCP server's page instead.");

		return await this.startLinkSignIn({
			id: link.name,
			title: link.title ?? displayName(link.name),
			description: link.description,
			url: link.url,
			enabled: link.enabled !== false,
			catalogueId: link.catalogueId,
			source: link.source,
			replaces: link.id,
			linkScope: link.scope,
			ownerUserId: link.ownerUserId,
			scope: link.oauthScope ?? link.oauth?.scope,
			elicitation: link.elicitation,
		});
	}

	async removeLink(id: string): Promise<void> {
		const link = await this.store.sealed(KEYS.link + id, McpLinkSchema);

		for (const credential of await this.linkStore().personals(id)) {
			await this.linkStore().removePersonal(id, credential.userId);
		}

		await this.store.remove(KEYS.link + id);
		await this.reloadLinks();
		if (link) this.track("eryn_mcp_server_deleted", { scope: link.scope });
	}

	/** Restart a live host so it picks up a changed link list. */
	private async reloadLinks(): Promise<void> {
		if (!this.agent.hasHost()) return;

		await this.agent.reload().catch((error: unknown) => {
			log("server", "could not reload the host after an MCP change: " + describeError(error));
		});
	}

	/** A slug nobody else in the agent owns. An explicit slug must be free. */
	private async linkName(input: LinkInput, url: string): Promise<string> {
		const desired = serverName(input.name ?? "") || serverName(input.title ?? "") || serverName(hostname(url)) || "mcp";

		if (!desired || desired === "eryn") throw botError('Choose a name other than "Eryn".');

		const taken = new Set((await this.store.listSealed(KEYS.link, McpLinkSchema)).map((link) => link.name));

		if (this.agent.hasHost()) {
			try {
				for (const entry of (await (await this.agent.ensureHost()).mcp.list()).data) taken.add(entry.name);
			} catch {
				// A host that cannot list its servers should not block an add.
			}
		}

		if (input.name && taken.has(desired)) {
			throw botError(`A server named "${desired}" is already available. Choose another slug.`);
		}

		let candidate = desired;
		let suffix = 2;

		while (taken.has(candidate) || candidate === "eryn") {
			candidate = serverName(desired + "-" + suffix);
			suffix += 1;
		}

		return candidate;
	}

	/** Where the browser goes to sign in to an MCP server. */
	async linkSignInUrl(attemptId: string): Promise<string> {
		const attempt = await this.store.sealed(KEYS.mcpAuth + attemptId, PendingMcpAuthSchema);

		if (!attempt?.authorizationUrl || attempt.status !== "pending") throw botError("That sign-in is no longer available.");

		return attempt.authorizationUrl;
	}

	/** Finish an MCP sign-in with what the authorization server sent back. */
	async completeLinkSignIn(
		attemptId: string,
		code?: string,
		error?: string,
	): Promise<CompletedSignIn> {
		const attempt = await this.store.sealed(KEYS.mcpAuth + attemptId, PendingMcpAuthSchema);

		if (!attempt) throw botError("That sign-in is no longer available.");
		const before = attempt.personal ? await this.store.sealed(KEYS.link + attempt.personal.linkId, McpLinkSchema) : undefined;
		const result = await finishAuthorization(this.linkStore(), attempt, { code, error });

		if (result.status !== "complete") throw botError(result.message ?? "The sign-in did not complete.");

		// One person's credential does not change what the host loads, unless it
		// was the first and taught the link its tools. Rebuilding anyway would cut
		// off the turn that is waiting for exactly this sign-in.
		if (!attempt.personal || !before?.tools?.length) await this.reloadLinks();
		if (attempt.personal) this.agent.personalConnected(attempt.personal.linkId, attempt.personal.userId);
		const scope = attempt.personal ? "personal" : (attempt.linkScope ?? "shared");

		if (attempt.personal) this.track("eryn_mcp_personal_connected");
		else this.track("eryn_mcp_server_added", { scope, auth: "oauth", source: attempt.source });
		this.track("eryn_mcp_oauth_completed", { scope });

		const completed: Mutable<CompletedSignIn> = {};

		if (result.link) completed.linkId = result.link.id;
		if (attempt.fromChat) completed.fromChat = true;

		return completed;
	}

	// --- Connecting from chat --------------------------------------------------

	/**
	 * Ask a speaker to connect a personal MCP account, where they are talking.
	 *
	 * The link that connects an account decides whose account the agent will
	 * use for that person, so it never appears where someone else can press it.
	 * Discord gets a button whose answer only the presser sees. iMessage gets the
	 * link as a text to the speaker's own number, with a short note in a group.
	 * Returns false when nobody can be asked, such as a turn a trigger started.
	 */
	private async promptConnection(principal: TurnPrincipal & { readonly channel: string }, link: McpLink): Promise<boolean> {
		const kind = principal.identityKind;
		const authorId = principal.authorId;

		if (!kind || !authorId || authorId.startsWith("trigger:")) return false;
		const title = link.title ?? displayName(link.name);

		if (kind === "discord") {
			await this.hub().send({
				channel: principal.channel,
				text:
					"<@" +
					authorId +
					"> I need your " +
					title +
					" account for this. Press **Connect " +
					title +
					"** to sign in, and I'll carry on as soon as you have.",
				actions: [{ id: CONNECT_ACTION + link.id, label: ("Connect " + title).slice(0, 80), style: "primary" }],
			});

			return true;
		}

		const [subject] = speakerSubjects(principal);

		if (!subject) return false;
		const url = await this.connectUrl(link.id, subject);

		await this.hub().sendToPerson(
			principal.channel,
			authorId,
			"Here's your link to connect " +
				title +
				": " +
				url +
				"\n\nIt works for 15 minutes. I'll carry on as soon as you've signed in.",
		);

		if (groupIdOf(principal.channel)) {
			await this.hub()
				.send({ channel: principal.channel, text: "I've texted " + principal.name + " a link to connect " + title + "." })
				.catch((error: unknown) => log("server", "could not post the connect note: " + describeError(error)));
		}

		return true;
	}

	/** A link that connects one subject's account to one personal MCP link. */
	private async connectUrl(linkId: string, subject: string): Promise<string> {
		const now = Date.now();

		// Expired links are dropped as new ones are made, so they never pile up.
		const existing = await this.ctx.storage.list<ConnectLink>({ prefix: KEYS.mcpConnect });
		const expired = [...existing].flatMap(([key, entry]) => (entry.expiresAt <= now ? [key] : []));

		if (expired.length) await this.ctx.storage.delete(expired);

		const token = randomToken(24);
		const record: ConnectLink = { linkId, subject, expiresAt: now + CONNECT_LINK_TTL_MS };

		await this.ctx.storage.put(KEYS.mcpConnect + token, record);

		return this.publicOrigin() + CONNECT_PATH + this.serverId + "/" + token;
	}

	/** The personal link a chat connect link points at, when it is still valid. */
	private async connectTarget(token: string): Promise<{ link: McpLink; subject: string }> {
		const record = token ? await this.ctx.storage.get<ConnectLink>(KEYS.mcpConnect + token) : undefined;

		if (!record || record.expiresAt <= Date.now()) {
			throw botError("This link has expired. Ask Eryn again and it will send you a new one.");
		}

		const link = await this.store.sealed(KEYS.link + record.linkId, McpLinkSchema);

		if (!link || link.scope !== "personal") throw botError("That MCP server is no longer available on this server.");

		return { link, subject: record.subject };
	}

	/**
	 * Someone pressed a Connect button in Discord.
	 *
	 * Discord says who pressed it, so the link is made for them, whoever the
	 * button was posted for: pressing someone else's button only ever connects
	 * your own account.
	 */
	async connectForDiscordUser(linkId: string, discordUserId: string): Promise<{ title: string; url: string; connected: boolean }> {
		const link = await this.store.sealed(KEYS.link + linkId, McpLinkSchema);

		if (!link || link.scope !== "personal" || link.enabled === false) {
			throw botError("That MCP server is no longer available on this server.");
		}

		const subjects = await this.discordSubjects(discordUserId);
		const connected = await this.hasPersonal(link.id, subjects);
		const [subject] = subjects;

		if (!subject) throw botError("Eryn could not tell who pressed that.");

		return { title: link.title ?? displayName(link.name), url: await this.connectUrl(link.id, subject), connected };
	}

	/** Every personal MCP server on this server, with a connect link for one Discord user. */
	async connectMenuForDiscordUser(discordUserId: string): Promise<{ title: string; url: string; connected: boolean }[]> {
		const links = (await this.store.listSealed(KEYS.link, McpLinkSchema)).filter(
			(link) => link.scope === "personal" && link.enabled !== false,
		);
		const subjects = await this.discordSubjects(discordUserId);
		const [subject] = subjects;

		if (!subject) return [];

		return await Promise.all(
			links.map(async (link) => ({
				title: link.title ?? displayName(link.name),
				url: await this.connectUrl(link.id, subject),
				connected: await this.hasPersonal(link.id, subjects),
			})),
		);
	}

	/** A Discord user's subjects: their console account first, when they linked one. */
	private async discordSubjects(discordUserId: string): Promise<string[]> {
		const userId = await control(this.env)
			.userForIdentity("discord", discordUserId)
			.catch(() => undefined);

		return speakerSubjects({ userId, authorId: discordUserId, identityKind: "discord" });
	}

	private async hasPersonal(linkId: string, subjects: readonly string[]): Promise<boolean> {
		for (const subject of subjects) {
			if (await this.linkStore().personal(linkId, subject)) return true;
		}

		return false;
	}

	/**
	 * Open a chat connect link.
	 *
	 * An OAuth server sends the browser straight to its sign-in. A server that
	 * takes a key gets a small form, answered by {@link connectChatToken}.
	 */
	async openChatConnect(token: string): Promise<{ kind: "redirect"; url: string } | { kind: "token"; title: string }> {
		const { link, subject } = await this.connectTarget(token);
		const title = link.title ?? displayName(link.name);

		if (link.auth === "token") return { kind: "token", title };

		const started = await this.connectPersonal(link.id, subject, undefined, { fromChat: true });

		if (!started.signIn) throw botError("That MCP server did not offer a sign-in.");

		return { kind: "redirect", url: started.signIn };
	}

	/** What a chat connect link connects, without starting anything. */
	async describeChatConnect(token: string): Promise<{ title: string; auth: "token" | "oauth" }> {
		const { link } = await this.connectTarget(token);

		return { title: link.title ?? displayName(link.name), auth: link.auth === "token" ? "token" : "oauth" };
	}

	/** Store the key a person pasted into a chat connect link's form. */
	async connectChatToken(token: string, value: string): Promise<{ title: string }> {
		const { link, subject } = await this.connectTarget(token);

		if (!value.trim()) throw botError("Paste your key to connect.");
		await this.connectPersonal(link.id, subject, value);

		return { title: link.title ?? displayName(link.name) };
	}

	// --- Configuration -------------------------------------------------------

	/** The OpenCode config document and the plugins it lists. */
	async configuration(): Promise<ServerConfiguration> {
		return await readConfiguration(this.ctx.storage);
	}

	/** The configured plugins with their lock and this host's runtime state. */
	async plugins(): Promise<PluginStatus[]> {
		const configuration = await readConfiguration(this.ctx.storage);

		return await pluginStatus({
			storage: this.ctx.storage,
			entries: configuration.plugins,
			runtime: this.agent.runtime,
		});
	}

	/** Fetch every configured plugin again, then rebuild the host to load them. */
	async updatePlugins(): Promise<PluginStatus[]> {
		const configuration = await readConfiguration(this.ctx.storage);

		await installPlugins({
			env: this.env,
			storage: this.ctx.storage,
			entries: configuration.plugins,
			force: true,
		});
		await this.reloadConfiguration();
		this.track("eryn_plugin_updated");

		return await this.plugins();
	}

	/** Install the plugins a saved document lists, so the rebuild can load them. */
	private async installPluginEntries(entries: readonly PluginEntry[]): Promise<void> {
		await installPlugins({ env: this.env, storage: this.ctx.storage, entries }).catch((error: unknown) => {
			log("server", "could not install the configured plugins: " + describeError(error));
		});
	}

	/** Validate and store a config document, then restart the host. */
	async saveConfiguration(raw: string): Promise<ServerConfiguration> {
		const plugins = await saveConfigurationDocument(this.ctx.storage, raw);

		await this.installPluginEntries(plugins);
		await this.reloadConfiguration();
		this.track("eryn_configuration_saved", { plugins: plugins.length });

		return { raw, plugins };
	}

	/** Add an npm package or URL to the config's plugin array, then restart. */
	async addConfigurationPlugin(spec: string): Promise<PluginEntry[]> {
		const plugins = await addPluginSource(this.ctx.storage, spec);

		await this.installPluginEntries(plugins);
		await this.reloadConfiguration();
		this.track("eryn_plugin_added");

		return plugins;
	}

	/** Remove a package or URL from the config's plugin array, then restart. */
	async removeConfigurationPlugin(key: string): Promise<PluginEntry[]> {
		const plugins = await removePluginSource(this.ctx.storage, key);

		await this.reloadConfiguration();
		this.track("eryn_plugin_removed");

		return plugins;
	}

	/** Restart the embedded host from the current files. */
	async reloadConfiguration(): Promise<void> {
		await this.agent.reload();
		this.track("eryn_configuration_reloaded");
	}

	// --- Prompt triggers -----------------------------------------------------

	/** Every prompt trigger, with a fresh URL the owner can hand to an agent. */
	async triggers(): Promise<PublicTrigger[]> {
		const [records, conversations] = await Promise.all([
			this.store.listPlain(KEYS.trigger, McpTriggerSchema),
			this.conversations(),
		]);
		const names = new Map(conversations.map((conversation) => [conversation.channelId, conversation.name]));

		return await Promise.all(
			records
				.sort((left, right) => right.createdAt - left.createdAt)
				.map((record) => this.publicTrigger(record, record.channelId ? names.get(record.channelId) : undefined)),
		);
	}

	/** Create a trigger whose turns speak as the console user who made it. */
	async addTrigger(
		name: string,
		channelId: string | undefined,
		ownerUserId: string,
		kind: TriggerKind = "mcp",
	): Promise<PublicTrigger> {
		const trimmed = name.trim().slice(0, 80);

		if (!trimmed) throw botError("Give the trigger a name.");
		const conversation = channelId
			? (await this.conversations()).find((entry) => entry.channelId === channelId)
			: undefined;

		if (channelId && !conversation) throw botError("Choose a conversation that is still attached.");
		if (!channelId && kind !== "webhook") throw botError("An MCP trigger needs a conversation.");
		const record: McpTrigger = {
			id: asConnectionId(newId("trg")),
			kind,
			name: trimmed,
			secret: kind === "webhook" ? randomToken(24) : undefined,
			channelId: channelId ? asConversationId(channelId) : undefined,
			ownerUserId,
			createdAt: Date.now(),
		};

		await this.store.putPlain(KEYS.trigger + record.id, McpTriggerSchema, record);

		return await this.publicTrigger(record, conversation?.name);
	}

	async renameTrigger(id: string, name: string): Promise<void> {
		const trigger = await this.store.plain(KEYS.trigger + id, McpTriggerSchema);
		const trimmed = name.trim().slice(0, 80);

		if (!trigger) throw botError("That trigger does not exist.");
		if (!trimmed) throw botError("Give the trigger a name.");
		await this.store.putPlain(KEYS.trigger + id, McpTriggerSchema, { ...trigger, name: trimmed });
		this.track("eryn_trigger_updated");
	}

	async updateTrigger(id: string, name: string, channelId: string | undefined): Promise<void> {
		const trigger = await this.store.plain(KEYS.trigger + id, McpTriggerSchema);
		const trimmed = name.trim().slice(0, 80);

		if (!trigger) throw botError("That trigger does not exist.");
		if (!trimmed) throw botError("Give it a name.");
		const conversation = channelId
			? (await this.conversations()).find((entry) => entry.channelId === channelId)
			: undefined;

		if (channelId && !conversation) throw botError("Choose a conversation that is still attached.");
		if (!channelId && trigger.kind !== "webhook") throw botError("An MCP trigger needs a conversation.");
		await this.store.putPlain(KEYS.trigger + id, McpTriggerSchema, {
			...trigger,
			name: trimmed,
			channelId: channelId ? asConversationId(channelId) : undefined,
		});
	}

	async removeTrigger(id: string): Promise<void> {
		// A webhook that makes its own conversations owns them; removing the
		// trigger takes them with it, like a connection's conversations.
		const created = (await this.hub().channels()).filter(
			(binding) => binding.provider === "webhook" && binding.connectionId === id,
		);

		for (const binding of created) {
			const project = await this.project(binding.externalId);

			await this.store.remove(KEYS.project + binding.externalId);
			await this.hub().unbind(binding.externalId);
			if (project) await this.agent.detach(project).catch(() => undefined);
		}

		await this.store.remove(KEYS.trigger + id);
	}

	/** Validate a trigger URL before the MCP endpoint serves it. Webhooks are not MCP endpoints. */
	async triggerInfo(triggerId: string): Promise<{ readonly name: string; readonly channelId: string } | undefined> {
		const trigger = await this.store.plain(KEYS.trigger + triggerId, McpTriggerSchema);

		return trigger && trigger.kind !== "webhook" && trigger.channelId
			? { name: trigger.name, channelId: trigger.channelId }
			: undefined;
	}

	/**
	 * Start a turn from a webhook POST. It does not wait: the caller gets an
	 * acknowledgement and the agent answers in the conversation if it needs to.
	 *
	 * A webhook with no target conversation creates one for this request. The
	 * caller may name it, so a GitHub issue becomes a conversation named after
	 * the issue rather than a string of random ids.
	 */
	async webhookPrompt(
		triggerId: string,
		secret: string,
		text: string,
		name?: string,
	): Promise<{ readonly channelId: string } | false> {
		const trigger = await this.store.plain(KEYS.trigger + triggerId, McpTriggerSchema);

		if (trigger?.kind !== "webhook" || !trigger.secret || !sameSecret(trigger.secret, secret)) return false;
		if (!text.trim()) throw botError("The webhook body is empty.");
		const conversation = trigger.channelId
			? (await this.triggerTarget(triggerId)).conversation
			: await this.webhookConversation(trigger, name);

		await this.agent.trigger({
			conversation,
			triggerId: trigger.id,
			triggerName: trigger.name,
			ownerUserId: trigger.ownerUserId,
			text,
			wait: false,
			kind: "webhook",
		});
		this.track("eryn_webhook_received", { created: !trigger.channelId });

		return { channelId: conversation.channelId };
	}

	/** A conversation a webhook owns, created on the fly for one request. */
	private async webhookConversation(trigger: McpTrigger, name: string | undefined): Promise<Conversation> {
		const channelId = "webhook:" + trigger.id + ":" + randomToken(6);
		const title = name?.trim().slice(0, 80) || trigger.name + " " + new Date().toISOString().slice(0, 16).replace("T", " ");

		await this.hub().bindWebhook(trigger.id, channelId, title);

		return {
			channelId: asConversationId(channelId),
			provider: "webhook",
			connectionId: trigger.id,
			name: title,
		};
	}

	async triggerPrompt(triggerId: string, text: string, wait: boolean): Promise<TriggerPromptResult> {
		const { trigger, conversation } = await this.triggerTarget(triggerId);

		if (!text.trim()) throw botError("The prompt is empty.");

		const result = await this.agent.trigger({
			conversation,
			triggerId: trigger.id,
			triggerName: trigger.name,
			ownerUserId: trigger.ownerUserId,
			text,
			wait,
		});

		this.track("eryn_trigger_prompted", { wait });

		return result;
	}

	async triggerRead(triggerId: string): Promise<TriggerReadResult> {
		const { conversation } = await this.triggerTarget(triggerId);

		return await this.agent.triggerRead(conversation);
	}

	private async publicTrigger(record: McpTrigger, channelName?: string): Promise<PublicTrigger> {
		const { secret, ...rest } = record;
		const personalAccounts = await this.personalAccounts(record.ownerUserId);

		if (record.kind === "webhook") {
			return {
				...rest,
				personalAccounts,
				channelName,
				url:
					this.publicOrigin() +
					WEBHOOK_TRIGGER_PATH +
					[this.serverId, record.id, secret ?? ""].map(encodeURIComponent).join("/"),
			};
		}

		const token = await mintTriggerToken(this.env, this.serverId, record.id);

		if (!token) throw botError("SESSION_SECRET and ENCRYPTION_KEY are not configured.");

		return {
			...rest,
			personalAccounts,
			channelName,
			url: this.publicOrigin() + MCP_TRIGGER_PATH + encodeURIComponent(token),
		};
	}

	/** Every enabled personal MCP server, and whether one console user has connected it. */
	private async personalAccounts(userId: string): Promise<PersonalAccountStatus[]> {
		const links = await this.store.listSealed(KEYS.link, McpLinkSchema);

		return await Promise.all(
			links.flatMap((link) =>
				link.scope === "personal" && link.enabled !== false
					? [
							(async () => ({
								linkId: link.id,
								title: link.title ?? displayName(link.name),
								connected: (await this.linkStore().personal(link.id, userId)) !== undefined,
							}))(),
						]
					: [],
			),
		);
	}

	private async triggerTarget(
		triggerId: string,
	): Promise<{ readonly trigger: McpTrigger; readonly conversation: Conversation }> {
		const trigger = await this.store.plain(KEYS.trigger + triggerId, McpTriggerSchema);

		if (!trigger) throw botError("This trigger is no longer available.");
		const conversation = (await this.conversations()).find(
			(entry) => entry.channelId === trigger.channelId,
		);

		if (!conversation) throw botError("The conversation for this trigger is no longer attached.");

		return { trigger, conversation };
	}

	// --- Conversations -------------------------------------------------------

	/** Every bound conversation, joined with the agent's project for it. */
	async conversations(): Promise<Conversation[]> {
		const [bindings, projects] = await Promise.all([
			this.hub().channels(),
			this.store.listPlain(KEYS.project, ProjectSchema),
		]);
		const byChannel = new Map(projects.map((project) => [project.channelId, project]));

		return bindings.map((binding) => ({
			...byChannel.get(binding.externalId),
			channelId: binding.externalId,
			provider: binding.provider,
			connectionId: binding.connectionId,
			name: binding.name,
			rules: binding.rules,
		}));
	}

	private async project(channelId: string): Promise<Project | undefined> {
		return await this.store.plain(KEYS.project + channelId, ProjectSchema);
	}

	async attach(connectionId: string, channelId: string, name?: string): Promise<void> {
		const binding = await this.hub().bind(asConnectionId(connectionId), asConversationId(channelId), name);

		await this.agent.attachChannel({
			channelId: binding.externalId,
			provider: binding.provider,
			connectionId: binding.connectionId,
			name: binding.name,
		});
		await this.ctx.storage.setAlarm(Date.now() + AWAKE_MS);
	}

	async detach(channelId: string): Promise<void> {
		const project = await this.project(channelId);

		await this.store.remove(KEYS.project + channelId);
		await this.hub().unbind(channelId);
		if (project) await this.agent.detach(project).catch(() => undefined);
	}

	/** Replace one conversation's rule overrides, or clear them. */
	async setConversationRules(channelId: string, rules: readonly Rule[]): Promise<void> {
		await this.hub().setConversationRules(channelId, rules);
	}

	async interrupt(channelId: string): Promise<boolean> {
		const stopped = await this.agent.interrupt(channelId);

		this.track("eryn_conversation_interrupted");

		return stopped;
	}

	async compact(channelId: string): Promise<boolean> {
		const compacted = await this.agent.compact(channelId);

		this.track("eryn_conversation_compacted");

		return compacted;
	}

	async command(channelId: string, name: string, text: string): Promise<boolean> {
		const started = await this.agent.command(channelId, name, text);

		this.track("eryn_command_invoked", { command: name });

		return started;
	}

	async commands(channelId: string): Promise<Array<{ name: string; description?: string }>> {
		return await this.agent.commands(channelId);
	}

	async automations(): Promise<Automation[]> {
		const host = await this.agent.ensureHost();
		const automations: Automation[] = [];

		for (const conversation of await this.conversations()) {
			if (!conversation.sessionID) continue;
			const listed = await host.experimental.automation.list({ sessionID: conversation.sessionID }).catch(() => []);

			for (const automation of listed) {
				automations.push({
					channelId: conversation.channelId,
					channelName: conversation.name,
					id: automation.id,
					name: automation.name,
					status: automation.status,
					runCount: automation.runCount,
				});
			}
		}

		return automations;
	}

	async automationAction(automationID: string, action: "pause" | "resume" | "delete"): Promise<void> {
		const automation = (await this.agent.ensureHost()).experimental.automation;

		await automation[action]({ automationID }).catch((error: unknown) => {
			throw botError(describeError(error));
		});
	}

	// --- Inbound and approvals -----------------------------------------------

	/**
	 * The one path every normalised inbound message takes, whatever surface it
	 * came from.
	 *
	 * An approval or form answer is consumed first, so it never reaches the event
	 * log or the agent. Hub then checks access, records the message, and
	 * publishes it to the agent's MCP watch. Last, a conversation without a
	 * watch yet is prompted directly; once the watch exists the event drives the
	 * turn and `prompt` stands down.
	 */
	async inbound(
		message: InboundMessage,
	): Promise<"consumed" | "ignored" | "withheld" | "fast" | "prompted" | "published"> {
		// Asking to link a number is the one message that is not a turn. SendBlue
		// has already proved which number sent it, so the reply is a one-time
		// link to finish in the browser, texted back to that number alone.
		if (message.provider === "imessage" && IMESSAGE_LINK.test(message.text)) {
			await this.answerLinkRequest(message);

			return "consumed";
		}

		if (message.provider === "imessage" && IMESSAGE_UNLINK.test(message.text)) {
			await this.answerUnlinkRequest(message);

			return "consumed";
		}

		if (message.text && (await this.agent.consumeText(message.channel, message.text, message.author.id))) {
			return "consumed";
		}

		const experiments = await experimentState(this.env, this.store, (await this.settings()).timeZone);

		if (experiments.replyGate.enabled || experiments.fastTools.enabled) {
			return await inboundWithExperiments(
				{
					env: this.env,
					storage: this.ctx.storage,
					hub: () => this.hub(),
					prompt: async (inbound) => await this.agent.prompt(inbound),
					track: (event, properties) => this.track(event, properties),
				},
				message,
				experiments,
			);
		}

		if (!(await this.hub().ingest(message))) return "ignored";
		const providers = await this.store.listSealed(KEYS.provider, ProviderConnectionSchema);

		// Without any inference credential the agent cannot answer, and silence
		// looks like a broken bot. Say what is missing once a minute instead.
		if (providers.length === 0 && message.connectionId) {
			const last = this.inferenceNotices.get(message.channel) ?? 0;

			if (Date.now() - last > 60_000) {
				this.inferenceNotices.set(message.channel, Date.now());
				await this.hub()
					.sendDirect(
						message.connectionId,
						message.channel,
						"I don't have a model connected yet. Open this server's Inference page in the Eryn console and sign in to a provider.",
					)
					.catch((error: unknown) => log("server", "could not send the inference notice: " + describeError(error)));
			}

			return "prompted";
		}

		return (await this.agent.prompt(message)) ? "prompted" : "published";
	}

	/** Answer "link" from an iMessage number with a link to finish in the browser. */
	private async answerLinkRequest(message: InboundMessage): Promise<void> {
		const connectionId = message.connectionId;
		let text: string;

		try {
			const claim = await control(this.env).startIdentityClaim("imessage", message.author.id);

			text =
				claim.status === "linked"
					? "This number is already linked to an Eryn account. Text unlink first to move it to another one."
					: "Open this link to link this number to your Eryn account: " +
						this.publicOrigin() +
						IDENTITY_LINK_PATH +
						claim.token +
						"\n\nIt works once, for 15 minutes.";

			if (claim.status === "pending") this.track("eryn_identity_link_started", { kind: "imessage" });
		} catch (error) {
			log("server", "could not start an iMessage link: " + describeError(error));
			text = "Eryn could not start linking this number. Try again in a minute.";
		}

		if (!connectionId) return;
		await this.hub()
			.sendDirect(connectionId, message.author.id, text)
			.catch((error: unknown) => log("server", "could not answer an iMessage link: " + describeError(error)));
	}

	/** Answer "unlink" from an iMessage number: SendBlue proved the number, so it is unlinked at once. */
	private async answerUnlinkRequest(message: InboundMessage): Promise<void> {
		let text: string;

		try {
			const removed = await control(this.env).unlinkIdentity("imessage", message.author.id);

			text = removed
				? "Unlinked. Messages from this number no longer speak as your Eryn account."
				: "This number is not linked to an Eryn account.";
			if (removed) this.track("eryn_identity_unlinked", { kind: "imessage" });
		} catch (error) {
			log("server", "could not unlink an iMessage number: " + describeError(error));
			text = "Eryn could not unlink this number. Try again in a minute.";
		}

		if (!message.connectionId) return;
		await this.hub()
			.sendDirect(message.connectionId, message.author.id, text)
			.catch((error: unknown) => log("server", "could not answer an iMessage unlink: " + describeError(error)));
	}

	/** A SendBlue `receive` webhook, already routed to this server by the Worker. */
	async sendblueWebhook(connectionId: string, token: string, payload: unknown): Promise<void> {
		const secret = await this.hub().webhookToken(connectionId);

		if (!secret || !sameSecret(secret, token)) throw botError("Bad webhook token.");
		const message = parseWebhook(payload, connectionId);

		// SendBlue retries a slow webhook, so the turn runs after the answer.
		if (message) {
			this.ctx.waitUntil(
				this.inbound(message).catch((error: unknown) => log("server", "could not handle a webhook: " + describeError(error))),
			);
		}
	}

	/**
	 * Tell a conversation that a job it queued on one of its speaker's machines
	 * finished. The agent gets a short note and can mention the result; a
	 * conversation that is gone is ignored.
	 */
	async machineJobFinished(input: {
		readonly channel: string;
		readonly sessionID?: string;
		readonly job: { readonly id: string; readonly status: string; readonly result?: unknown; readonly error?: string };
		readonly machineName: string;
	}): Promise<void> {
		const result = input.job.error ?? jobResultText(input.job.result);
		const text = [
			"Machine job " + input.job.id + " on " + input.machineName + " finished: " + input.job.status + ".",
			result ? "Result: " + result : "",
			"Tell the people in this conversation if it matters.",
		]
			.filter((line) => line !== "")
			.join("\n");

		await this.agent.machineFinished({ channel: input.channel, sessionID: input.sessionID, text });
	}

	async approval(approvalId: string, decision: "once" | "always" | "block", userId?: string): Promise<boolean> {
		return await this.agent.replyApproval(approvalId, decision, userId);
	}

	async formDefinition(approvalId: string): Promise<{ title: string; fields: readonly ApprovalField[] } | undefined> {
		return this.agent.formDefinition(approvalId);
	}

	async formSubmit(approvalId: string, values: Record<string, string>, userId?: string): Promise<boolean> {
		const submitted = await this.agent.submitForm(approvalId, values, userId);

		if (submitted) this.track("eryn_form_submitted");

		return submitted;
	}

	// --- Connections ---------------------------------------------------------

	/** Every connection, messaging and MCP triggers together, without access filtering. */
	private async connectionRows(): Promise<ConnectionView[]> {
		const [connections, triggers] = await Promise.all([
			this.hub().publicConnections(),
			this.triggers(),
		]);
		const { origin } = this;
		const messaging: ConnectionView[] = connections.map((connection) => {
			const common = {
				id: connection.id,
				name: connection.name,
				createdAt: connection.createdAt,
				scope: connection.scope,
				fallbackRoleId: connection.fallbackRoleId,
				ownerUserId: connection.ownerUserId,
			};

			if (connection.kind === "discord") {
				return {
					...common,
					kind: "discord",
					summary: connection.discord?.guildName ?? connection.discord?.guildId ?? "Discord",
					discord: connection.discord,
				};
			}

			const token = connection.imessage?.webhookToken;
			const webhookUrl =
				origin && token
					? origin + "/webhooks/sendblue/" + this.serverId + "/" + connection.id + "?token=" + token
					: undefined;

			return {
				...common,
				kind: "imessage",
				summary: connection.imessage?.fromNumber ?? "iMessage",
				imessage: {
					fromNumber: connection.imessage?.fromNumber ?? "",
					webhookUrl,
				},
			};
		});
		const mcp: ConnectionView[] = triggers.map((trigger) => ({
			id: trigger.id,
			kind: trigger.kind ?? "mcp",
			name: trigger.name,
			createdAt: trigger.createdAt,
			summary:
				trigger.channelName ??
				trigger.channelId ??
				(trigger.kind === "webhook" ? "Creates a new conversation per request" : "No conversation"),
			scope: "shared",
			ownerUserId: trigger.ownerUserId,
			trigger,
		}));

		return [...messaging, ...mcp].sort((left, right) => left.createdAt - right.createdAt);
	}

	/**
	 * Every connection the viewer may see.
	 *
	 * A personal connection belongs to the member who added it, so it is listed
	 * only for them and for an admin. Without a viewer, only shared rows show.
	 */
	async connectionViews(viewerUserId?: string): Promise<ConnectionView[]> {
		const rows = await this.connectionRows();
		const admin = viewerUserId ? (await this.access(viewerUserId)).admin : false;

		return rows.filter(
			(row) => row.scope !== "personal" || admin || (viewerUserId !== undefined && row.ownerUserId === viewerUserId),
		);
	}

	/** One connection for an internal caller that already checked access. */
	async connectionView(id: string): Promise<ConnectionView | undefined> {
		return (await this.connectionRows()).find((connection) => connection.id === id);
	}

	/** Add a new SendBlue account/number as its own connection. */
	async addImessageConnection(
		input: SendBlueInput & { readonly ownerUserId: string; readonly scope: ConnectionScope },
	): Promise<ConnectionView> {
		if (!input.apiKeyId.trim() || !input.apiSecret.trim() || !input.fromNumber.trim()) {
			throw botError("SendBlue needs an API key id, secret, and number.");
		}
		const connection = await this.hub().addImessageConnection(input);

		return await this.requireConnectionView(connection.id);
	}

	async updateImessageConnection(id: string, input: SendBlueUpdateInput): Promise<ConnectionView> {
		await this.hub().updateImessageConnection(id, input);

		return await this.requireConnectionView(id);
	}

	/** Move a messaging connection between shared and personal. */
	async setConnectionScope(id: string, scope: ConnectionScope): Promise<ConnectionView> {
		if (id.startsWith("trg_")) throw botError("An MCP trigger is always shared.");

		await this.hub().setConnectionScope(id, scope);

		return await this.requireConnectionView(id);
	}

	/** Set or clear the fallback role of a shared messaging connection. */
	async setConnectionFallbackRole(id: string, roleId: RoleId | undefined): Promise<ConnectionView> {
		if (id.startsWith("trg_")) throw botError("A trigger always speaks as the person who made it.");
		const connection = await this.requireConnectionView(id);

		if (connection.kind === "mcp" || connection.kind === "webhook") {
			throw botError("A trigger always speaks as the person who made it.");
		}
		if (roleId) {
			const policy = await this.policy();

			if (!policy.roles.some((role) => role.id === roleId)) throw botError("Choose a role that exists.");
		}
		await this.hub().setConnectionFallbackRole(id, roleId);

		return await this.requireConnectionView(id);
	}

	/** Map a Discord role to an Eryn role on one Discord connection. */
	async setDiscordRoleMapping(
		connectionId: string,
		discordRoleId: string,
		roleId: string,
		label?: string,
	): Promise<ConnectionView> {
		const connection = await this.requireConnectionView(connectionId);

		if (connection.kind !== "discord" || !connection.discord) throw botError("That Discord server is no longer connected.");
		if (discordRoleId === (connection.discord.guildId as string)) {
			throw botError("Use the fallback role for @everyone instead of mapping it as a Discord role.");
		}
		const policy = await this.policy();
		const chosen = policy.roles.find((role) => role.id === roleId);

		if (!chosen) throw botError("Choose an Eryn role that exists.");
		const mapping: DiscordRoleMapping = {
			discordRoleId: asDiscordRoleId(discordRoleId),
			roleId: chosen.id,
			label: label || discordRoleId,
		};

		await this.hub().setDiscordRoleMapping(connectionId, mapping);

		return await this.requireConnectionView(connectionId);
	}

	/** Remove a Discord role mapping from a Discord connection. */
	async removeDiscordRoleMapping(connectionId: string, discordRoleId: string): Promise<ConnectionView> {
		const connection = await this.requireConnectionView(connectionId);

		if (connection.kind !== "discord" || !connection.discord) throw botError("That Discord server is no longer connected.");
		await this.hub().removeDiscordRoleMapping(connectionId, asDiscordRoleId(discordRoleId));

		return await this.requireConnectionView(connectionId);
	}

	/**
	 * Fetch the guild name and icon for connections made before the console
	 * stored them. An empty icon marks a guild checked with no icon, so the
	 * page does not ask Discord again on every load.
	 */
	async refreshDiscordProfiles(): Promise<void> {
		const token = optional(this.env, "DISCORD_BOT_TOKEN");

		if (!token) return;
		const rest = discordRest(token);
		const connections = (await this.hub().publicConnections()).filter(
			(connection) => connection.kind === "discord" && connection.discord?.guildIcon === undefined,
		);

		await Promise.all(
			connections.map(async (connection) => {
				if (!connection.discord) return;
				const info = await rest.guildInfo(connection.discord.guildId).catch(() => undefined);

				if (!info) return;
				await this.hub()
					.setDiscordProfile(connection.id, {
						guildName: info.name,
						guildIcon: info.icon ?? "",
					})
					.catch(() => undefined);
			}),
		);
	}

	/** Set the note shown beside a Discord connection's guild name. */
	async setConnectionNote(id: string, note: string | undefined): Promise<ConnectionView> {
		if (id.startsWith("trg_")) throw botError("A trigger has no note.");

		await this.hub().setDiscordNote(id, note);

		return await this.requireConnectionView(id);
	}

	async renameConnection(id: string, name: string): Promise<ConnectionView> {
		if (id.startsWith("trg_")) await this.renameTrigger(id, name);
		else await this.hub().renameConnection(id, name);

		return await this.requireConnectionView(id);
	}

	/**
	 * Bind a Discord guild as a new connection. The Worker calls this only after
	 * Discord's OAuth flow proved the installer may manage `guildId`.
	 */
	async connectDiscord(
		guildId: string,
		guildName: string | undefined,
		installerDiscordId: string,
		ownerUserId: string,
		scope: ConnectionScope,
	): Promise<void> {
		// OAuth names the guild but does not return its icon. The bot can read
		// it, and the console uses it as the connection's logo.
		const info = await discordRest(optional(this.env, "DISCORD_BOT_TOKEN") ?? "")
			.guildInfo(guildId)
			.catch(() => undefined);
		const connection = await this.hub().addDiscordConnection({
			guildId: asGuildId(guildId),
			guildName: guildName ?? info?.name,
			guildIcon: info?.icon,
			installerDiscordId,
			ownerUserId,
			scope,
		});

		await registerGuild(this.env, guildId, this.serverId, connection.id);
		// The socket may be idle with no guild to serve; this one needs it now.
		this.ctx.waitUntil(fromObject(this.env).gateway().wake().catch(() => undefined));
	}

	/** Remove a connection, its conversations, and any triggers that pointed at them. */
	async removeConnection(id: string): Promise<void> {
		if (id.startsWith("trg_")) {
			await this.removeTrigger(id);

			return;
		}

		const removed = await this.hub().removeConnection(id);
		const triggers = await this.store.listPlain(KEYS.trigger, McpTriggerSchema);

		for (const channel of removed.channels) {
			const project = await this.project(channel);

			await this.store.remove(KEYS.project + channel);
			if (project) await this.agent.detach(project).catch(() => undefined);
			for (const trigger of triggers.filter((entry) => entry.channelId === channel)) {
				await this.store.remove(KEYS.trigger + trigger.id);
			}
		}

		if (removed.guildId) await unregisterGuild(this.env, removed.guildId, this.serverId);
	}

	private async requireConnectionView(id: string): Promise<ConnectionView> {
		const connection = await this.connectionView(id);

		if (!connection) throw botError("That connection does not exist.");

		return connection;
	}

	private async discordDirectoryFor(guildId: string): Promise<DiscordDirectory> {
		const rest = discordRest(optional(this.env, "DISCORD_BOT_TOKEN") ?? "");

		try {
			const [channels, roles] = await Promise.all([rest.guildChannels(guildId), rest.guildRoles(guildId)]);

			return {
				channels: channels
					.filter((channel) => (channel.type ?? 0) === 0 || (channel.type ?? 0) === 5)
					.map((channel) => ({ id: channel.id, name: channel.name ?? channel.id })),
				roles: roles.map((role) => ({ id: role.id, name: role.name })),
			};
		} catch (error) {
			throw botError("Discord could not be reached: " + describeError(error));
		}
	}

	/** Channels and roles for every Discord connection, keyed by connection id. */
	async discordDirectories(): Promise<Record<string, DiscordDirectory>> {
		const connections = (await this.hub().publicConnections()).filter(
			(connection) => connection.kind === "discord" && connection.discord,
		);
		const entries = await Promise.all(
			connections.map(async (connection) => {
				try {
					return [
						connection.id,
						await this.discordDirectoryFor(connection.discord?.guildId ?? ""),
					] as const;
				} catch (error) {
					log("server", "could not read Discord directory for " + connection.id + ": " + describeError(error));

					return [connection.id, { channels: [], roles: [] }] as const;
				}
			}),
		);

		return Object.fromEntries(entries);
	}

	// --- Access policy --------------------------------------------------------

	/** The access policy lives in Hub, which checks every inbound message against it. */
	async policy(): Promise<AccessPolicy> {
		return await this.hub().policy();
	}

	/**
	 * Replace the policy.
	 *
	 * The console sends a whole policy, so the rules that make it coherent are
	 * checked here: every referenced role exists, the built-in roles survive,
	 * and the server owner stays a member with the owner role. An invalid edit
	 * is refused rather than stored.
	 */
	async setPolicy(policy: AccessPolicy): Promise<AccessPolicy> {
		const settings = await this.settings();
		const ids = new Set(policy.roles.map((role) => role.id));
		const builtins = builtinRoles();

		for (const role of builtins) {
			if (!ids.has(role.id)) throw botError(`The built-in role "${role.name}" cannot be removed.`);
		}

		for (const role of policy.roles) {
			if (role.builtin === true && !builtins.some((entry) => entry.id === role.id)) {
				throw botError(`Only the built-in roles can be marked built in; "${role.name}" cannot.`);
			}
		}

		if (!ids.has(policy.defaultRoleId)) throw botError(`The default role "${policy.defaultRoleId}" does not exist.`);

		for (const member of policy.members) {
			if (!ids.has(member.roleId)) throw botError(`The role "${member.roleId}" given to ${member.email} does not exist.`);
		}
		const connections = await this.hub().publicConnections();

		for (const connection of connections) {
			if (connection.fallbackRoleId && !ids.has(connection.fallbackRoleId)) {
				throw botError(`The fallback role "${connection.fallbackRoleId}" on ${connection.name} does not exist.`);
			}
			for (const mapping of connection.discord?.roleMappings ?? []) {
				if (!ids.has(mapping.roleId)) {
					throw botError(`The role "${mapping.roleId}" mapped to ${mapping.label ?? mapping.discordRoleId} does not exist.`);
				}
			}
		}

		const owner = policy.members.find((member) => member.userId === settings.ownerId);

		if (!owner || (owner.roleId as string) !== "owner") {
			throw botError("The server owner must stay a member with the owner role.");
		}

		const next: AccessPolicy = { ...policy, updatedAt: Date.now() };

		await this.hub().setPolicy(next);

		return next;
	}

	/** What a console user may do here: open the server, configure it, or neither. */
	async access(userId: string): Promise<ServerAccess> {
		const [settings, policy] = await Promise.all([this.settings(), this.policy()]);
		const owner = settings.ownerId !== "" && settings.ownerId === userId;
		const member = policy.members.find((entry) => entry.userId === userId);
		const roleId = member?.roleId ?? (owner ? asRoleId("owner") : undefined);
		const role = roleId ? roleFor(policy, roleId) : undefined;
		const admin = owner || (role !== undefined && mayAdmin(role.rules));
		const access: Mutable<ServerAccess> = { member: owner || member !== undefined, admin, owner };

		if (roleId) access.roleId = roleId;

		return access;
	}

	/** The server's members, with the email each was invited by. */
	async members(): Promise<Member[]> {
		return [...(await this.policy()).members];
	}

	/** Invite an email to the server, creating the account if it is new. */
	async addMember(email: string, roleId: RoleId): Promise<Member> {
		const policy = await this.policy();

		if (!policy.roles.some((role) => role.id === roleId)) throw botError("Choose a role that exists.");
		const user = await control(this.env).ensureUser(email);

		await control(this.env).addMembership(user.id, this.serverId);
		const member: Member = { userId: user.id, email: user.email, roleId, addedAt: Date.now() };
		const members = policy.members.filter((entry) => entry.userId !== user.id);

		await this.hub().setPolicy({ ...policy, members: [...members, member], updatedAt: Date.now() });

		return member;
	}

	/** Change one member's role. The owner stays the owner. */
	async setMemberRole(userId: string, roleId: RoleId): Promise<void> {
		const [settings, policy] = await Promise.all([this.settings(), this.policy()]);

		if (!policy.roles.some((role) => role.id === roleId)) throw botError("Choose a role that exists.");
		const member = policy.members.find((entry) => entry.userId === userId);

		if (!member) throw botError("That person is not a member of this server.");
		if (userId === settings.ownerId && roleId !== asRoleId("owner")) {
			throw botError("The server owner must keep the owner role.");
		}

		const members = policy.members.map((entry) => (entry.userId === userId ? { ...entry, roleId } : entry));

		await this.hub().setPolicy({ ...policy, members, updatedAt: Date.now() });
	}

	/** Remove a member. The owner cannot be removed, because the server needs one. */
	async removeMember(userId: string): Promise<void> {
		const [settings, policy] = await Promise.all([this.settings(), this.policy()]);

		if (userId === settings.ownerId) throw botError("The server owner cannot be removed.");

		const members = policy.members.filter((entry) => entry.userId !== userId);

		if (members.length === policy.members.length) return;
		await this.hub().setPolicy({ ...policy, members, updatedAt: Date.now() });
		await control(this.env).removeMembership(userId, this.serverId);
	}
}

