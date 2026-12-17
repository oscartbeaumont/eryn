/**
 * `/link/<token>`: finish linking a Discord account or phone number to a
 * console account.
 *
 * The person asks from the identity itself, with `/eryn link` in Discord or by
 * texting "link" to an Eryn number, so the surface has already proved who they
 * are there. The token Eryn answers with is the proof; opening it while signed
 * in shows whose account it joins, and one press links it. Someone who is not
 * signed in is sent to sign in and brought back here afterwards.
 */

import { createTracker } from "../analytics.ts";
import { control } from "../control/index.ts";
import type { IdentityClaim } from "../control/index.ts";
import { describeError } from "../errors.ts";
import { IDENTITY_LINK_PATH } from "../mcp/paths.ts";
import { currentUser } from "../platform/clients.ts";
import { alert, badge } from "./components.ts";
import { h } from "./markup.ts";
import { publicShell } from "./pages.ts";

/** Remembers a link page across sign-in, so the person lands back on it. */
const RETURN_COOKIE = "eryn_return";

/** A link token as Eryn makes them: URL-safe base64. */
const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;

/** Where to go after sign-in, when the person started on a link page. */
export function returnPath(request: Request): string | undefined {
	const cookies = request.headers.get("cookie") ?? "";

	for (const part of cookies.split(";")) {
		const [name, ...value] = part.trim().split("=");

		if (name !== RETURN_COOKIE) continue;
		let path: string;

		try {
			path = decodeURIComponent(value.join("="));
		} catch {
			return undefined;
		}

		// Only ever a link page on this site, so the cookie cannot redirect anywhere else.
		return path.startsWith(IDENTITY_LINK_PATH) && TOKEN.test(path.slice(IDENTITY_LINK_PATH.length)) ? path : undefined;
	}

	return undefined;
}

/** Forget the page to return to, once sign-in has used it. */
export function clearReturnCookie(): string {
	return RETURN_COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
}

function returnCookie(path: string, secure: boolean): string {
	return [
		RETURN_COOKIE + "=" + encodeURIComponent(path),
		"Path=/",
		"HttpOnly",
		"SameSite=Lax",
		"Max-Age=" + 15 * 60,
		...(secure ? ["Secure"] : []),
	].join("; ");
}

function sameOrigin(request: Request): boolean {
	const origin = request.headers.get("origin");

	if (!origin) return true;

	try {
		return new URL(origin).origin === new URL(request.url).origin;
	} catch {
		return false;
	}
}

/** How a claim names itself on the page: the surface and the account on it. */
interface ClaimLabel {
	readonly surface: string;
	readonly name: string;
}

function describe(claim: IdentityClaim): ClaimLabel {
	if (claim.kind === "imessage") return { surface: "iMessage", name: claim.externalId };

	return { surface: "Discord", name: claim.label ?? "your Discord account" };
}

function card(input: { title: string; message: string; status?: number; tone?: "success" | "danger"; extra?: ReturnType<typeof h> }): Response {
	const state = input.tone ? badge(input.tone === "success" ? "Linked" : "Not linked", input.tone, input.tone === "success" ? "success" : "destructive") : "";
	const content = h`<section class="auth-card"><img class="auth-mark" src="/brand/icon-64.png" alt="" width="50" height="50">${state ? h`<div>${state}</div>` : ""}<h1>${input.title}</h1><p class="lede">${input.message}</p>${input.extra ?? ""}</section>`;

	return publicShell({ title: input.title, description: input.message, content, narrow: true, status: input.status });
}

function expired(): Response {
	return card({
		title: "Link expired",
		message: "This link has expired or was already used. Run /eryn link in Discord, or text link to an Eryn number, for a new one.",
		status: 404,
		tone: "danger",
	});
}

export async function handleIdentityLink(request: Request, env: Env, ctx: ExecutionContext, path: string): Promise<Response> {
	const token = path.slice(IDENTITY_LINK_PATH.length);

	if (!TOKEN.test(token)) return expired();
	const claim = await control(env)
		.identityClaim(token)
		.catch(() => undefined);

	if (!claim) return expired();
	const user = await currentUser(env, request);

	if (!user) {
		const headers = new Headers({ location: "/login" });

		headers.append("set-cookie", returnCookie(path, new URL(request.url).protocol === "https:"));

		return new Response(null, { status: 303, headers });
	}

	const { surface, name } = describe(claim);

	if (request.method === "POST") {
		if (!sameOrigin(request)) return card({ title: "Not linked", message: "That request did not come from this site.", status: 400, tone: "danger" });

		try {
			await control(env).claimIdentity(token, user.id);
			createTracker(ctx, env, { userId: user.id })("eryn_identity_linked", { kind: claim.kind });

			return card({
				title: surface + " linked",
				message: "Messages from " + name + " now speak as " + user.email + ". You can close this tab.",
				tone: "success",
				extra: h`<a class="btn btn-outline btn-block" href="/console/account">Your account</a>`,
			});
		} catch (error) {
			return card({ title: "Not linked", message: describeError(error), status: 400, tone: "danger" });
		}
	}

	if (request.method !== "GET") return new Response(null, { status: 405, headers: { allow: "GET, POST" } });

	const form = h`<form method="post" action="${path}" class="auth-form"><button class="btn btn-primary btn-block" type="submit">Link ${surface}</button></form>${alert("info", "Not " + user.email + "? Log out, then open the link again.")}<form method="post" action="/logout"><button class="btn btn-ghost btn-block" type="submit">Log out</button></form>`;

	return card({
		title: "Link " + surface,
		message: "Link " + name + " to " + user.email + "? Messages from it will speak as you: your role in each server, your personal connections, and your machines.",
		extra: form,
	});
}