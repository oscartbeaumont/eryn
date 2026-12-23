/**
 * The Worker entrypoint.
 *
 * It is the only public surface: the marketing page, the browser app, the
 * Discord interaction endpoint, the SendBlue webhook, and the MCP endpoint the
 * embedded agent connects to. Each one verifies its own caller and then
 * forwards to a Durable Object.
 */

import { Result, Schema } from "effect";
import { Hex } from "effect/encoding";

import { brandAsset, isBrandAsset } from "./brand.ts";
import { catalogueResponse, isCatalogueRequest } from "./catalogue.ts";
import { isProviderLogoRequest, providerLogoResponse } from "./provider-logos.ts";
import { INTERACTIONS_PATH, isCloud, log, optional, sessionSecret } from "./config.ts";
import { Control } from "./control/legacy.ts";
import { control } from "./control/index.ts";
import { verify } from "./crypto.ts";
import { sweep } from "./db/index.ts";
import { stringField, toJsonObject } from "./json.ts";
import { application, applicationId, ensureEndpoint } from "./discord/application.ts";
import { guildCount } from "./discord/guilds.ts";
import { handleInteraction } from "./discord/interactions.ts";
import type { DiscordInteraction } from "./discord/socket.ts";
import { Gateway } from "./gateway/do.ts";
import { RELAY_WINDOW_MS, relayGateway, relayStatus, rememberOrigin } from "./gateway/relay.ts";
import { Hub } from "./hub/do.ts";
import { isPostHogRequest, posthogProxy } from "./landing/analytics.ts";
import { privacyPage, termsPage } from "./legal.ts";
import { handleFileRequest } from "./files/routes.ts";
import { handleMcp } from "./mcp/eryn.ts";
import { connectKeyPage, mcpPage } from "./mcp/pages.ts";
import { CONNECT_PATH, MCP_CALLBACK_PATH, MCP_START_PATH, MCP_TRIGGER_PATH, WEBHOOK_TRIGGER_PATH } from "./mcp/paths.ts";
import { handleTriggerMcp } from "./mcp/trigger.ts";
import { fromWorker } from "./platform/clients.ts";
import { describeError } from "./errors.ts";
import { readMcpToken, readTriggerToken } from "./mcp/token.ts";
import { BOT_PERMISSIONS, HOSTED_ORIGIN, installUrl } from "./public.ts";
import { Server } from "./server/do.ts";
import { handleWeb } from "./web/routes.ts";

export { Control, Server, Hub, Gateway };

const ED25519 = { name: "Ed25519" } as const;

const MAX_SIGNATURE_AGE_MS = 5 * 60_000;

/** A dev server's hostnames, where the landing page is served regardless. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Origins allowed to read `/health` from a browser.
 *
 * The hosted site polls the endpoint once a deployment is created; its script
 * runs on a different origin from the Worker it is checking. Loopback is the
 * same allowance the dev server gets elsewhere. The endpoint is public, so the
 * allowlist is about keeping the surface explicit rather than hiding data.
 */
function healthOriginAllowed(origin: string): boolean {
	if (origin === HOSTED_ORIGIN) return true;

	try {
		const url = new URL(origin);

		return url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname);
	} catch {
		return false;
	}
}

function healthHeaders(request: Request): Headers {
	const headers = new Headers({
		"cache-control": "no-store",
		"access-control-allow-methods": "GET, HEAD, OPTIONS",
		"access-control-allow-headers": "accept",
		"access-control-max-age": "86400",
	});

	// The response depends on Origin whether or not this one is allowed, so a
	// cache must not reuse it for another origin.
	headers.set("vary", "origin");

	const origin = request.headers.get("origin");

	if (origin && healthOriginAllowed(origin)) headers.set("access-control-allow-origin", origin);

	return headers;
}

function isRead(request: Request): boolean {
	return request.method === "GET" || request.method === "HEAD";
}

function hexBytes(value: string): Uint8Array | undefined {
	if (!value) return undefined;

	return Result.getOrUndefined(Hex.decode(value));
}

async function signedWith(keyHex: string, signature: Uint8Array, payload: Uint8Array): Promise<boolean> {
	const keyBytes = hexBytes(keyHex);

	if (!keyBytes) return false;

	try {
		const key = await crypto.subtle.importKey("raw", keyBytes, ED25519, false, ["verify"]);

		return await crypto.subtle.verify(ED25519, key, signature, payload);
	} catch {
		return false;
	}
}

async function signedByDiscord(
	env: Env,
	signature: string,
	timestamp: string,
	body: string,
): Promise<boolean> {
	const signatureBytes = hexBytes(signature);

	if (!signatureBytes || !timestamp) return false;
	const seconds = Number(timestamp);

	if (!Number.isFinite(seconds) || Math.abs(Date.now() - seconds * 1_000) > MAX_SIGNATURE_AGE_MS) {
		return false;
	}

	const key = (await application(env))?.verifyKey;

	if (!key) {
		log("interactions", "the application key is not known yet");

		return false;
	}

	return await signedWith(key, signatureBytes, new TextEncoder().encode(timestamp + body));
}

/** Discord posts every interaction here once the application endpoint is set. */
async function handleInteractions(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
	if (request.method !== "POST") return new Response("Not found", { status: 404 });
	const body = await request.text();
	const signature = request.headers.get("x-signature-ed25519") ?? "";
	const timestamp = request.headers.get("x-signature-timestamp") ?? "";

	if (!(await signedByDiscord(env, signature, timestamp, body))) {
		return new Response("invalid request signature", { status: 401 });
	}

	let interaction: DiscordInteraction | undefined;

	try {
		interaction = JSON.parse(body) as DiscordInteraction;
	} catch {
		return new Response("bad request", { status: 400 });
	}

	if (interaction?.type === 1) return Response.json({ type: 1 });

	if (typeof interaction?.id !== "string" || typeof interaction.token !== "string") {
		return new Response("bad request", { status: 400 });
	}

	const origin = new URL(request.url).origin;

	ctx.waitUntil(
		handleInteraction(env, interaction, { origin, server: (serverId) => fromWorker(env, origin).server(serverId) })
			.catch((error: unknown) => log("interactions", "delivery failed: " + describeError(error))),
	);

	return new Response(null, { status: 202 });
}

/** A SendBlue message webhook, forwarded to the connection that owns the number. */
async function handleSendBlue(
	request: Request,
	env: Env,
	serverId: string,
	connectionId: string,
	token: string | null,
): Promise<Response> {
	if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
	const payload: unknown = await request.json().catch(() => undefined);

	try {
		await fromWorker(env, new URL(request.url).origin)
			.server(serverId)
			.sendblueWebhook(connectionId, token ?? "", payload);

		return new Response(null, { status: 200 });
	} catch {
		return new Response(null, { status: 401 });
	}
}

/** The most a webhook body may carry into a prompt. */
const WEBHOOK_MAX_BYTES = 64 * 1024;

/**
 * Turn a webhook body into prompt text. JSON with a `text`, `prompt` or
 * `message` string uses that string; any other JSON is passed through
 * formatted, and anything else is read as plain text.
 */
function webhookText(body: string, contentType: string): string {
	if (!contentType.includes("json")) return body;

	try {
		const parsed = Schema.decodeUnknownSync(Schema.Json)(JSON.parse(body));

		for (const key of ["text", "prompt", "message"]) {
			const value = stringField(parsed, key);

			if (value?.trim()) return value;
		}

		return JSON.stringify(parsed, null, 2);
	} catch {
		return body;
	}
}

/** A name for a conversation a webhook creates, when the body carries one. */
function webhookName(body: string, contentType: string): string | undefined {
	if (!contentType.includes("json")) return undefined;

	try {
		const parsed = Schema.decodeUnknownSync(Schema.Json)(JSON.parse(body));

		for (const key of ["title", "name", "subject"]) {
			const value = stringField(parsed, key);

			if (value?.trim()) return value.trim();
		}
	} catch {
		// Not JSON, so there is no name to read.
	}

	return undefined;
}

/** `POST /webhooks/agent/<server>/<trigger>/<secret>`: prompt a conversation and return at once. */
async function handleWebhookTrigger(request: Request, env: Env, path: string): Promise<Response> {
	if (request.method !== "POST") {
		return Response.json({ error: "Send a POST request." }, { status: 405, headers: { allow: "POST" } });
	}

	let parts: string[];

	try {
		parts = path.slice(WEBHOOK_TRIGGER_PATH.length).split("/").map(decodeURIComponent);
	} catch {
		return Response.json({ error: "Not found." }, { status: 404 });
	}

	const [serverId, triggerId, secret] = parts;

	if (parts.length !== 3 || !serverId || !triggerId || !secret) return Response.json({ error: "Not found." }, { status: 404 });
	const body = await request.text();

	if (new TextEncoder().encode(body).length > WEBHOOK_MAX_BYTES) {
		return Response.json({ error: "The body is larger than 64 KB." }, { status: 413 });
	}

	const contentType = request.headers.get("content-type") ?? "";
	const text = webhookText(body, contentType).trim();

	if (!text) return Response.json({ error: "The body is empty." }, { status: 400 });

	try {
		const accepted = await fromWorker(env, new URL(request.url).origin)
			.server(serverId)
			.webhookPrompt(triggerId, secret, text, webhookName(body, contentType));

		if (!accepted) return Response.json({ error: "Not found." }, { status: 404 });

		return Response.json({ ok: true, status: "running", conversation: accepted.channelId }, { status: 202 });
	} catch (error) {
		return Response.json({ error: describeError(error) }, { status: 400 });
	}
}

async function readMcpPointer(
	token: string | undefined,
	env: Env,
): Promise<{ serverId: string; attemptId: string } | undefined> {
	const secret = sessionSecret(env);

	if (!secret || !token) return undefined;
	const payload = toJsonObject(await verify<Schema.Json>(token, secret));
	const serverId = payload?.serverId;
	const attemptId = payload?.attemptId;

	if (typeof serverId !== "string" || typeof attemptId !== "string") return undefined;

	return { serverId, attemptId };
}

async function handleMcpStart(request: Request, env: Env, state: string): Promise<Response> {
	const pointer = await readMcpPointer(decodeURIComponent(state), env);

	if (!pointer) {
		return mcpPage({
			title: "Sign-in link not valid",
			message: "This sign-in is no longer available. Start it again from the server's MCP settings.",
			status: 400,
		});
	}

	const target = await fromWorker(env, new URL(request.url).origin)
		.server(pointer.serverId)
		.linkSignInUrl(pointer.attemptId)
		.catch(() => undefined);

	if (!target) {
		return mcpPage({
			title: "Sign-in link expired",
			message: "Start the sign-in again from the server's MCP settings.",
			status: 400,
		});
	}

	return Response.redirect(target, 302);
}

function expiredConnectPage(): Response {
	return mcpPage({
		title: "Link expired",
		message: "This link is no longer valid. Ask Eryn again and it will send you a new one.",
		status: 404,
	});
}

/**
 * `/connect/<serverId>/<token>`: a link Eryn sent in chat to connect one
 * person's account to a personal MCP server.
 *
 * The token is the whole credential: it names the server's stored record of
 * whose account this is. It is only ever delivered privately, so nobody needs
 * to sign in to Eryn first.
 */
async function handleChatConnect(request: Request, env: Env, path: string): Promise<Response> {
	let parts: string[];

	try {
		parts = path.slice(CONNECT_PATH.length).split("/").map(decodeURIComponent);
	} catch {
		parts = [];
	}

	const [serverId, token] = parts;

	if (parts.length !== 2 || !serverId || !token) return expiredConnectPage();

	// Only a server that exists gets a call, so a made-up id never wakes an object.
	if (!(await control(env).server(serverId).catch(() => undefined))) return expiredConnectPage();
	const server = fromWorker(env, new URL(request.url).origin).server(serverId);

	if (request.method === "POST") {
		const form = await request.formData().catch(() => undefined);
		const key = form?.get("key");
		const value = typeof key === "string" ? key : "";

		try {
			const connected = await server.connectChatToken(token, value);

			return mcpPage({
				title: "Connected",
				message:
					"Your " +
					connected.title +
					" account is connected. Close this tab and go back to the conversation: Eryn carries on from where it stopped.",
			});
		} catch (error) {
			const target = await server.describeChatConnect(token).catch(() => undefined);

			if (target?.auth !== "token") return expiredConnectPage();

			return connectKeyPage({ title: target.title, action: new URL(request.url).pathname, error: describeError(error) });
		}
	}

	if (request.method !== "GET") return new Response(null, { status: 405, headers: { allow: "GET, POST" } });

	const opened = await server
		.openChatConnect(token)
		.then((result) => ({ result }))
		.catch((error: unknown) => ({ error: describeError(error) }));

	if ("error" in opened) return mcpPage({ title: "Could not connect", message: opened.error, status: 400 });

	if (opened.result.kind === "redirect") return Response.redirect(opened.result.url, 302);

	return connectKeyPage({ title: opened.result.title, action: new URL(request.url).pathname });
}

async function handleMcpCallback(request: Request, env: Env): Promise<Response> {
	const url = new URL(request.url);
	const pointer = await readMcpPointer(url.searchParams.get("state") ?? undefined, env);

	if (!pointer) {
		return mcpPage({
			title: "Sign-in link not valid",
			message: "This sign-in is no longer available. Start it again from the server's MCP settings.",
			status: 400,
		});
	}

	const completed = await fromWorker(env, url.origin).server(pointer.serverId)
		.completeLinkSignIn(pointer.attemptId, url.searchParams.get("code") ?? undefined, url.searchParams.get("error") ?? undefined)
		.then((result) => ({ result }))
		.catch((error: unknown) => ({ error: describeError(error) }));

	if ("result" in completed && completed.result.fromChat) {
		return mcpPage({
			title: "Connected",
			message: "Your account is connected. Close this tab and go back to the conversation: Eryn carries on from where it stopped.",
		});
	}

	if ("result" in completed) {
		const back =
			url.origin +
			"/console/servers/" +
			pointer.serverId +
			"/mcp" +
			(completed.result.linkId ? "/" + encodeURIComponent(completed.result.linkId) : "");

		return mcpPage({
			title: "Connected",
			message: "The MCP server is connected. You can close this tab and return to the server settings.",
			link: back,
			linkLabel: "Back to the server",
		});
	}

	const link = url.origin + "/console/servers/" + pointer.serverId + "/mcp";

	return mcpPage({
		title: "Sign-in did not complete",
		message: completed.error,
		link,
		linkLabel: "Back to settings",
		status: 400,
	});
}

export async function handleWorkerRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response | undefined> {
	const url = new URL(request.url);
	const path = url.pathname;

	if (path === INTERACTIONS_PATH) return await handleInteractions(request, env, ctx);

	if (isRead(request) && isBrandAsset(path)) return await brandAsset(request, env);

	if (isRead(request) && path === "/install") {
		const guild = url.searchParams.get("guild") ?? undefined;

		return Response.redirect(
			installUrl(await applicationId(env), guild ? { guildId: guild, permissions: BOT_PERMISSIONS } : {}),
			302,
		);
	}

	if (isPostHogRequest(path)) return await posthogProxy(request, url);

	if (path === "/" && isRead(request)) {
		// A self-hosted copy has no product site of its own: its root is the
		// front door to signing in. The hosted deployment sets ERYN_CLOUD and
		// keeps the landing page. A local dev server always shows it, so the
		// page can be worked on without pretending to be the hosted deployment.
		if (!isCloud(env) && !LOCAL_HOSTS.has(url.hostname)) {
			return Response.redirect(new URL("/login", url).toString(), 302);
		}

		// The landing site is a separate Solid render tree. Keep it out of Worker
		// startup; only a request for the home page needs to load it.
		const { default: solidHandler } = await import("virtual:solid-ssr-handler");
		const response = await solidHandler.fetch(request);
		response.headers.set("cache-control", "public, max-age=300");

		return response;
	}

	if (path === "/terms" || path === "/terms-of-service") return termsPage();
	if (path === "/privacy" || path === "/privacy-policy") return privacyPage();

	if (isRead(request) && isCatalogueRequest(path)) return await catalogueResponse(request);
	if (isRead(request) && isProviderLogoRequest(path)) return await providerLogoResponse(request);

	if (request.method === "GET" && path.startsWith(MCP_START_PATH + "/")) {
		return await handleMcpStart(request, env, path.slice(MCP_START_PATH.length + 1));
	}

	if (path.startsWith(CONNECT_PATH)) return await handleChatConnect(request, env, path);

	if (request.method === "GET" && path === MCP_CALLBACK_PATH) {
		return await handleMcpCallback(request, env);
	}

	if (path.startsWith(MCP_TRIGGER_PATH)) {
		let token: string | undefined;

		try {
			token = decodeURIComponent(path.slice(MCP_TRIGGER_PATH.length));
		} catch {
			return new Response("Unauthorized", { status: 401 });
		}

		const trigger = await readTriggerToken(env, token);

		if (!trigger) return new Response("Unauthorized", { status: 401 });
		const info = await fromWorker(env, url.origin)
			.server(trigger.serverId)
			.triggerInfo(trigger.triggerId)
			.catch(() => undefined);

		if (!info) return new Response("Not found", { status: 404 });

		return await handleTriggerMcp(
			{
				env,
				origin: url.origin,
				serverId: trigger.serverId,
				triggerId: trigger.triggerId,
				triggerName: info.name,
				ctx,
			},
			request,
		);
	}

	if (path.startsWith("/mcp/") && request.method === "POST") {
		const serverId = await readMcpToken(env, request);

		if (!serverId || path !== "/mcp/" + serverId) {
			return new Response("Unauthorized", { status: 401 });
		}

		return await handleMcp({ env, serverId, ctx }, request);
	}

	if (path.startsWith(WEBHOOK_TRIGGER_PATH)) return await handleWebhookTrigger(request, env, path);

	if (path.startsWith("/webhooks/sendblue/")) {
		const parts = path.slice("/webhooks/sendblue/".length).split("/");
		const serverId = decodeURIComponent(parts[0] ?? "");
		const connectionId = parts[1] ? decodeURIComponent(parts[1]) : undefined;

		if (!connectionId) return new Response("Not found", { status: 404 });

		return await handleSendBlue(request, env, serverId, connectionId, url.searchParams.get("token"));
	}

	const file = await handleFileRequest(request, env);

	if (file) return file;
	const web = await handleWeb(request, env, ctx);

	if (web) return web;

	if (path === "/health") {
		const headers = healthHeaders(request);

		if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });

		if (!isRead(request)) {
			headers.set("allow", "GET, HEAD, OPTIONS");

			return new Response(null, { status: 405, headers });
		}

		// The deploy guide polls this while Cloudflare builds. A probe answers
		// from the Worker alone: no Discord socket, no D1 read, so a deployment
		// that is not configured yet is still cheap to check.
		if (url.searchParams.has("probe")) {
			return Response.json(
				{
					ok: true,
					service: "eryn",
					deploy: env.CF_VERSION.id,
					// A boolean, never the token: the guide can tell whether the
					// setup page stored the Discord secret it just handed over.
					discord: optional(env, "DISCORD_BOT_TOKEN") !== undefined,
				},
				{ headers },
			);
		}

		const [socket, guilds] = await Promise.all([
			relayStatus(env).catch(() => undefined),
			guildCount(env).catch(() => undefined),
		]);

		return Response.json(
			{
				ok: true,
				service: "eryn",
				deploy: env.CF_VERSION.id,
				gateway: socket ? { ...socket, guilds: guilds ?? null } : null,
			},
			{ headers },
		);
	}

	return undefined;
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);

		// Discord only posts interactions to the URL its application records, so
		// every request teaches it the origin it was served from. Local requests
		// are ignored inside; the work is done once per isolate.
		ctx.waitUntil(ensureEndpoint(env, url.origin).catch(() => undefined));
		ctx.waitUntil(rememberOrigin(env, url.origin).catch(() => undefined));

		const handled = await handleWorkerRequest(request, env, ctx).catch((error: unknown) => {
			log("worker", "request failed: " + String(error));

			return undefined;
		});

		return handled ?? new Response("Not found", { status: 404 });
	},

	/**
	 * Runs every minute, and spends nearly all of it holding the Discord
	 * gateway (see `gateway/relay.ts`). A Worker is not billed for that wall
	 * time; the Durable Object that used to hold the socket was.
	 */
	async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
		const fifth = new Date(controller.scheduledTime).getUTCMinutes() % 5 === 0;

		if (fifth) ctx.waitUntil(sweep(env).catch((error: unknown) => log("db", "sweep failed: " + describeError(error))));
		const run = await relayGateway(env, controller.scheduledTime + RELAY_WINDOW_MS).catch((error: unknown) => {
			log("gateway", "relay failed: " + describeError(error));

			return undefined;
		});

		// An instance of the old Gateway object still running an earlier deploy
		// holds its own socket. A call from this deploy restarts it into the
		// current code, which holds none. Only once the relay runs every minute:
		// until then the old socket is what covers the gaps.
		if (fifth && run?.everyMinute) await fromWorker(env).gateway().wake().catch(() => undefined);
	},
} satisfies ExportedHandler<Env>;
