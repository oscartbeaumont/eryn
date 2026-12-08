/**
 * The public machine endpoints: the plugin bundle, pairing, the device flow,
 * and the WebSocket upgrade.
 *
 * Everything here is unauthenticated except by the secrets in the request (a
 * pairing code, a device code, or a machine token the Durable Object checks in
 * the hello). The edge validates the shape, then hands the call to the right
 * object; the token never travels further than that object.
 */

import { Option, Schema } from "effect";

import pluginSource from "../../packages/opencode-eryn/dist/index.js?raw";
import { log } from "../config.ts";
import { BotError, botError, describeError } from "../errors.ts";
import { machinesStub, pairingClient } from "./binding.ts";
import {
	DeviceStartRequestSchema,
	DeviceTokenRequestSchema,
	PairRequestSchema,
} from "./schema.ts";

const PLUGIN_PATH = "/machines/plugin.js";

const CONNECT_PATH = "/machines/connect";

const PAIR_PATH = "/machines/pair";

const DEVICE_PATH = "/machines/device";

const DEVICE_TOKEN_PATH = "/machines/device/token";

/** How long a browser may cache the plugin bundle. A deploy changes it. */
const PLUGIN_CACHE_SECONDS = 60;

function json(value: unknown, status = 200): Response {
	return Response.json(value, { status });
}

function methodNotAllowed(): Response {
	return json({ error: "Method not allowed." }, 405);
}

function unavailable(): Response {
	return json({ error: "Machines are not configured on this deployment." }, 503);
}

/** A request body decoded with an Effect schema, or a refusal. */
async function body<T>(request: Request, schema: Schema.ConstraintDecoder<T>): Promise<T> {
	const value: unknown = await request.json().catch(() => undefined);
	const decoded = Option.getOrUndefined(Schema.decodeUnknownOption(schema)(value));

	if (decoded === undefined) throw botError("The request body was not valid.");

	return decoded;
}

function failure(error: unknown): Response {
	if (error instanceof BotError) return json({ error: error.message }, 400);
	log("machines", "request failed: " + describeError(error));

	return json({ error: "Eryn could not complete that. Try again shortly." }, 500);
}

/**
 * The plugin bundle, with this deployment's origin baked in.
 *
 * The bundle is built once with the placeholder `__ERYN_ORIGIN__`; replacing it
 * per request means a self-hosted deployment needs no rebuild to point at its
 * own domain, and the plugin never has to guess its server.
 */
function plugin(url: URL): Response {
	const source: string = pluginSource;

	if (!source) return json({ error: "The machine plugin has not been built." }, 503);
	const script = source.replaceAll("__ERYN_ORIGIN__", JSON.stringify(url.origin));

	return new Response(script, {
		headers: {
			"content-type": "text/javascript; charset=utf-8",
			"cache-control": "public, max-age=" + PLUGIN_CACHE_SECONDS,
		},
	});
}

/**
 * Handle every `/machines/*` request, or undefined so the Worker can try the
 * next route. The caller wires this in before the browser app.
 */
export async function handleMachinesRequest(
	request: Request,
	env: Env,
	_ctx: ExecutionContext,
): Promise<Response | undefined> {
	const url = new URL(request.url);
	const path = url.pathname;

	if (!path.startsWith("/machines/")) return undefined;

	if (path === PLUGIN_PATH) {
		if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed();

		return plugin(url);
	}

	if (path === CONNECT_PATH) {
		if (request.method !== "GET") return methodNotAllowed();

		if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
			return json({ error: "Expected a WebSocket upgrade." }, 426);
		}

		const userId = url.searchParams.get("user")?.trim() ?? "";
		const machineId = url.searchParams.get("machine")?.trim() ?? "";

		if (!userId || userId.length > 200 || !machineId || machineId.length > 200) {
			return json({ error: "A user and a machine are required." }, 400);
		}

		const stub = machinesStub(env, userId);

		if (!stub) return unavailable();

		// The object owns the upgrade and the token check in the hello frame.
		return await stub.fetch(request);
	}

	if (path === PAIR_PATH) {
		if (request.method !== "POST") return methodNotAllowed();
		const pairing = pairingClient(env, url.origin);

		if (!pairing) return unavailable();

		try {
			const input = await body(request, PairRequestSchema);

			return json(await pairing.pair(input.code, input.machine));
		} catch (error) {
			return failure(error);
		}
	}

	if (path === DEVICE_PATH) {
		if (request.method !== "POST") return methodNotAllowed();
		const pairing = pairingClient(env, url.origin);

		if (!pairing) return unavailable();

		try {
			const input = await body(request, DeviceStartRequestSchema);

			return json(await pairing.deviceStart(input.machine));
		} catch (error) {
			return failure(error);
		}
	}

	if (path === DEVICE_TOKEN_PATH) {
		if (request.method !== "POST") return methodNotAllowed();
		const pairing = pairingClient(env, url.origin);

		if (!pairing) return unavailable();

		try {
			const input = await body(request, DeviceTokenRequestSchema);

			return json(await pairing.deviceToken(input.deviceCode));
		} catch (error) {
			return failure(error);
		}
	}

	return undefined;
}