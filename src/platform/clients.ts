/** Typed clients for the internal objects, and the browser session helpers. */

import { control } from "../control/index.ts";
import type { Gateway } from "../gateway/do.ts";
import type { Hub } from "../hub/do.ts";
import type { Machines } from "../machines/do.ts";
import type { Server, ServerAccess } from "../server/do.ts";
import { client } from "./rpc.ts";
import type { Client } from "./rpc.ts";

const GATEWAY_NAME = "gateway";

/** Clients for the internal objects, as one caller sees them. */
export interface Peers {
	server(serverId: string): Client<Server>;
	hub(serverId: string): Client<Hub>;
	gateway(): Client<Gateway>;
	/** One console user's paired computers and the jobs queued for them. */
	machines(userId: string): Client<Machines>;
}

function peers(env: Env, deploy: string | undefined, origin: string | undefined): Peers {
	return {
		server: (serverId) => client<Server>(env.SERVER.get(env.SERVER.idFromName(serverId)), deploy, origin),
		hub: (serverId) => client<Hub>(env.HUB.get(env.HUB.idFromName(serverId)), deploy, origin),
		gateway: () => client<Gateway>(env.GATEWAY.get(env.GATEWAY.idFromName(GATEWAY_NAME)), deploy, origin),
		machines: (userId) => client<Machines>(env.MACHINES.get(env.MACHINES.idFromName(userId)), deploy, origin),
	};
}

/**
 * Clients for the Worker. It always runs the current code, so its calls carry
 * the current deploy, which is how a live object learns it has fallen behind.
 * Pass the origin the request was served on when a call may build a link.
 */
export function fromWorker(env: Env, origin?: string): Peers {
	return peers(env, env.CF_VERSION?.id, origin);
}

/**
 * Clients for one object calling another. An object may still be running an
 * older deploy, and its version binding reports that one, so it never claims
 * a deploy: a stale caller must not restart an object that is already current.
 */
export function fromObject(env: Env, origin?: string): Peers {
	return peers(env, undefined, origin);
}

export interface BrowserUser {
	readonly id: string;
	readonly email: string;
}

const COOKIE = "eryn_session";

/** One cookie's value, or undefined when the request does not carry it. */
export function cookie(request: Request, name: string): string | undefined {
	const header = request.headers.get("cookie") ?? "";

	for (const part of header.split(";")) {
		const [key, ...rest] = part.trim().split("=");

		if (key === name) return rest.join("=") || undefined;
	}

	return undefined;
}

/** The browser session id, or undefined when the request has no cookie. */
export function sessionId(request: Request): string | undefined {
	return cookie(request, COOKIE);
}

/** A Set-Cookie value for a new browser session. */
export function sessionCookie(id: string, secure: boolean): string {
	return [
		COOKIE + "=" + id,
		"Path=/",
		"HttpOnly",
		"SameSite=Lax",
		"Max-Age=" + 30 * 24 * 60 * 60,
		...(secure ? ["Secure"] : []),
	].join("; ");
}

export function clearSessionCookie(): string {
	return COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
}

export async function currentUser(env: Env, request: Request): Promise<BrowserUser | undefined> {
	const id = sessionId(request);

	if (!id) return undefined;
	const user = await control(env).session(id);

	return user ? { id: user.id, email: user.email } : undefined;
}

export interface ServerSummary {
	readonly id: string;
	readonly name: string;
}

export async function ownedServers(env: Env, userId: string): Promise<ServerSummary[]> {
	return (await control(env).listServers(userId)).map((entry) => ({ id: entry.id, name: entry.name }));
}

/** Whether a user may open a server at all: owners and members both may. */
export async function belongsToServer(env: Env, userId: string, serverId: string): Promise<boolean> {
	return (await ownedServers(env, userId)).some((entry) => entry.id === serverId);
}

export type { ServerAccess };

/**
 * A user's relationship to one server, asked of the server itself.
 *
 * The server holds the access policy and the owner id, so it is the only place
 * that can answer this. Callers use it for console authorization: viewing needs
 * `member`, a mutation needs `admin`.
 */
export async function serverAccess(env: Env, userId: string, serverId: string): Promise<ServerAccess> {
	return await fromWorker(env).server(serverId).access(userId);
}

/** A posted form as last-value fields and every value per key. */
export interface FormInput {
	readonly fields: Record<string, string>;
	readonly multiple: Record<string, string[]>;
}

/** Read a posted form once, keeping repeated keys such as multiselect values. */
export async function formInput(request: Request): Promise<FormInput> {
	const form = await request.formData().catch(() => undefined);

	if (!form) return { fields: {}, multiple: {} };
	const fields: Record<string, string> = {};
	const multiple: Record<string, string[]> = {};

	for (const [key, value] of form.entries()) {
		if (typeof value !== "string") continue;
		fields[key] = value;

		const values = multiple[key];

		if (values) values.push(value);
		else multiple[key] = [value];
	}

	return { fields, multiple };
}

/** Form fields, with an empty string for anything missing. */
export async function formFields(request: Request): Promise<Record<string, string>> {
	return (await formInput(request)).fields;
}

export function field(fields: Record<string, string>, name: string): string {
	const value = fields[name];

	return typeof value === "string" ? value : "";
}
