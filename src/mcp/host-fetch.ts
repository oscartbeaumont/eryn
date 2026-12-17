/**
 * The fetch OpenCode uses for remote MCP servers.
 *
 * Shared links keep their URL in the host config and their secret here: this
 * fetch recognises the URL, refreshes the token, and adds the header on the way
 * out, so no credential ever reaches a config document. Personal links are
 * served by this process as a stateless MCP server, because a personal server
 * has no shared secret to send: every call is forwarded upstream with the
 * calling user's own credential, resolved from the session behind the turn.
 */

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { CallToolRequestParams, CallToolResult } from "@modelcontextprotocol/client";
import type { Schema } from "effect";

import type { McpLink, PersonalCredential } from "../core/schema.ts";
import { describeError } from "../errors.ts";
import { externalFetch } from "../http.ts";
import { jsonBody, jsonField, stringField, toJsonObject } from "../json.ts";
import { linkHeaders, personalHeaders } from "./credentials.ts";
import { applyElicitation } from "./elicitation.ts";
import { refreshLink, refreshPersonal } from "./links.ts";
import type { LinkStore } from "./links.ts";
import { speakerSubjects } from "./subject.ts";
import type { SubjectSource } from "./subject.ts";

/** The origin personal links are configured with; this fetch answers for it. */
export const PERSONAL_MCP_ORIGIN = "https://personal.mcp.eryn.internal";

/** How long one user's upstream connection is reused before it is rebuilt. */
const PERSONAL_CLIENT_TTL_MS = 120_000;

/**
 * How long the link list is reused between outbound requests.
 *
 * The host fetch sees every request OpenCode makes, including model traffic
 * that has nothing to do with MCP; reloading and unsealing the links for each
 * one would put storage in the path of every token. A change to a link also
 * rebuilds the host, which starts a fresh fetch.
 */
const LINKS_TTL_MS = 2_000;

const UPSTREAM_TIMEOUT_MS = 30_000;

/** The OpenCode `mcp` config entry one link produces. */
export interface McpConfigEntry {
	readonly type: "remote";
	readonly url: string;
	readonly oauth: false;
}

/**
 * The OpenCode `mcp` config entry for a link.
 *
 * A shared link names its real URL and carries no headers: the fetch injects
 * the credential. A personal link is an address this process serves itself, so
 * the host never talks to the upstream server directly.
 */
export function mcpConfigEntry(link: McpLink): McpConfigEntry {
	return {
		type: "remote",
		url:
			link.scope === "personal"
				? PERSONAL_MCP_ORIGIN + "/" + link.id
				: applyElicitation(link.url, link.elicitation),
		oauth: false,
	};
}

/** The speaker behind a session's turn, as a personal call sees them. */
export interface TurnPrincipal extends SubjectSource {
	readonly name: string;
	readonly channel?: string;
}

/**
 * How asking a speaker to connect their account ended.
 *
 * `unavailable` means nobody can be asked: the turn came from a trigger, or the
 * surface cannot reach the person privately. The call then explains where to
 * connect instead of waiting.
 */
export type ConnectionOutcome = "connected" | "unavailable" | "timeout" | "cancelled";

/** A personal call that found no credential and could wait for one. */
export interface ConnectionRequest {
	readonly sessionID: string;
	readonly link: McpLink;
	readonly principal: TurnPrincipal;
	/** Every subject the speaker's credential could be stored under. */
	readonly subjects: readonly string[];
	/** Aborted when the turn is stopped. */
	readonly signal?: AbortSignal;
}

export interface HostFetchOptions {
	/** The server's current enabled links. */
	readonly links: () => Promise<readonly McpLink[]>;
	readonly store: LinkStore;
	/** The speaker behind a session's current turn. */
	readonly principalFor: (sessionID: string) => Promise<TurnPrincipal | undefined>;
	/**
	 * Ask the speaker to connect their account and wait until they have.
	 *
	 * Without it, a call with no credential fails at once with a link to the
	 * console.
	 */
	readonly requestConnection?: (request: ConnectionRequest) => Promise<ConnectionOutcome>;
	readonly origin: string;
	readonly serverId: string;
	/** Underlying fetch, for tests. Defaults to `globalThis.fetch`. */
	readonly fetch?: typeof fetch;
}

/** One user's live connection to a personal link's upstream server. */
interface CachedClient {
	readonly client: Client;
	/** The credential and URL the connection was built from, so a change rebuilds it. */
	readonly fingerprint: string;
	readonly at: number;
}

interface HostContext {
	readonly options: HostFetchOptions;
	readonly passThrough: typeof fetch;
	readonly upstream: typeof fetch;
	readonly clients: Map<string, CachedClient>;
	/** The link list, reused for {@link LINKS_TTL_MS}. */
	links: () => Promise<readonly McpLink[]>;
}

interface RpcRequest {
	readonly jsonrpc: "2.0";
	readonly id: string | number;
	readonly method: string;
	readonly params?: Schema.JsonObject;
}

/**
 * A fetch for the OpenCode host: injects shared credentials and serves personal
 * links in-process. Everything else passes through untouched.
 */
export function createHostFetch(options: HostFetchOptions): typeof fetch {
	const base = options.fetch ?? globalThis.fetch;
	// workerd's fetch rejects a receiver other than globalThis, and calling it
	// through `context.passThrough` would bind it to the context object.
	const passThrough: typeof fetch = (input, init) => base(input, init);
	let cachedAt = 0;
	let cached: readonly McpLink[] | undefined;
	const context: HostContext = {
		options,
		passThrough,
		// Production uses the redirect-checking fetch every outbound client uses;
		// an injected fetch is already the test's boundary.
		upstream: options.fetch ? timeoutFetch(options.fetch) : externalFetchAsFetch(),
		clients: new Map(),
		links: async () => {
			if (cached && Date.now() - cachedAt < LINKS_TTL_MS) return cached;

			cached = await options.links();
			cachedAt = Date.now();

			return cached;
		},
	};

	return async (input, init) => await handleRequest(context, input, init);
}

async function handleRequest(
	context: HostContext,
	input: RequestInfo | URL,
	init: RequestInit | undefined,
): Promise<Response> {
	const url = requestUrl(input);

	if (!url) return await context.passThrough(input, init);

	if (url.origin === PERSONAL_MCP_ORIGIN) return await servePersonal(context, input, init, url);

	// Every shared link is a remote HTTPS endpoint; anything else is not ours.
	if (url.protocol !== "https:" && url.protocol !== "http:") {
		return await context.passThrough(input, init);
	}

	const target = withoutQuery(url);
	const links = await context.links().catch(() => []);
	const link = links.find((entry) => entry.scope !== "personal" && linkUrl(entry) === target);

	if (!link) return await context.passThrough(input, init);

	const current = await refreshLink(context.options.store, link);
	const headers = linkHeaders(current);

	if (!headers) return await context.passThrough(input, init);

	return await context.passThrough(withHeaders(input, init, headers));
}

/** The URL of a request, whether it arrives as a string, URL, or Request. */
function requestUrl(input: RequestInfo | URL): URL | undefined {
	try {
		if (input instanceof URL) return input;

		if (typeof input === "string") return new URL(input);

		return new URL(input.url);
	} catch {
		return undefined;
	}
}

/** A link's URL without its query, which may carry the elicitation parameter. */
function linkUrl(link: McpLink): string | undefined {
	try {
		return withoutQuery(new URL(link.url));
	} catch {
		return undefined;
	}
}

function withoutQuery(url: URL): string {
	const copy = new URL(url.href);

	copy.search = "";
	copy.hash = "";

	return copy.href;
}

function withHeaders(
	input: RequestInfo | URL,
	init: RequestInit | undefined,
	headers: Readonly<Record<string, string>>,
): Request {
	const request = new Request(input, init);
	const merged = new Headers(request.headers);

	for (const [name, value] of Object.entries(headers)) merged.set(name, value);

	return new Request(request, { headers: merged });
}

/** Give an upstream call a timeout even when the MCP transport did not supply one. */
function timeoutFetch(base: typeof fetch): typeof fetch {
	return async (input, init) =>
		await base(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
}

/**
 * The shared outbound fetch widened to the host fetch type.
 *
 * The MCP transport only ever hands it a string or URL, which is exactly what
 * the shared fetch accepts; the extra Request form `typeof fetch` allows never
 * reaches it.
 */
function externalFetchAsFetch(): typeof fetch {
	// SAFETY: the transport calls the fetch with a URL or string, never a Request.
	return externalFetch(UPSTREAM_TIMEOUT_MS) as typeof fetch;
}

// --- Personal links -----------------------------------------------------------

async function servePersonal(
	context: HostContext,
	input: RequestInfo | URL,
	init: RequestInit | undefined,
	url: URL,
): Promise<Response> {
	const request = new Request(input, init);

	if (request.method !== "POST") {
		return new Response(null, { status: 405, headers: { allow: "POST" } });
	}

	const linkId = decodeURIComponent(url.pathname.replaceAll(/^\/+|\/+$/g, ""));

	if (!linkId) return errorResponse(null, -32600, "This URL does not name a personal MCP server.");

	const links = await context.links();
	const link = links.find((entry) => entry.id === linkId && entry.scope === "personal");

	if (!link) return errorResponse(null, -32602, "That personal MCP server is not available.");

	const parsed = await request.json().catch(() => undefined);
	const batch = Array.isArray(parsed);

	if (batch && parsed.length === 0) return errorResponse(null, -32600, "An empty batch is not a request.");

	const messages: readonly (Schema.Json | undefined)[] = batch ? parsed : [parsed];
	const responses: Schema.Json[] = [];

	for (const value of messages) {
		const body = toJsonObject(value);

		if (!body || stringField(body, "jsonrpc") !== "2.0" || typeof body.method !== "string") {
			responses.push(rpcError(null, -32600, "Invalid JSON-RPC request."));
			continue;
		}

		const id = body.id;

		if (id !== undefined && typeof id !== "string" && typeof id !== "number") {
			responses.push(rpcError(null, -32600, "Invalid JSON-RPC id."));
			continue;
		}

		// A notification is acknowledged by the 202 below and never gets a reply.
		if (id === undefined) continue;

		responses.push(
			await dispatchPersonal(
				context,
				link,
				{
					jsonrpc: "2.0",
					id,
					method: body.method,
					params: toJsonObject(jsonField(body, "params")),
				},
				request.signal,
			),
		);
	}

	if (!batch) {
		const only = responses[0];

		return only ? json(only) : new Response(null, { status: 202 });
	}

	return responses.length ? json(responses) : new Response(null, { status: 202 });
}

async function dispatchPersonal(
	context: HostContext,
	link: McpLink,
	request: RpcRequest,
	signal: AbortSignal | undefined,
): Promise<Schema.Json> {
	try {
		switch (request.method) {
			case "initialize":
				return rpcResult(request.id, initialized(link, request.params));
			case "ping":
				return rpcResult(request.id, {});
			case "tools/list":
				return rpcResult(request.id, { tools: listedTools(link) });
			case "tools/call":
				return rpcResult(request.id, await callPersonalTool(context, link, request.params, signal));
			default:
				return rpcError(request.id, -32601, "Method not found: " + request.method);
		}
	} catch (error) {
		return rpcError(request.id, -32603, describeError(error));
	}
}

function initialized(link: McpLink, params: Schema.JsonObject | undefined): Schema.Json {
	const requested = stringField(params, "protocolVersion");

	return {
		protocolVersion: requested ?? "2025-06-18",
		capabilities: { tools: {} },
		serverInfo: { name: link.name, title: link.title ?? link.name, version: "2.0.0" },
	};
}

/** The MCP `tools/list` entry a stored tool becomes. */
interface ListedTool {
	name: string;
	inputSchema: Schema.Json;
	title?: string;
	description?: string;
	annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
}

function listedTools(link: McpLink): Schema.Json[] {
	return (link.tools ?? []).map((tool) => {
		const listed: ListedTool = {
			name: tool.name,
			inputSchema: (tool.inputSchema as Schema.Json | undefined) ?? { type: "object" },
		};

		if (tool.title) listed.title = tool.title;
		if (tool.description) listed.description = tool.description;

		const annotations: NonNullable<ListedTool["annotations"]> = {};

		if (tool.readOnly) annotations.readOnlyHint = true;
		if (tool.destructive) annotations.destructiveHint = true;

		if (Object.keys(annotations).length) listed.annotations = annotations;

		return jsonBody(listed);
	});
}

async function callPersonalTool(
	context: HostContext,
	link: McpLink,
	params: Schema.JsonObject | undefined,
	signal: AbortSignal | undefined,
): Promise<Schema.Json> {
	const name = stringField(params, "name");
	const title = link.title ?? link.name;

	if (!name) return toolText("This call did not name a tool.", true);

	const meta = toJsonObject(jsonField(params, "_meta"));
	const session = stringField(meta, "ai.opencode/sessionID");
	const principal = session ? await context.options.principalFor(session) : undefined;
	const subjects = principal ? speakerSubjects(principal) : [];

	if (!session || !principal || subjects.length === 0) {
		return toolText(
			"The " + title + " MCP server is personal, and Eryn could not tell who is asking, so it has no account to use.",
			true,
		);
	}

	let credential = await findCredential(context.options.store, link.id, subjects);

	// Nobody has connected yet: ask the speaker in the conversation and hold the
	// call open until they finish signing in, so the turn carries on by itself.
	if (!credential && context.options.requestConnection) {
		const outcome = await context.options.requestConnection({ sessionID: session, link, principal, subjects, signal });

		if (outcome === "connected") credential = await findCredential(context.options.store, link.id, subjects);
		else if (outcome !== "unavailable") return toolText(outcomeText(outcome, title, principal.name), true);
	}

	if (!credential) return toolText(consoleText(context, link, title, principal), true);

	const current = await refreshPersonal(context.options.store, link, credential);

	try {
		const result = await callUpstream(context, link, current, name, toJsonObject(jsonField(params, "arguments")));

		return jsonBody(result);
	} catch (error) {
		return toolText("The " + title + " server did not answer: " + describeError(error), true);
	}
}

async function callUpstream(
	context: HostContext,
	link: McpLink,
	credential: PersonalCredential,
	name: string,
	args: Schema.JsonObject | undefined,
): Promise<CallToolResult> {
	const key = link.id + ":" + credential.userId;
	const fingerprint = (credential.accessToken ?? credential.token ?? "") + "|" + link.url;
	let entry = context.clients.get(key);

	// A refreshed token or an edited URL makes the live connection stale; a
	// connection is also rebuilt after two minutes so a dead session is not
	// reused forever.
	if (entry && (Date.now() - entry.at >= PERSONAL_CLIENT_TTL_MS || entry.fingerprint !== fingerprint)) {
		context.clients.delete(key);
		await closeClient(entry.client);
		entry = undefined;
	}

	if (!entry) {
		entry = { client: await connectPersonal(context, link, credential), fingerprint, at: Date.now() };
		context.clients.set(key, entry);
	}

	const call: CallToolRequestParams = { name };

	if (args) call.arguments = args;

	try {
		return await entry.client.callTool(call);
	} catch (error) {
		if (context.clients.get(key) === entry) context.clients.delete(key);

		await closeClient(entry.client);

		throw error;
	}
}

async function connectPersonal(
	context: HostContext,
	link: McpLink,
	credential: PersonalCredential,
): Promise<Client> {
	const headers = personalHeaders(link, credential);
	const settings: NonNullable<ConstructorParameters<typeof StreamableHTTPClientTransport>[1]> = {
		fetch: context.upstream,
		redirectPolicy: "follow",
	};

	if (headers) settings.requestInit = { headers: { ...headers } };

	const transport = new StreamableHTTPClientTransport(new URL(link.url), settings);
	const client = new Client({ name: "eryn", version: "1.0.0" });

	try {
		await client.connect(transport);
	} catch (error) {
		await closeClient(client);
		throw error;
	}

	return client;
}

async function closeClient(client: Client): Promise<void> {
	await client.close().catch(() => undefined);
}

/**
 * The speaker's credential, under whichever subject it was stored.
 *
 * A credential connected from chat before the speaker had an account is stored
 * under their identity. Once the identity is linked, the first call finds it
 * there and moves it onto the account, so it follows the person from then on.
 */
export async function findCredential(
	store: LinkStore,
	linkId: string,
	subjects: readonly string[],
): Promise<PersonalCredential | undefined> {
	const [preferred] = subjects;

	for (const subject of subjects) {
		const found = await store.personal(linkId, subject);

		if (!found) continue;
		if (!preferred || subject === preferred) return found;

		const moved: PersonalCredential = { ...found, userId: preferred, updatedAt: Date.now() };

		await store.putPersonal(moved);
		await store.removePersonal(linkId, subject);

		return moved;
	}

	return undefined;
}

/** What the agent hears when the speaker was asked but did not connect. */
function outcomeText(outcome: Exclude<ConnectionOutcome, "connected" | "unavailable">, title: string, name: string): string {
	if (outcome === "cancelled") return "The run stopped before " + name + " connected their " + title + " account.";

	return (
		name +
		" did not connect their " +
		title +
		" account in time. Tell them they can still connect it from the message Eryn sent, then ask again."
	);
}

/** Where to connect when nobody in a conversation can be asked. */
function consoleText(context: HostContext, link: McpLink, title: string, principal: TurnPrincipal): string {
	const page = context.options.origin + "/console/servers/" + context.options.serverId + "/mcp/" + link.id;

	// A trigger runs as the console user who owns it, and nobody is in a
	// conversation to press a button, so the owner connects in the console.
	if (principal.authorId?.startsWith("trigger:")) {
		return (
			"The " +
			title +
			" MCP server is personal, and this trigger runs as its owner, who has not connected their account. They can connect it at " +
			page +
			", then run the trigger again."
		);
	}

	if (principal.userId) return "Connect your " + title + " account at " + page + ", then try again.";

	return principal.name + " has not connected their " + title + " account yet, and Eryn could not ask them to.";
}

function json(value: Schema.Json): Response {
	return Response.json(value, { headers: { "content-type": "application/json" } });
}

function rpcResult(id: string | number, result: Schema.Json): Schema.Json {
	return { jsonrpc: "2.0", id, result };
}

function rpcError(id: string | number | null, code: number, message: string): Schema.Json {
	return { jsonrpc: "2.0", id, error: { code, message } };
}

function errorResponse(id: string | number | null, code: number, message: string): Response {
	return json(rpcError(id, code, message));
}

function toolText(text: string, isError: boolean): Schema.Json {
	return { content: [{ type: "text", text }], isError };
}
