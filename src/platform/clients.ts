/** Typed clients for the internal objects, and the browser session helpers. */

import type { Control } from "../control/do.ts";
import type { Gateway } from "../gateway/do.ts";
import type { Hub } from "../hub/do.ts";
import type { Server } from "../server/do.ts";
import { client } from "./rpc.ts";
import type { Client } from "./rpc.ts";

const CONTROL_NAME = "control";

const GATEWAY_NAME = "gateway";

/** Clients for the internal objects, as one caller sees them. */
export interface Peers {
	control(): Client<Control>;
	server(serverId: string): Client<Server>;
	hub(serverId: string): Client<Hub>;
	gateway(): Client<Gateway>;
}

function peers(env: Env, deploy: string | undefined, origin: string | undefined): Peers {
	return {
		control: () => client<Control>(env.CONTROL.get(env.CONTROL.idFromName(CONTROL_NAME)), deploy, origin),
		server: (serverId) => client<Server>(env.SERVER.get(env.SERVER.idFromName(serverId)), deploy, origin),
		hub: (serverId) => client<Hub>(env.HUB.get(env.HUB.idFromName(serverId)), deploy, origin),
		gateway: () => client<Gateway>(env.GATEWAY.get(env.GATEWAY.idFromName(GATEWAY_NAME)), deploy, origin),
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

/** The short-lived cookie that ties a Console device login to its tab. */
export const CONSOLE_ATTEMPT_COOKIE = "eryn_console_attempt";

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

/** The Console attempt cookie lives only as long as the device login. */
export function consoleAttemptCookie(attempt: string, secure: boolean): string {
	return [
		CONSOLE_ATTEMPT_COOKIE + "=" + attempt,
		"Path=/",
		"HttpOnly",
		"SameSite=Lax",
		"Max-Age=600",
		...(secure ? ["Secure"] : []),
	].join("; ");
}

export function clearConsoleAttemptCookie(): string {
	return CONSOLE_ATTEMPT_COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
}

export async function currentUser(env: Env, request: Request): Promise<BrowserUser | undefined> {
	const id = sessionId(request);

	if (!id) return undefined;
	const user = await fromWorker(env).control().session(id);

	return user ? { id: user.id, email: user.email } : undefined;
}

export interface ServerSummary {
	readonly id: string;
	readonly name: string;
}

export async function ownedServers(env: Env, userId: string): Promise<ServerSummary[]> {
	return (await fromWorker(env).control().listServers(userId)).map((entry) => ({ id: entry.id, name: entry.name }));
}

export async function ownsServer(env: Env, userId: string, serverId: string): Promise<boolean> {
	return (await ownedServers(env, userId)).some((entry) => entry.id === serverId);
}

/** Form fields, with an empty string for anything missing. */
export async function formFields(request: Request): Promise<Record<string, string>> {
	const form = await request.formData().catch(() => undefined);

	if (!form) return {};
	const fields: Record<string, string> = {};

	for (const [key, value] of form.entries()) {
		if (typeof value === "string") fields[key] = value;
	}

	return fields;
}

export function field(fields: Record<string, string>, name: string): string {
	const value = fields[name];

	return typeof value === "string" ? value : "";
}

export function truthy(fields: Record<string, string>, name: string): boolean {
	return fields[name] === "1" || fields[name] === "true" || fields[name] === "on";
}
