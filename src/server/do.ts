/**
 * One Eryn server: settings, inference credentials, MCP links, config, and the
 * OpenCode host. Messaging lives in Hub; this object decides what the agent
 * can do and where its files are, and is the one path every inbound message
 * takes on its way to the agent.
 */

import { capture } from "../analytics.ts";
import type { AnalyticsValue } from "../analytics.ts";
import { DEFAULT_MODEL, KEYS, configuredOrigin, log, optional } from "../config.ts";
import { sameSecret } from "../crypto.ts";
import { newId } from "../core/ids.ts";
import { SERVER_ROOT } from "../core/paths.ts";
import type { PermissionOverrides, RoleMapping, RoleProfile, ServerPolicy } from "../core/policy.ts";
import { McpLinkSchema, ProviderConnectionSchema, ServerSettingsSchema } from "../core/schema.ts";
import type {
	InboundMessage,
	McpLink,
	ProviderKind,
	PublicLink,
	ServerSettings,
} from "../core/schema.ts";
import { recordStore } from "../core/store.ts";
import type { RecordStore } from "../core/store.ts";
import { discordRest } from "../discord/api.ts";
import { botError, describeError } from "../errors.ts";
import { isHeaderName } from "../mcp/credentials.ts";
import { beginAuthorization, finishAuthorization, refreshLink, refreshLinks, testLink } from "../mcp/links.ts";
import type { LinkStore } from "../mcp/links.ts";
import type { ProbeOptions, ProbeResult } from "../mcp/probe.ts";
import type { Mutable } from "../mutable.ts";
import { MCP_TRIGGER_PATH } from "../mcp/paths.ts";
import { mintTriggerToken } from "../mcp/token.ts";
import { PendingMcpAuthSchema } from "../mcp/types.ts";
import { fromObject } from "../platform/clients.ts";
import { RpcObject } from "../platform/object.ts";
import { parseWebhook } from "../providers/imessage.ts";
import type { ChannelRef } from "../providers/types.ts";
import { ServerAgent } from "./agent.ts";
import type { ApprovalField } from "./approvals.ts";
import {
	addConfigurationPlugin as addPluginSource,
	readConfiguration,
	removeConfigurationPlugin as removePluginSource,
	saveConfiguration as saveConfigurationDocument,
} from "./configuration.ts";
import type { ConfigurationPlugin, ServerConfiguration } from "./configuration.ts";
import { McpTriggerSchema, PendingOAuthSchema, ProjectSchema } from "./models.ts";
import type {
	Conversation,
	McpTrigger,
	PendingOAuth,
	Project,
	PublicTrigger,
	TriggerPromptResult,
	TriggerReadResult,
} from "./models.ts";
import { seedServer } from "./seed.ts";

const AWAKE_MS = 2 * 60_000;

/** How long after its last call a server with a live host counts as busy. */
const BUSY_MS = 5 * 60_000;

/** A connection as the console lists it: messaging or MCP trigger. */
export interface ConnectionView {
	readonly id: string;
	readonly kind: ProviderKind | "mcp";
	readonly name: string;
	readonly createdAt: number;
	readonly summary: string;
	readonly discord?: { readonly guildId: string; readonly guildName?: string };
	readonly imessage?: {
		readonly fromNumber: string;
		readonly ownerNumber?: string;
		readonly webhookUrl?: string;
	};
	readonly trigger?: PublicTrigger;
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
}

/** One server the embedded host reports. */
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
	readonly policy: ServerPolicy;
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
	readonly scope?: string;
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

export interface PolicyInput {
	readonly defaultProfileId?: string;
	readonly roles?: readonly RoleMapping[];
	readonly profiles?: readonly RoleProfile[];
	readonly channelOverrides?: Readonly<Record<string, PermissionOverrides>>;
}

export interface SendBlueInput {
	readonly name?: string;
	readonly apiKeyId: string;
	readonly apiSecret: string;
	readonly fromNumber: string;
	readonly ownerNumber?: string;
}

export interface SendBlueUpdateInput {
	readonly name?: string;
	readonly apiKeyId?: string;
	readonly apiSecret?: string;
	readonly fromNumber?: string;
	readonly ownerNumber?: string;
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

function publicLink(link: McpLink): PublicLink {
	const { token, oauth, ...rest } = link;
	const result: Mutable<PublicLink> = {
		...rest,
		credential: oauth ? "oauth" : token ? "token" : "none",
	};

	if (!result.scope && oauth?.scope) result.scope = oauth.scope;

	return result;
}

export class Server extends RpcObject {
	private readonly serverId: string;
	private readonly store: RecordStore;
	private readonly agent: ServerAgent;
	private inFlight = 0;
	private lastActivityAt = Date.now();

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
			connections: async () => await this.store.listSealed(KEYS.provider, ProviderConnectionSchema),
			links: async () => await this.linksForHost(),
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
	private track(event: string, properties: Record<string, AnalyticsValue> = {}): void {
		this.ctx.waitUntil(capture(this.env, event, properties, { serverId: this.serverId }));
	}

	private async settings(): Promise<ServerSettings> {
		return (
			(await this.store.plain(KEYS.server, ServerSettingsSchema)) ?? {
				id: this.serverId,
				name: "Eryn",
				ownerId: "",
				model: DEFAULT_MODEL,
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
		};
	}

	private async linksForHost(): Promise<McpLink[]> {
		return await refreshLinks(this.linkStore(), await this.store.listSealed(KEYS.link, McpLinkSchema));
	}

	private publicOrigin(): string {
		const origin = this.origin ?? configuredOrigin(this.env);

		if (!origin) throw botError("Eryn does not know its public URL yet. Open the site once.");

		return origin;
	}

	// --- Server --------------------------------------------------------------

	async init(id: string, name: string, ownerId: string): Promise<ServerSettings> {
		const now = Date.now();
		const existing = await this.store.plain(KEYS.server, ServerSettingsSchema);
		const settings = {
			id,
			name,
			ownerId,
			model: existing?.model ?? DEFAULT_MODEL,
			createdAt: existing?.createdAt ?? now,
			updatedAt: now,
		};

		await this.store.putPlain(KEYS.server, ServerSettingsSchema, settings);
		await seedServer(this.ctx.storage, this.serverId);
		await this.ctx.storage.setAlarm(Date.now() + AWAKE_MS);

		return settings;
	}

	async wake(): Promise<{ ready: boolean }> {
		await this.agent.wake().catch((error: unknown) => log("server", describeError(error)));
		await this.ctx.storage.setAlarm(Date.now() + AWAKE_MS);

		return { ready: this.agent.ready() };
	}

	async status(): Promise<ServerStatus> {
		const [settings, connections, conversations, messagingConnections, policy] = await Promise.all([
			this.settings(),
			this.store.listSealed(KEYS.provider, ProviderConnectionSchema),
			this.hub().channels(),
			this.connectionViews(),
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
			mcp: triggers.length,
		};
	}

	async rename(name: string): Promise<ServerSettings> {
		const settings = await this.settings();
		const next = { ...settings, name: name.trim().slice(0, 80) || settings.name, updatedAt: Date.now() };

		await this.store.putPlain(KEYS.server, ServerSettingsSchema, next);
		this.track("server_renamed");

		return next;
	}

	async setModel(model: string): Promise<void> {
		const settings = await this.settings();

		await this.store.putPlain(KEYS.server, ServerSettingsSchema, { ...settings, model, updatedAt: Date.now() });
		await this.agent.refreshModels().catch(() => undefined);
		const slash = model.indexOf("/");

		this.track("model_selected", { provider: slash > 0 ? model.slice(0, slash) : undefined, model });
	}

	async reset(): Promise<number> {
		const removed = await this.store.removePrefix(KEYS.fs);

		await this.store.removePrefix(KEYS.workspaceSeed);
		await seedServer(this.ctx.storage, this.serverId);
		this.track("files_reset", { files_removed: removed });

		return removed;
	}

	// --- Inference -----------------------------------------------------------

	/** The models the host's connected providers offer, as \`provider/model\` ids. */
	async models(): Promise<Array<{ id: string; name: string }>> {
		const host = await this.agent.ensureHost();
		const listed = await host.model.list({ location: { directory: SERVER_ROOT } });

		return listed.data.map((model) => ({ id: model.providerID + "/" + model.modelID, name: model.name }));
	}

	async connectProvider(integrationID: string, key: string): Promise<void> {
		const host = await this.agent.ensureHost();

		try {
			await host.integration.connect.key({ integrationID, key, location: { directory: SERVER_ROOT } });
		} catch (error) {
			throw botError("That key was not accepted: " + describeError(error));
		}

		await this.store.putSealed(KEYS.provider + integrationID, ProviderConnectionSchema, { integrationID, method: "key", key });
		// Console brings its remote MCP servers with the credential. Rebuild so
		// they appear now, not on the next unrelated reload.
		if (integrationID === "opencode") await this.reloadHost("Console connected");
		this.track("inference_connected", { provider: integrationID });
	}

	async disconnect(integrationID: string): Promise<void> {
		await this.store.remove(KEYS.provider + integrationID);
		// Remove the credential from the host too. Disconnecting has to revoke,
		// not just forget: the sealed key otherwise keeps working.
		await this.agent.forgetCredential(integrationID).catch((error: unknown) => {
			log("server", "could not forget the credential: " + describeError(error));
		});
		if (integrationID === "opencode") await this.reloadHost("Console disconnected");
		this.track("inference_disconnected", { provider: integrationID });
	}

	async oauthAttempt(attemptID: string): Promise<PendingOAuth | undefined> {
		const pending = await this.store.plain(KEYS.pendingOAuth, PendingOAuthSchema);

		return pending?.attemptID === attemptID ? pending : undefined;
	}

	async oauthStart(integrationID: string, methodID?: string): Promise<PendingOAuth> {
		const host = await this.agent.ensureHost();

		try {
			const attempt = await host.integration.oauth.connect({
				integrationID,
				methodID: methodID ?? "oauth",
				location: { directory: SERVER_ROOT },
			});
			const pending = {
				integrationID,
				attemptID: attempt.data.attemptID,
				url: attempt.data.url,
				instructions: attempt.data.instructions,
				mode: attempt.data.mode,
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
		await this.store.putSealed(KEYS.provider + integrationID, ProviderConnectionSchema, { integrationID, method: "oauth", key: "" });
		await this.store.remove(KEYS.pendingOAuth);
		if (integrationID === "opencode") await this.reloadHost("Console sign-in finished");
		this.track("inference_connected", { provider: integrationID, method: "oauth" });
	}

	private async reloadHost(reason: string): Promise<void> {
		if (!this.agent.hasHost()) return;

		await this.agent.reload().catch((error: unknown) => {
			log("server", "could not reload after " + reason + ": " + describeError(error));
		});
	}

	// --- MCP links -----------------------------------------------------------

	async links(): Promise<PublicLink[]> {
		return (await this.linksForHost()).map(publicLink);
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
		const enabled = input.enabled ?? true;

		if (auth === "oauth") {
			return await this.startLinkSignIn({
				id: name,
				title,
				description: input.description,
				url,
				enabled,
				catalogueId: input.catalogueId,
				source: input.source ?? "manual",
				scope: input.scope,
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
				scope: input.scope ?? probe.scope,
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
			enabled,
			auth: token ? "token" : "none",
			tools: [...probe.tools],
			checkedAt: Date.now(),
			createdAt: Date.now(),
		};

		if (token) applyTokenShape(link, token, input.header, input.prefix);
		if (input.description) link.description = input.description;
		if (input.catalogueId) link.catalogueId = input.catalogueId;
		if (input.source) link.source = input.source;
		if (input.elicitation) link.elicitation = input.elicitation;

		await this.store.putSealed(KEYS.link + link.id, McpLinkSchema, link);
		await this.reloadLinks();
		this.track("mcp_link_added");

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
				scope: input.scope,
				elicitation: input.elicitation,
			});

			this.track("mcp_oauth_started");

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

		if (input.token !== undefined) {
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
		this.track("mcp_link_updated");
	}

	/** Turn a server on or off without removing its credentials. */
	async setLinkEnabled(id: string, enabled: boolean): Promise<void> {
		const link = await this.store.sealed(KEYS.link + id, McpLinkSchema);

		if (!link) throw botError("That link does not exist.");

		await this.store.putSealed(KEYS.link + id, McpLinkSchema, { ...link, enabled });
		await this.reloadLinks();
		this.track("mcp_link_toggled", { enabled });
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

		await this.store.putSealed(KEYS.link + id, McpLinkSchema, next);
		await this.reloadLinks();
		this.track("mcp_link_disconnected");
	}

	/** Start a fresh OAuth sign-in for an existing OAuth link. */
	async reconnectLink(id: string): Promise<{ signIn: string }> {
		const link = await this.store.sealed(KEYS.link + id, McpLinkSchema);

		if (!link) throw botError("That link does not exist.");

		return await this.startLinkSignIn({
			id: link.name,
			title: link.title ?? displayName(link.name),
			description: link.description,
			url: link.url,
			enabled: link.enabled !== false,
			catalogueId: link.catalogueId,
			source: link.source,
			replaces: link.id,
			scope: link.scope ?? link.oauth?.scope,
			elicitation: link.elicitation,
		});
	}

	async removeLink(id: string): Promise<void> {
		await this.store.remove(KEYS.link + id);
		await this.reloadLinks();
		this.track("mcp_link_removed");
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

		if (!desired || desired === "eryn") throw botError('Choose a name other than "eryn".');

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
	async completeLinkSignIn(attemptId: string, code?: string, error?: string): Promise<{ linkId?: string }> {
		const attempt = await this.store.sealed(KEYS.mcpAuth + attemptId, PendingMcpAuthSchema);

		if (!attempt) throw botError("That sign-in is no longer available.");
		const result = await finishAuthorization(this.linkStore(), attempt, { code, error });

		if (result.status !== "complete") throw botError(result.message ?? "The sign-in did not complete.");
		await this.reloadLinks();
		this.track("mcp_link_added");
		this.track("mcp_oauth_completed");

		return result.link ? { linkId: result.link.id } : {};
	}

	// --- Configuration -------------------------------------------------------

	/** The OpenCode config document and the plugins it lists. */
	async configuration(): Promise<ServerConfiguration> {
		return await readConfiguration(this.ctx.storage);
	}

	/** Validate and store a config document, then restart the host. */
	async saveConfiguration(raw: string): Promise<ServerConfiguration> {
		const plugins = await saveConfigurationDocument(this.ctx.storage, raw);

		await this.reloadConfiguration();
		this.track("configuration_saved", { plugins: plugins.length });

		return { raw, plugins };
	}

	/** Add an npm package or URL to the config's plugin array, then restart. */
	async addConfigurationPlugin(spec: string): Promise<ConfigurationPlugin[]> {
		const plugins = await addPluginSource(this.ctx.storage, spec);

		await this.reloadConfiguration();
		this.track("plugin_added");

		return plugins;
	}

	/** Remove a package or URL from the config's plugin array, then restart. */
	async removeConfigurationPlugin(key: string): Promise<ConfigurationPlugin[]> {
		const plugins = await removePluginSource(this.ctx.storage, key);

		await this.reloadConfiguration();
		this.track("plugin_removed");

		return plugins;
	}

	/** Restart the embedded host from the current files. */
	async reloadConfiguration(): Promise<void> {
		await this.agent.reload();
		this.track("configuration_reloaded");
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
				.map((record) => this.publicTrigger(record, names.get(record.channelId))),
		);
	}

	async addTrigger(name: string, channelId: string): Promise<PublicTrigger> {
		const trimmed = name.trim().slice(0, 80);

		if (!trimmed) throw botError("Give the trigger a name.");
		const conversation = (await this.conversations()).find((entry) => entry.channelId === channelId);

		if (!conversation) throw botError("Choose a conversation that is still attached.");
		const record: McpTrigger = {
			id: newId("trg"),
			name: trimmed,
			channelId,
			createdAt: Date.now(),
		};

		await this.store.putPlain(KEYS.trigger + record.id, McpTriggerSchema, record);
		this.track("trigger_created");

		return await this.publicTrigger(record, conversation.name);
	}

	async renameTrigger(id: string, name: string): Promise<void> {
		const trigger = await this.store.plain(KEYS.trigger + id, McpTriggerSchema);
		const trimmed = name.trim().slice(0, 80);

		if (!trigger) throw botError("That trigger does not exist.");
		if (!trimmed) throw botError("Give the trigger a name.");
		await this.store.putPlain(KEYS.trigger + id, McpTriggerSchema, { ...trigger, name: trimmed });
	}

	async updateTrigger(id: string, name: string, channelId: string): Promise<void> {
		const trigger = await this.store.plain(KEYS.trigger + id, McpTriggerSchema);
		const trimmed = name.trim().slice(0, 80);

		if (!trigger) throw botError("That trigger does not exist.");
		if (!trimmed) throw botError("Give the trigger a name.");
		const conversation = (await this.conversations()).find((entry) => entry.channelId === channelId);

		if (!conversation) throw botError("Choose a conversation that is still attached.");
		await this.store.putPlain(KEYS.trigger + id, McpTriggerSchema, { ...trigger, name: trimmed, channelId });
	}

	async removeTrigger(id: string): Promise<void> {
		await this.store.remove(KEYS.trigger + id);
		this.track("trigger_removed");
	}

	/** Validate a trigger URL before the MCP endpoint serves it. */
	async triggerInfo(triggerId: string): Promise<{ readonly name: string; readonly channelId: string } | undefined> {
		const trigger = await this.store.plain(KEYS.trigger + triggerId, McpTriggerSchema);

		return trigger ? { name: trigger.name, channelId: trigger.channelId } : undefined;
	}

	async triggerPrompt(triggerId: string, text: string, wait: boolean): Promise<TriggerPromptResult> {
		const { trigger, conversation } = await this.triggerTarget(triggerId);

		if (!text.trim()) throw botError("The prompt is empty.");

		const result = await this.agent.trigger({
			conversation,
			triggerId: trigger.id,
			triggerName: trigger.name,
			text,
			wait,
		});

		this.track("trigger_prompted", { wait });

		return result;
	}

	async triggerRead(triggerId: string): Promise<TriggerReadResult> {
		const { conversation } = await this.triggerTarget(triggerId);

		return await this.agent.triggerRead(conversation);
	}

	private async publicTrigger(record: McpTrigger, channelName?: string): Promise<PublicTrigger> {
		const token = await mintTriggerToken(this.env, this.serverId, record.id);

		if (!token) throw botError("SESSION_SECRET and ENCRYPTION_KEY are not configured.");

		return {
			...record,
			channelName,
			url: this.publicOrigin() + MCP_TRIGGER_PATH + encodeURIComponent(token),
		};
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
		}));
	}

	private async project(channelId: string): Promise<Project | undefined> {
		return await this.store.plain(KEYS.project + channelId, ProjectSchema);
	}

	async attach(connectionId: string, channelId: string, name?: string): Promise<void> {
		const binding = await this.hub().bind(connectionId, channelId, name);

		await this.agent.attachChannel({
			channelId,
			provider: binding.provider,
			connectionId: binding.connectionId,
			name: binding.name,
		});
		await this.ctx.storage.setAlarm(Date.now() + AWAKE_MS);
		this.track("channel_attached", { provider: binding.provider });
	}

	async detach(channelId: string): Promise<void> {
		const project = await this.project(channelId);

		await this.store.remove(KEYS.project + channelId);
		await this.hub().unbind(channelId);
		if (project) await this.agent.detach(project).catch(() => undefined);
		this.track("channel_detached");
	}

	async interrupt(channelId: string): Promise<boolean> {
		return await this.agent.interrupt(channelId);
	}

	async compact(channelId: string): Promise<boolean> {
		return await this.agent.compact(channelId);
	}

	async command(channelId: string, name: string, text: string): Promise<boolean> {
		return await this.agent.command(channelId, name, text);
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

		try {
			await automation[action]({ automationID });
		} catch (error) {
			throw botError(describeError(error));
		}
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
	async inbound(message: InboundMessage): Promise<"consumed" | "ignored" | "prompted" | "published"> {
		if (message.text && (await this.agent.consumeText(message.channel, message.text, message.author.id))) {
			return "consumed";
		}

		if (!(await this.hub().ingest(message))) return "ignored";

		return (await this.agent.prompt(message)) ? "prompted" : "published";
	}

	/** A SendBlue `receive` webhook, already routed to this server by the Worker. */
	async sendblueWebhook(connectionId: string | undefined, token: string, payload: unknown): Promise<void> {
		const secret = connectionId ? await this.hub().webhookToken(connectionId) : await this.webhookSecret();

		if (!secret || !sameSecret(secret, token)) throw botError("Bad webhook token.");
		const message = parseWebhook(payload, connectionId ?? "legacy-imessage");

		// SendBlue retries a slow webhook, so the turn runs after the answer.
		if (message) {
			this.ctx.waitUntil(
				this.inbound(message).catch((error: unknown) => log("server", "could not handle a webhook: " + describeError(error))),
			);
		}
	}

	async approval(approvalId: string, decision: "once" | "always" | "block", userId?: string): Promise<boolean> {
		return await this.agent.replyApproval(approvalId, decision, userId);
	}

	async formDefinition(approvalId: string): Promise<{ title: string; fields: readonly ApprovalField[] } | undefined> {
		return this.agent.formDefinition(approvalId);
	}

	async formSubmit(approvalId: string, values: Record<string, string>, userId?: string): Promise<boolean> {
		return await this.agent.submitForm(approvalId, values, userId);
	}

	// --- Connections ---------------------------------------------------------

	/** The SendBlue webhook secret the legacy one-per-kind config used. */
	private async webhookSecret(): Promise<string | undefined> {
		return await this.ctx.storage.get<string>("sendblue:webhook-secret");
	}

	/** Every connection the console lists, messaging and MCP triggers together. */
	async connectionViews(): Promise<ConnectionView[]> {
		const [connections, triggers, legacySecret] = await Promise.all([
			this.hub().publicConnections(),
			this.triggers(),
			this.webhookSecret(),
		]);
		const origin = this.origin ?? configuredOrigin(this.env);
		const messaging: ConnectionView[] = connections.map((connection) => {
			if (connection.kind === "discord") {
				return {
					id: connection.id,
					kind: "discord",
					name: connection.name,
					createdAt: connection.createdAt,
					summary: connection.discord?.guildName ?? connection.discord?.guildId ?? "Discord",
					discord: connection.discord,
				};
			}

			const token = connection.imessage?.webhookToken;
			const webhookUrl =
				origin && token
					? origin + "/webhooks/sendblue/" + this.serverId + "/" + connection.id + "?token=" + token
					: origin && connection.id === "legacy-imessage" && legacySecret
						? origin + "/webhooks/sendblue/" + this.serverId + "?token=" + legacySecret
						: undefined;

			return {
				id: connection.id,
				kind: "imessage",
				name: connection.name,
				createdAt: connection.createdAt,
				summary: connection.imessage?.fromNumber ?? "iMessage",
				imessage: {
					fromNumber: connection.imessage?.fromNumber ?? "",
					ownerNumber: connection.imessage?.ownerNumber,
					webhookUrl,
				},
			};
		});
		const mcp: ConnectionView[] = triggers.map((trigger) => ({
			id: trigger.id,
			kind: "mcp",
			name: trigger.name,
			createdAt: trigger.createdAt,
			summary: trigger.channelName ?? trigger.channelId,
			trigger,
		}));

		return [...messaging, ...mcp].sort((left, right) => left.createdAt - right.createdAt);
	}

	async connectionView(id: string): Promise<ConnectionView | undefined> {
		return (await this.connectionViews()).find((connection) => connection.id === id);
	}

	/** Add a new SendBlue account/number as its own connection. */
	async addImessageConnection(input: SendBlueInput): Promise<ConnectionView> {
		if (!input.apiKeyId.trim() || !input.apiSecret.trim() || !input.fromNumber.trim()) {
			throw botError("SendBlue needs an API key id, secret, and number.");
		}
		const connection = await this.hub().addImessageConnection(input);

		this.track("imessage_connected");

		return await this.requireConnectionView(connection.id);
	}

	async updateImessageConnection(id: string, input: SendBlueUpdateInput): Promise<ConnectionView> {
		await this.hub().updateImessageConnection(id, input);

		return await this.requireConnectionView(id);
	}

	async renameConnection(id: string, name: string): Promise<ConnectionView> {
		if (id.startsWith("trg_")) await this.renameTrigger(id, name);
		else await this.hub().renameConnection(id, name);

		return await this.requireConnectionView(id);
	}

	/**
	 * Bind a Discord guild as a new connection. The Worker calls this only after
	 * Discord's OAuth flow proved `ownerDiscordId` may manage `guildId`.
	 */
	async connectDiscord(guildId: string, guildName: string | undefined, ownerDiscordId: string): Promise<void> {
		const connection = await this.hub().addDiscordConnection(guildId, guildName, ownerDiscordId);

		await fromObject(this.env).gateway().register(guildId, this.serverId, connection.id);
		const policy = await this.policy();

		if (!policy.ownerDiscordId) {
			await this.hub().setPolicy({ ...policy, ownerDiscordId, updatedAt: Date.now() });
		}
		this.track("discord_connected");
	}

	/** Remove a connection, its conversations, and any triggers that pointed at them. */
	async removeConnection(id: string): Promise<void> {
		if (id.startsWith("trg_")) {
			await this.removeTrigger(id);
			this.track("connection_removed", { provider: "mcp" });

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

		if (removed.guildId) await fromObject(this.env).gateway().unregister(removed.guildId);
		if (id === "legacy-imessage") await this.ctx.storage.delete("sendblue:webhook-secret");
		this.track("connection_removed", { provider: removed.kind });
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
	async policy(): Promise<ServerPolicy> {
		return await this.hub().policy();
	}

	async setPolicy(input: PolicyInput): Promise<ServerPolicy> {
		const current = await this.policy();
		const profiles = input.profiles ?? current.profiles;
		const ids = new Set(profiles.map((profile) => profile.id));
		const roles = input.roles ?? current.roles;
		const defaultProfileId = input.defaultProfileId || current.defaultProfileId;
		const missing = roles.find((role) => !ids.has(role.profileId));

		if (missing) throw botError(`The profile "${missing.profileId}" does not exist.`);
		if (!ids.has(defaultProfileId)) throw botError(`The profile "${defaultProfileId}" does not exist.`);
		const next: ServerPolicy = {
			...current,
			defaultProfileId,
			profiles,
			roles,
			channelOverrides: input.channelOverrides ?? current.channelOverrides,
			updatedAt: Date.now(),
		};

		// Decode before storing: the page builds roles from form fields.
		await this.hub().setPolicy(next);
		this.track("permission_changed", { roles: roles.length, default_profile: defaultProfileId });

		return next;
	}
}

