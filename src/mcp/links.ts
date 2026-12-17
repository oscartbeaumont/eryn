/**
 * Linking MCP servers to a guild, including the sign-in half.
 *
 * A link carries a bearer — supplied by an admin, or obtained through the
 * server's own OAuth flow. Keeping both behind the same record is what lets the
 * agent, the test command, and the host config treat every link the same.
 *
 * This module owns the rules around that record; the session object owns its
 * storage and its routes.
 */

import { log, sessionSecret } from "../config.ts";
import { newId } from "../core/ids.ts";
import { randomToken, sign } from "../crypto.ts";
import { describeError } from "../errors.ts";
import type { Mutable } from "../mutable.ts";
import type { ConnectionScope, McpLink, PersonalCredential } from "../core/schema.ts";
import type { PendingMcpAuth } from "./types.ts";
import type {
	exchangeCode as ExchangeCode,
	InitiateInput,
	McpDiscovery,
	McpTokens,
	refreshTokens as RefreshTokens,
} from "./oauth.ts";
import { AUTH_TTL_MS, MCP_CALLBACK_PATH, MCP_START_PATH } from "./paths.ts";
import { probeCredentials } from "./credentials.ts";
import type { ProbeOptions, ProbeResult } from "./probe.ts";

/**
 * The slice of guild storage a link needs.
 *
 * Declared here rather than importing the session's full store, so this module
 * depends only on the records it actually reads and writes.
 */
export interface LinkStore {
	links(): Promise<McpLink[]>;
	getLink(id: string): Promise<McpLink | undefined>;
	putLink(link: McpLink): Promise<void>;
	authAttempts(): Promise<PendingMcpAuth[]>;
	putAuthAttempt(attempt: PendingMcpAuth): Promise<void>;
	removeAuthAttempt(id: string): Promise<void>;
	/** One console user's credential for a personal link. */
	personal(linkId: string, userId: string): Promise<PersonalCredential | undefined>;
	putPersonal(credential: PersonalCredential): Promise<void>;
	removePersonal(linkId: string, userId: string): Promise<void>;
	/** Every user's credential for a personal link, so it can be cleaned up with the link. */
	personals(linkId: string): Promise<PersonalCredential[]>;
}

/** Refresh a token this long before it expires, so a turn never starts on a dead one. */
const REFRESH_SKEW_MS = 60_000;

const DEFAULT_TOKEN_TTL_SECONDS = 3_600;

/** When a token pair obtained now should be considered expired. */
function expiresAt(tokens: McpTokens): number {
	return Date.now() + (tokens.expiresIn ?? DEFAULT_TOKEN_TTL_SECONDS) * 1_000;
}

/** The redirect URI this deployment registers with an external authorization server. */
export function mcpRedirectUri(origin: string): string {
	return `${origin}${MCP_CALLBACK_PATH}`;
}

export interface BeginAuthorizationInput {
	store: LinkStore;
	env: Env;
	serverId: string;
	origin: string;
	name: string;
	title?: string;
	description?: string;
	enabled?: boolean;
	catalogueId?: string;
	source?: McpLink["source"];
	/** An existing link this sign-in replaces, so reconnecting keeps its id. */
	replaces?: string;
	/** The connection scope for a link this sign-in creates; a reconnect keeps the link's own. */
	linkScope?: ConnectionScope;
	/** The console user adding the link, when this sign-in creates one. */
	ownerUserId?: string;
	/**
	 * A sign-in for one user's account on a personal link. The link already
	 * exists and stores only the server and the OAuth client registration; the
	 * token this sign-in returns is stored as that user's credential.
	 */
	personal?: { readonly linkId: string; readonly userId: string };
	/** The sign-in started from a link sent in chat. */
	fromChat?: boolean;
	url: string;
	elicitation?: McpLink["elicitation"];
	resourceMetadataUrl?: string;
	scope?: string;
}

/**
 * Discover, register, and build the authorization URL.
 *
 * There is no state worth keeping outside the attempt record: the client
 * registration, the PKCE verifier, and the resource all travel with it, and the
 * `state` that comes back is a signed pointer to that record.
 */
export async function beginAuthorization(
	input: BeginAuthorizationInput,
): Promise<{ attemptId: string; url: string; startUrl: string }> {
	const secret = sessionSecret(input.env);

	if (!secret) throw new Error("This deployment has no session secret, so a sign-in cannot be completed.");
	// The MCP OAuth client is only needed when someone adds a server.
	const { discover, initiate } = await import("./oauth.ts");
	const discovery = await discover(input.url, input.resourceMetadataUrl);
	const redirectUri = mcpRedirectUri(input.origin);
	const scope = input.scope ?? requestedScope(discovery);
	const attemptId = randomToken(16);
	const state = await sign({ serverId: input.serverId, attemptId }, secret);

	// A personal link is created before anyone signs in, because it holds the
	// server's address and one OAuth client registration shared by every member.
	const personalLink = input.personal ? await input.store.getLink(input.personal.linkId) : undefined;

	if (input.personal && !personalLink) throw new Error("That personal MCP server no longer exists.");

	const initiation: InitiateInput = { discovery, redirectUri, state };

	if (scope) initiation.scope = scope;

	// Reuse the link's registration so "Connect my account" does not create a
	// new OAuth client for every member who signs in.
	if (personalLink?.oauth) {
		initiation.client = { clientId: personalLink.oauth.clientId };

		if (personalLink.oauth.clientSecret) initiation.client.clientSecret = personalLink.oauth.clientSecret;
	}

	const started = await initiate(initiation);

	// The first personal sign-in also records the client it registered, so the
	// next member reuses it and a refresh can keep using it.
	if (personalLink && !personalLink.oauth) {
		const registration: Mutable<NonNullable<McpLink["oauth"]>> = {
			clientId: started.clientId,
			tokenEndpoint: discovery.authorizationServerMetadata.token_endpoint,
			// A registration is not a credential; zero marks it as none.
			expiresAt: 0,
		};

		if (started.clientSecret) registration.clientSecret = started.clientSecret;
		if (discovery.resource) registration.resource = discovery.resource;
		if (scope) registration.scope = scope;

		const current = await input.store.getLink(personalLink.id);

		if (current) await input.store.putLink({ ...current, auth: "oauth", oauth: registration });
	}

	await pruneAttempts(input.store);

	const attempt: Mutable<PendingMcpAuth> = {
		attemptId,
		name: input.name,
		url: input.url,
		state,
		authorizationUrl: started.url,
		clientId: started.clientId,
		tokenEndpoint: discovery.authorizationServerMetadata.token_endpoint,
		resource: discovery.resource,
		codeVerifier: started.codeVerifier,
		redirectUri,
		status: "pending",
		createdAt: Date.now(),
	};

	if (input.title) attempt.title = input.title;
	if (input.description) attempt.description = input.description;
	if (input.enabled !== undefined) attempt.enabled = input.enabled;
	if (input.catalogueId) attempt.catalogueId = input.catalogueId;
	if (input.source) attempt.source = input.source;
	if (input.replaces) attempt.replaces = input.replaces;
	if (input.elicitation) attempt.elicitation = input.elicitation;

	attempt.linkScope = input.personal ? "personal" : (input.linkScope ?? "shared");

	if (input.ownerUserId) attempt.ownerUserId = input.ownerUserId;
	if (input.personal) attempt.personal = input.personal;
	if (input.fromChat) attempt.fromChat = true;

	if (started.clientSecret) attempt.clientSecret = started.clientSecret;

	if (scope) attempt.scope = scope;

	await input.store.putAuthAttempt(attempt);

	return { attemptId, url: started.url, startUrl: `${input.origin}${MCP_START_PATH}/${state}` };
}

export interface FinishAuthorizationResult {
	status: "complete" | "failed";
	message?: string;
	link?: McpLink;
	tools?: ProbeResult["tools"];
}

/**
 * Complete a started sign-in with the code the browser brought back.
 *
 * The link is only stored once the server has accepted the token, so a failed
 * sign-in never leaves something the agent would try to use.
 */
export async function finishAuthorization(
	store: LinkStore,
	pending: PendingMcpAuth,
	input: { code?: string; error?: string },
): Promise<FinishAuthorizationResult> {
	if (pending.status === "complete" && pending.linkId) {
		const link = await store.getLink(pending.linkId);
		const result: Mutable<FinishAuthorizationResult> = { status: "complete" };

		if (link) result.link = link;

		return result;
	}

	if ((pending.status === "pending" || pending.status === "failed") && Date.now() - pending.createdAt > AUTH_TTL_MS) {
		return await fail(store, pending, "That sign-in expired. Start it again from the server's MCP settings.");
	}

	if (input.error) {
		return await fail(store, pending, "The sign-in was cancelled or refused.");
	}

	if (!input.code) {
		return await fail(store, pending, "The sign-in did not return a code.");
	}

	// A personal sign-in writes one user's credential onto an existing link; it
	// never creates a link or changes the link's own credential.
	if (pending.personal) return await finishPersonal(store, pending, input.code);

	// The name was free when the sign-in started; it may not be now. A
	// reconnect replaces its own link, so its name is not a clash.
	const existing = await store.links();
	const replacement = pending.replaces ? existing.find((link) => link.id === pending.replaces) : undefined;

	if (existing.some((link) => link.name === pending.name && link.id !== replacement?.id)) {
		return await fail(store, pending, `A server named "${pending.name}" is already linked.`);
	}

	const exchanged = await exchangeStoredCode(store, pending, input.code);

	if ("status" in exchanged) return exchanged;

	const tokens = exchanged.tokens;
	const probe = exchanged.probe;
	const link = await storeLink(store, pending, tokens, probe.tools, replacement);
	const storedAttempt: Mutable<PendingMcpAuth> = { ...pending, status: "complete", linkId: link.id };

	await store.putAuthAttempt(storedAttempt);

	return { status: "complete", link, tools: probe.tools };
}

/**
 * Finish a personal sign-in: exchange the code and store the user's credential.
 *
 * The link keeps its registration and gains the tools the probe listed, so the
 * console can describe a personal server before anybody has connected.
 */
async function finishPersonal(
	store: LinkStore,
	pending: PendingMcpAuth,
	code: string,
): Promise<FinishAuthorizationResult> {
	const personal = pending.personal;

	if (!personal) throw new Error("A personal sign-in is missing its target.");

	const link = await store.getLink(personal.linkId);

	if (!link) return await fail(store, pending, "That personal MCP server no longer exists.");

	const exchanged = await exchangeStoredCode(store, pending, code);

	if ("status" in exchanged) return exchanged;

	await storePersonalCredential(store, personal, pending, exchanged.tokens);

	let current = link;

	// The first member to connect teaches the link what the server offers, so
	// listing a personal server no longer needs a credential of its own.
	if (!link.tools?.length) {
		current = { ...link, tools: [...exchanged.probe.tools], checkedAt: Date.now() };
		await store.putLink(current);
	}

	await store.putAuthAttempt({ ...pending, status: "complete", linkId: link.id });

	return { status: "complete", link: current, tools: exchanged.probe.tools };
}

/** Keep the credential a personal sign-in produced, sealed by the caller's store. */
async function storePersonalCredential(
	store: LinkStore,
	personal: NonNullable<PendingMcpAuth["personal"]>,
	pending: PendingMcpAuth,
	tokens: McpTokens,
): Promise<void> {
	const previous = await store.personal(personal.linkId, personal.userId);
	const now = Date.now();

	const oauth: Mutable<NonNullable<PersonalCredential["oauth"]>> = {
		clientId: pending.clientId,
		tokenEndpoint: pending.tokenEndpoint,
		expiresAt: expiresAt(tokens),
	};

	if (pending.clientSecret) oauth.clientSecret = pending.clientSecret;
	if (tokens.refreshToken) oauth.refreshToken = tokens.refreshToken;
	if (pending.resource) oauth.resource = pending.resource;

	const scope = tokens.scope ?? pending.scope;

	if (scope) oauth.scope = scope;

	const credential: Mutable<PersonalCredential> = {
		linkId: personal.linkId,
		userId: personal.userId,
		accessToken: tokens.accessToken,
		oauth,
		createdAt: previous?.createdAt ?? now,
		updatedAt: now,
	};

	await store.putPersonal(credential);
}

/**
 * Exchange the verifier the browser's code came back with, then confirm the
 * server accepts the token it issued.
 *
 * A refusal at either step is the finished attempt, so the caller only stores a
 * link the server itself has accepted.
 */
async function exchangeStoredCode(
	store: LinkStore,
	pending: PendingMcpAuth,
	code: string,
): Promise<{ tokens: McpTokens; probe: ProbeResult } | FinishAuthorizationResult> {
	const { exchangeCode } = await import("./oauth.ts");
	const exchange: Parameters<typeof ExchangeCode>[0] = {
		tokenEndpoint: pending.tokenEndpoint,
		clientId: pending.clientId,
		redirectUri: pending.redirectUri,
		code,
		verifier: pending.codeVerifier,
	};

	if (pending.resource) exchange.resource = pending.resource;

	if (pending.clientSecret) exchange.clientSecret = pending.clientSecret;

	let tokens: McpTokens;

	try {
		tokens = await exchangeCode(exchange);
	} catch (error) {
		log("session", `MCP sign-in for ${pending.url} failed: ${describeError(error)}`);

		return await fail(store, pending, describeError(error));
	}

	const { probeServer } = await import("./probe.ts");
	const probe = await probeServer({ url: pending.url, token: tokens.accessToken });

	if (!probe.ok) {
		return await fail(
			store,
			pending,
			`The sign-in completed, but the server still refused the token: ${probe.error ?? "no reason given"}`,
		);
	}

	return { tokens, probe };
}

/**
 * Build the link from the accepted token and store it, so a failed sign-in
 * never leaves a record the agent would try to use.
 */
async function storeLink(
	store: LinkStore,
	pending: PendingMcpAuth,
	tokens: McpTokens,
	tools: ProbeResult["tools"],
	replacement?: McpLink,
): Promise<McpLink> {
	const scope = tokens.scope ?? pending.scope;

	const oauth: Mutable<NonNullable<McpLink["oauth"]>> = {
		clientId: pending.clientId,
		tokenEndpoint: pending.tokenEndpoint,
		expiresAt: expiresAt(tokens),
	};

	if (pending.clientSecret) oauth.clientSecret = pending.clientSecret;

	if (tokens.refreshToken) oauth.refreshToken = tokens.refreshToken;

	if (scope) oauth.scope = scope;

	if (pending.resource) oauth.resource = pending.resource;

	const linkScope: ConnectionScope =
		pending.linkScope ?? (replacement?.scope === "personal" ? "personal" : "shared");

	const link: Mutable<McpLink> = {
		id: replacement?.id ?? newId("mcp"),
		name: pending.name,
		url: pending.url,
		scope: linkScope,
		token: tokens.accessToken,
		oauth,
		auth: "oauth",
		enabled: pending.enabled ?? replacement?.enabled ?? true,
		tools: [...tools],
		createdAt: replacement?.createdAt ?? Date.now(),
		checkedAt: Date.now(),
	};

	const ownerUserId = pending.ownerUserId ?? replacement?.ownerUserId;

	if (ownerUserId) link.ownerUserId = ownerUserId;
	if (pending.title ?? replacement?.title) link.title = pending.title ?? replacement?.title;
	if (pending.description ?? replacement?.description) {
		link.description = pending.description ?? replacement?.description;
	}
	if (pending.catalogueId ?? replacement?.catalogueId) {
		link.catalogueId = pending.catalogueId ?? replacement?.catalogueId;
	}
	if (pending.source ?? replacement?.source) link.source = pending.source ?? replacement?.source;
	if (pending.elicitation ?? replacement?.elicitation) {
		link.elicitation = pending.elicitation ?? replacement?.elicitation;
	}

	await store.putLink(link);

	return link;
}

/** Mark an attempt failed, so the interaction and the callback say the same thing. */
async function fail(
	store: LinkStore,
	pending: PendingMcpAuth,
	message: string,
): Promise<FinishAuthorizationResult> {
	await store.putAuthAttempt({ ...pending, status: "failed", message });

	return { status: "failed", message };
}

/** One refresh per link, so two routes cannot rotate the same refresh token. */
const refreshes = new Map<string, Promise<McpLink>>();

/**
 * Keep a link's bearer usable.
 *
 * A stored token is refreshed only when it is close to expiry, and a failed
 * refresh leaves the old token in place: the next turn reports the server's own
 * rejection, which is more useful than hiding the link.
 */
export async function refreshLink(store: LinkStore, link: McpLink): Promise<McpLink> {
	const running = refreshes.get(link.id);

	if (running) return await running;
	const refresh = refreshLinkOnce(store, link).finally(() => refreshes.delete(link.id));
	refreshes.set(link.id, refresh);

	return await refresh;
}

async function refreshLinkOnce(store: LinkStore, link: McpLink): Promise<McpLink> {
	const oauth = link.oauth;

	if (!oauth || !oauth.refreshToken) return link;

	if (oauth.expiresAt - Date.now() > REFRESH_SKEW_MS) return link;

	try {
		const { refreshTokens } = await import("./oauth.ts");
		const request: Parameters<typeof RefreshTokens>[0] = {
			tokenEndpoint: oauth.tokenEndpoint,
			clientId: oauth.clientId,
			refreshToken: oauth.refreshToken,
		};

		if (oauth.clientSecret) request.clientSecret = oauth.clientSecret;

		if (oauth.resource) request.resource = oauth.resource;

		const tokens = await refreshTokens(request);

		const oauthNext: Mutable<NonNullable<McpLink["oauth"]>> = {
			...oauth,
			refreshToken: tokens.refreshToken ?? oauth.refreshToken,
			expiresAt: expiresAt(tokens),
		};

		if (tokens.scope) oauthNext.scope = tokens.scope;

		const next: Mutable<McpLink> = { ...link, token: tokens.accessToken, oauth: oauthNext };

		// The admin may have removed the link while the token endpoint was busy.
		// Writing the refreshed record back would resurrect it.
		if (!(await store.getLink(link.id))) return link;
		await store.putLink(next);

		return next;
	} catch (error) {
		log("mcp", `could not refresh the token for ${link.name}: ${describeError(error)}`);

		return link;
	}
}

/** Refresh every link that needs it, leaving the rest untouched. */
export async function refreshLinks(store: LinkStore, links: readonly McpLink[]): Promise<McpLink[]> {
	return await Promise.all(links.map((link) => refreshLink(store, link)));
}

/** One refresh per person per link, so two calls cannot rotate the same refresh token. */
const personalRefreshes = new Map<string, Promise<PersonalCredential>>();

/**
 * Keep one user's personal access token usable.
 *
 * This mirrors {@link refreshLink}: the token is refreshed only when it is
 * close to expiry, a failed refresh leaves the old credential in place, and a
 * link removed while the token endpoint was busy is not resurrected.
 */
export async function refreshPersonal(
	store: LinkStore,
	link: McpLink,
	credential: PersonalCredential,
): Promise<PersonalCredential> {
	const key = link.id + ":" + credential.userId;
	const running = personalRefreshes.get(key);

	if (running) return await running;
	const refresh = refreshPersonalOnce(store, link, credential).finally(() => personalRefreshes.delete(key));
	personalRefreshes.set(key, refresh);

	return await refresh;
}

async function refreshPersonalOnce(
	store: LinkStore,
	link: McpLink,
	credential: PersonalCredential,
): Promise<PersonalCredential> {
	const oauth = credential.oauth;

	if (!oauth || !oauth.refreshToken) return credential;

	if (oauth.expiresAt - Date.now() > REFRESH_SKEW_MS) return credential;

	try {
		const { refreshTokens } = await import("./oauth.ts");
		const request: Parameters<typeof RefreshTokens>[0] = {
			tokenEndpoint: oauth.tokenEndpoint,
			clientId: oauth.clientId,
			refreshToken: oauth.refreshToken,
		};

		if (oauth.clientSecret) request.clientSecret = oauth.clientSecret;
		if (oauth.resource) request.resource = oauth.resource;

		const tokens = await refreshTokens(request);

		const oauthNext: Mutable<NonNullable<PersonalCredential["oauth"]>> = {
			...oauth,
			refreshToken: tokens.refreshToken ?? oauth.refreshToken,
			expiresAt: expiresAt(tokens),
		};

		if (tokens.scope) oauthNext.scope = tokens.scope;

		const next: Mutable<PersonalCredential> = {
			...credential,
			accessToken: tokens.accessToken,
			oauth: oauthNext,
			updatedAt: Date.now(),
		};

		// The user may have disconnected while the token endpoint was busy.
		if (!(await store.personal(link.id, credential.userId))) return credential;
		await store.putPersonal(next);

		return next;
	} catch (error) {
		log("mcp", `could not refresh ${credential.userId}'s token for ${link.name}: ${describeError(error)}`);

		return credential;
	}
}

/** Ask a linked server what it offers, using the credentials the link carries. */
export async function testLink(link: McpLink, timeoutMs?: number): Promise<ProbeResult> {
	const options: ProbeOptions = { url: link.url, ...probeCredentials(link) };

	if (timeoutMs !== undefined) options.timeoutMs = timeoutMs;

	const { probeServer } = await import("./probe.ts");

	return await probeServer(options);
}

/** Drop attempts nobody will finish, so storage does not accumulate verifiers. */
async function pruneAttempts(store: LinkStore): Promise<void> {
	const attempts = await store.authAttempts().catch(() => []);
	const cutoff = Date.now() - AUTH_TTL_MS;

	for (const attempt of attempts) {
		if (attempt.createdAt < cutoff) await store.removeAuthAttempt(attempt.attemptId).catch(() => undefined);
	}
}

/** The narrowest scope the server supports, preferring one it names itself. */
function requestedScope(discovery: McpDiscovery): string | undefined {
	return discovery.scopesSupported.length === 1 ? discovery.scopesSupported[0] : undefined;
}
