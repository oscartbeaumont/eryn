/**
 * The account page: a console user's linked identities and their machines.
 *
 * These belong to the person, not to a server, so they live outside the
 * server console under `/console/account`. Everything is server-rendered, and
 * every form posts back to an action in this module.
 */

import { createTracker } from "../analytics.ts";
import { normaliseNumber } from "../core/identity.ts";
import type { Identity } from "../core/schema.ts";
import { identifyUrl } from "../discord/oauth.ts";
import { control } from "../control/index.ts";
import { botError, describeError } from "../errors.ts";
import { createPairingCode, deviceApprove, deviceDeny } from "../machines/pairing.ts";
import type { JobView, MachineView } from "../machines/schema.ts";
import { currentUser, field, formFields, fromWorker } from "../platform/clients.ts";
import type { BrowserUser } from "../platform/clients.ts";
import { alert, badge, emptyState, pageHeader } from "./components.ts";
import { brandIcon, icon } from "./icons.ts";
import { h, raw } from "./markup.ts";
import type { Markup } from "./markup.ts";
import { appShell } from "./pages.ts";

const ACCOUNT_PATH = "/console/account";

const MACHINES_PATH = "/console/account/machines";

/** The code an iMessage link shows until the person texts it back. */
interface PendingImessage {
	readonly number: string;
	readonly code: string;
	readonly expiresAt: number;
}

function redirect(location: string): Response {
	return new Response(null, { status: 303, headers: { location } });
}

/** Same-origin check for a form post; a post from elsewhere is refused. */
function sameOrigin(request: Request): boolean {
	const origin = request.headers.get("origin");

	if (!origin) return true;

	try {
		return new URL(origin).origin === new URL(request.url).origin;
	} catch {
		return false;
	}
}

/** A time as distance rather than a timestamp, which no timezone has to agree on. */
function ago(at: number, now = Date.now()): string {
	const seconds = Math.max(0, Math.round((now - at) / 1000));

	if (seconds < 60) return "just now";
	const minutes = Math.round(seconds / 60);

	if (minutes < 60) return minutes === 1 ? "1 minute ago" : minutes + " minutes ago";
	const hours = Math.round(minutes / 60);

	if (hours < 24) return hours === 1 ? "1 hour ago" : hours + " hours ago";
	const days = Math.round(hours / 24);

	return days === 1 ? "1 day ago" : days + " days ago";
}

/** A wall clock in UTC, for expiries that must not depend on the reader's zone. */
function clock(at: number): string {
	return new Date(at).toISOString().slice(11, 16) + " UTC";
}

/** How long a code has left, in words. */
function remaining(until: number, now: number): string {
	const minutes = Math.max(0, Math.round((until - now) / 60_000));

	if (minutes <= 1) return "in under a minute";

	return "in about " + minutes + " minutes";
}

function jobLabel(job: JobView): string {
	return job.op === "run" ? "Agent turn" : job.op === "api" ? "API call" : "Machine check";
}

function jobBadge(status: JobView["status"]): Markup {
	switch (status) {
		case "done":
			return badge("Done", "success", true);
		case "failed":
			return badge("Failed", "destructive", true);
		case "cancelled":
			return badge("Cancelled", "outline", true);
		case "running":
			return badge("Running", "info", true);
		case "sent":
			return badge("Sent", "warning", true);
		default:
			return badge("Queued", "warning", true);
	}
}

function unfinished(status: JobView["status"]): boolean {
	return status === "queued" || status === "sent" || status === "running";
}

/** The account page, with the machines cards below the identities. */
function accountPath(query = ""): string {
	return ACCOUNT_PATH + (query ? "?" + query : "");
}

/** The machines cards are one group at the bottom of the account page. */
function machinesPath(query = ""): string {
	return accountPath(query) + "#machines";
}

/**
 * The account routes: linked identities and machines on one page at
 * `/console/account`. The old machines URL redirects to its section there.
 *
 * Signing in is required for every request, and a mutation must come from this
 * site. Unknown paths and actions fall through as not found.
 */
export async function handleAccount(
	request: Request,
	env: Env,
	url: URL,
	ctx: ExecutionContext,
): Promise<Response> {
	const user = await currentUser(env, request);

	if (!user) return redirect("/login");

	if (request.method === "POST") {
		if (!sameOrigin(request)) {
			const back = url.pathname.startsWith(MACHINES_PATH)
				? machinesPath("error=" + encodeURIComponent("That request did not come from this site."))
				: accountPath("error=" + encodeURIComponent("That request did not come from this site."));

			return redirect(back);
		}

		return await post(request, env, url, user, createTracker(ctx, env, { userId: user.id }));
	}

	if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
	if (url.pathname === MACHINES_PATH) return redirect(accountPath(url.search.slice(1)) + "#machines");
	if (url.pathname === ACCOUNT_PATH) {
		createTracker(ctx, env, { userId: user.id })("eryn_account_viewed");

		return await accountPage({ env, user, url });
	}

	return new Response("Not found", { status: 404 });
}

async function post(
	request: Request,
	env: Env,
	url: URL,
	user: BrowserUser,
	track: ReturnType<typeof createTracker>,
): Promise<Response> {
	const route = url.pathname;

	try {
		switch (route) {
			case ACCOUNT_PATH + "/discord": {
				const location = await identifyUrl(env, url.origin, user.id);

				track("eryn_identity_link_started", { kind: "discord" });

				return redirect(location);
			}
			case ACCOUNT_PATH + "/discord/unlink": {
				const externalId = field(await formFields(request), "externalId").trim();

				if (!externalId) throw botError("Pick a Discord account to unlink.");
				await control(env).unlinkIdentity(user.id, "discord", externalId);
				track("eryn_identity_unlinked", { kind: "discord" });

				return redirect(ACCOUNT_PATH + "?ok=" + encodeURIComponent("Discord unlinked."));
			}
			case ACCOUNT_PATH + "/imessage": {
				const number = field(await formFields(request), "number").trim();

				if (!number) throw botError("Enter the phone number to link.");
				const pending = await control(env).startImessageLink(user.id, number);

				track("eryn_identity_link_started", { kind: "imessage" });

				return await accountPage({
					env,
					user,
					url,
					pending: { number: normaliseNumber(number) ?? number, ...pending },
				});
			}
			case ACCOUNT_PATH + "/imessage/unlink": {
				const externalId = field(await formFields(request), "externalId").trim();

				if (!externalId) throw botError("Pick a number to unlink.");
				await control(env).unlinkIdentity(user.id, "imessage", externalId);
				track("eryn_identity_unlinked", { kind: "imessage" });

				return redirect(ACCOUNT_PATH + "?ok=" + encodeURIComponent("Number unlinked."));
			}
			case MACHINES_PATH + "/servers": {
				const fields = await formFields(request);
				const allowedServers = Object.entries(fields)
					.filter(([key, value]) => key.startsWith("server:") && value === "on")
					.map(([key]) => key.slice("server:".length));

				await fromWorker(env, url.origin).machines(user.id).setSettings({ allowedServers });
				track("eryn_machine_server_access_updated", { servers: allowedServers.length });

				return redirect(machinesPath("ok=" + encodeURIComponent("Allowed servers saved.")));
			}
			case MACHINES_PATH + "/pair": {
				const code = await createPairingCode(env, user.id);
				const query = new URLSearchParams({
					pending: "1",
					pair: code.code,
					expires: String(code.expiresAt),
					since: String(Date.now()),
				});

				track("eryn_machine_pairing_started");

				return redirect(machinesPath(query.toString()));
			}
			case MACHINES_PATH + "/rename": {
				const fields = await formFields(request);
				const id = field(fields, "id").trim();
				const name = field(fields, "name").trim();

				if (!id) throw botError("Pick a machine to rename.");
				if (!name) throw botError("Give the machine a name.");
				await fromWorker(env, url.origin).machines(user.id).rename(id, name);
				track("eryn_machine_renamed");

				return redirect(machinesPath("ok=" + encodeURIComponent("Machine renamed.")));
			}
			case MACHINES_PATH + "/remove": {
				const id = field(await formFields(request), "id").trim();

				if (!id) throw botError("Pick a machine to remove.");
				await fromWorker(env, url.origin).machines(user.id).revoke(id);
				track("eryn_machine_revoked");

				return redirect(machinesPath("ok=" + encodeURIComponent("Machine revoked. Pair it again to reconnect.")));
			}
			case MACHINES_PATH + "/cancel": {
				const id = field(await formFields(request), "id").trim();

				if (!id) throw botError("Pick a job to cancel.");
				await fromWorker(env, url.origin).machines(user.id).cancel(id);
				track("eryn_machine_job_cancelled");

				return redirect(machinesPath("ok=" + encodeURIComponent("Job cancelled.")));
			}
			case MACHINES_PATH + "/device": {
				const fields = await formFields(request);
				const code = field(fields, "code").trim();

				if (!code) throw botError("That device code is missing.");
				if (field(fields, "decision") === "deny") {
					await deviceDeny(env, code);
					track("eryn_machine_denied");

					return redirect(machinesPath("ok=" + encodeURIComponent("Machine denied.")));
				}

				await deviceApprove(env, code, user.id);
				track("eryn_machine_approved");

				return redirect(machinesPath("ok=" + encodeURIComponent("Machine approved. It appears below when it connects.")));
			}
			default:
				return new Response("Not found", { status: 404 });
		}
	} catch (error) {
		const message = "error=" + encodeURIComponent(describeError(error));

		return redirect(route.startsWith(MACHINES_PATH) ? machinesPath(message) : accountPath(message));
	}
}

function emailPanel(email: string): Markup {
	return h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Email</h2><div class="panel-desc">Where sign-in codes go. There is no password.</div></div></div><div class="rows"><div class="row"><span class="mark">${icon("mail")}</span><div class="row-main"><div class="row-title"><span class="truncate">${email}</span></div><div class="row-sub">Used to sign in and to accept invitations to servers.</div></div></div></div></section>`;
}

function discordPanel(identities: readonly Identity[]): Markup {
	const rows = identities.length
		? h`<div class="rows">${identities.map(
				(identity) =>
					h`<div class="row"><span class="mark mark-discord">${brandIcon("discord")}</span><div class="row-main"><div class="row-title"><span class="truncate">${identity.label ?? identity.externalId}</span>${badge("Discord", "discord")}</div><div class="row-sub">Linked ${ago(identity.linkedAt)}</div></div><div class="row-actions"><form method="post" action="${ACCOUNT_PATH}/discord/unlink"><input type="hidden" name="externalId" value="${identity.externalId}"><button class="btn-link danger" type="submit" aria-label="Unlink ${identity.label ?? identity.externalId}">Unlink</button></form></div></div>`,
			)}</div>`
		: "";

	return h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">Discord</h2><div class="panel-desc">Messages you send in a connected Discord server are treated as you.</div></div><div class="panel-action"><form method="post" action="${ACCOUNT_PATH}/discord"><button class="btn btn-outline btn-sm" type="submit">${icon("link")} Connect Discord</button></form></div></div>${rows}</section>`;
}

function imessagePanel(identities: readonly Identity[], pending?: PendingImessage): Markup {
	const rows = identities.length
		? h`<div class="rows">${identities.map(
				(identity) =>
					h`<div class="row"><span class="mark mark-imessage">${brandIcon("imessage")}</span><div class="row-main"><div class="row-title"><span class="truncate">${identity.label ?? identity.externalId}</span>${badge("iMessage", "success")}</div><div class="row-sub">Linked ${ago(identity.linkedAt)}</div></div><div class="row-actions"><form method="post" action="${ACCOUNT_PATH}/imessage/unlink"><input type="hidden" name="externalId" value="${identity.externalId}"><button class="btn-link danger" type="submit" aria-label="Unlink ${identity.label ?? identity.externalId}">Unlink</button></form></div></div>`,
			)}</div>`
		: "";
	const waiting = pending
		? h`<div class="stack-sm"><div class="label">Finish linking ${pending.number}</div><pre class="pre">link ${pending.code}</pre><p class="hint">Text that to any Eryn iMessage number from ${pending.number}. It works once, and the code expires at ${clock(pending.expiresAt)} (${remaining(pending.expiresAt, Date.now())}). <a href="${ACCOUNT_PATH}">Open your account</a> once it is sent and the number will be listed.</p></div>`
		: "";

	return h`<section class="panel"><div class="panel-head"><div><h2 class="panel-title">iMessage</h2><div class="panel-desc">Numbers you have proved you own. A message from one speaks as you.</div></div><span class="badge">${identities.length}</span></div>${rows}<div class="panel-body"><div class="stack-sm">${waiting}<form method="post" action="${ACCOUNT_PATH}/imessage" class="form-grid"><div class="field field-narrow"><label class="label" for="imessageNumber">Phone number</label><input class="input" id="imessageNumber" name="number" type="tel" placeholder="+1 555 010 4477" required autocomplete="tel" aria-describedby="imessageNumber-hint"><p class="hint" id="imessageNumber-hint">You prove the number by texting a short code back, so nothing is sent until you do.</p></div><div class="form-actions"><button class="btn btn-outline" type="submit">${icon("plus")} Add number</button></div></form></div></div></section>`;
}

async function accountPage(input: {
	readonly env: Env;
	readonly user: BrowserUser;
	readonly url: URL;
	readonly pending?: PendingImessage;
}): Promise<Response> {
	const { env, user, url } = input;
	const client = fromWorker(env, url.origin).machines(user.id);
	const [identities, machines, settings, servers] = await Promise.all([
		control(env).identities(user.id).catch(() => []),
		client.machines().catch(() => []),
		client.settings().catch(() => ({ allowedServers: [] })),
		control(env).listServers(user.id).catch(() => []),
	]);
	const jobPairs = await Promise.all(
		machines.map(async (machine) => [machine.id, await client.jobs(machine.id).catch(() => [])] as const),
	);
	const jobsByMachine = new Map(jobPairs);
	const now = Date.now();
	const discord = identities.filter((identity) => identity.kind === "discord");
	const numbers = identities.filter((identity) => identity.kind === "imessage");
	const ok = url.searchParams.get("ok") ?? undefined;
	const error = url.searchParams.get("error") ?? undefined;

	// The machines cards are one group, anchored for the account page's own
	// links and for the old /console/account/machines URL.
	const deviceCode = url.searchParams.get("code") ?? undefined;
	const pending = url.searchParams.get("pending") === "1";
	const pair = url.searchParams.get("pair") ?? undefined;
	const expiresAt = Number(url.searchParams.get("expires") ?? "0");
	const since = Number(url.searchParams.get("since") ?? "0");
	const expired = pair !== undefined && expiresAt > 0 && expiresAt <= now;
	const connectedSince =
		since > 0 && machines.some((machine) => machine.revokedAt === undefined && machine.lastSeenAt >= since);
	const pairingVisible = pair !== undefined && !expired && !connectedSince;
	const refresh = pending && pairingVisible && expiresAt > now ? 5 : undefined;

	const content = h`<div class="page-enter stack">${pageHeader({
		title: "Account",
		description: "How Eryn recognises you on Discord and iMessage, and the computers it may use for you.",
	})}${error ? alert("destructive", error) : ""}${ok ? alert("success", ok) : ""}${alert(
		"info",
		"Linked identities make your messages speak as you: your role in each server, your personal connections, and your machines.",
	)}${emailPanel(user.email)}${discordPanel(discord)}${imessagePanel(numbers, input.pending)}<section id="machines" class="stack" aria-labelledby="machines-title"><div><h2 class="card-title" id="machines-title">Machines</h2><div class="card-desc">Your own computers can run OpenCode for Eryn, so work happens on hardware you control. A machine that is offline keeps its queued work and picks it up when it reconnects.</div></div>${deviceCode ? devicePanel(deviceCode) : ""}${connectedSince && pending && !expired ? alert("success", "A machine connected. It is listed below.") : ""}${allowPanel(servers, settings.allowedServers)}${addPanel(url.origin, pair, expiresAt, pairingVisible, expired, refresh !== undefined)}${listPanel(machines, jobsByMachine, now)}</section></div>`;

	return appShell({
		title: "Account",
		email: user.email,
		content,
		refresh,
		refreshUrl: refresh === undefined || pair === undefined ? undefined : refreshUrl(pair, expiresAt, since),
	});
}

function refreshUrl(pair: string, expiresAt: number, since: number): string {
	const query = new URLSearchParams({ pending: "1", pair, expires: String(expiresAt) });

	if (since > 0) query.set("since", String(since));

	return ACCOUNT_PATH + "?" + query.toString();
}

function devicePanel(code: string): Markup {
	return h`<section class="panel"><div class="panel-head"><div><h3 class="panel-title">Approve this machine</h3><div class="panel-desc">A computer running OpenCode is asking to join your account. Only approve it if you started adding it just now.</div></div>${badge("Waiting", "warning", true)}</div><div class="panel-body"><div class="stack-sm"><div class="field field-narrow"><span class="label">Code shown on the machine</span><pre class="pre">${code}</pre></div><div class="form-actions"><form method="post" action="${MACHINES_PATH}/device"><input type="hidden" name="code" value="${code}"><input type="hidden" name="decision" value="approve"><button class="btn btn-primary" type="submit">${icon("check")} Approve</button></form><form method="post" action="${MACHINES_PATH}/device"><input type="hidden" name="code" value="${code}"><input type="hidden" name="decision" value="deny"><button class="btn btn-outline" type="submit">Deny</button></form></div></div></div></section>`;
}

function allowPanel(
	servers: ReadonlyArray<{ readonly id: string; readonly name: string }>,
	allowed: readonly string[],
): Markup {
	if (servers.length === 0) {
		return h`<section class="panel"><div class="panel-head"><div><h3 class="panel-title">1. Allow servers</h3><div class="panel-desc">Choose which of your servers may use these machines.</div></div></div><div class="panel-body">${emptyState({
			icon: "servers",
			title: "No servers yet",
			description: "Create a server first, then come back and allow it to use your machines.",
			action: h`<a class="btn btn-primary btn-sm" href="/console/new">${icon("plus")} Create server</a>`,
		})}</div></section>`;
	}
	const rows = servers.map(
		(server) =>
			h`<div class="check-item"><span class="row-main"><span class="row-title"><span class="truncate">${server.name}</span></span><span class="row-sub mono">${server.id}</span></span><span class="row-actions"><label class="check"><input type="checkbox" name="server:${server.id}" value="on"${allowed.includes(server.id) ? raw(" checked") : ""}><span class="sr-only">Allow ${server.name}</span></label></span></div>`,
	);

	return h`<section class="panel"><div class="panel-head"><div><h3 class="panel-title">1. Allow servers</h3><div class="panel-desc">Choose which of your servers may send work to these machines. With none ticked, no server can use them.</div></div></div><form method="post" action="${MACHINES_PATH}/servers"><div class="checklist">${rows}</div><div class="panel-body"><div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">Save allowed servers</button></div></div></form></section>`;
}

function addPanel(
	origin: string,
	pair: string | undefined,
	expiresAt: number,
	visible: boolean,
	expired: boolean,
	refreshing: boolean,
): Markup {
	const form = h`<form method="post" action="${MACHINES_PATH}/pair"><div class="form-actions"><button class="btn btn-primary" type="submit">${icon("terminal")} Add a machine</button></div></form><p class="hint">You get a one-time code and the exact entry to paste. Nothing downloads here.</p>`;
	const body =
		visible && pair !== undefined
			? pairingBody(origin, pair, expiresAt, refreshing)
			: expired
				? h`<div class="stack-sm">${alert("warning", "That pairing code expired before a machine connected. Create a new one.")}${form}</div>`
				: form;

	return h`<section class="panel"><div class="panel-head"><div><h3 class="panel-title">2. Add a machine</h3><div class="panel-desc">OpenCode on that computer needs one plugin entry. Pairing is one-time; afterwards it reconnects on its own.</div></div></div><div class="panel-body">${body}</div></section>`;
}

function pairingBody(origin: string, code: string, expiresAt: number, refreshing: boolean): Markup {
	const config = JSON.stringify(
		{ plugins: [{ package: origin + "/machines/plugin.js", options: { pair: code } }] },
		null,
		2,
	);
	const prompt =
		"Add this plugin entry to my global OpenCode config (create the file if needed, keep existing settings), then tell me to restart OpenCode:\n\n" +
		config;

	return h`<div class="stack"><div><div class="label">Config entry</div><p class="hint">Add this to the global OpenCode config on that machine: <code>~/.config/opencode/opencode.jsonc</code> on macOS and Linux, or <code>%APPDATA%\\opencode\\opencode.jsonc</code> on Windows.</p><pre class="pre">${config}</pre></div><div class="field"><label class="label" for="pairPrompt">Or ask OpenCode</label><textarea class="textarea code" id="pairPrompt" rows="6"${raw(" readonly")} aria-describedby="pairPrompt-hint">${prompt}</textarea><p class="hint" id="pairPrompt-hint">Paste that into a conversation with OpenCode on the machine you are adding.</p></div><p class="hint">Then restart OpenCode there. This page shows the machine below once it connects.${refreshing ? " It checks every few seconds." : ""}</p><p class="hint">The code is <span class="code-chip">${code}</span> and expires at ${clock(expiresAt)}.</p><div class="form-actions"><a class="btn btn-ghost btn-sm" href="${machinesPath()}">Hide this code</a></div></div>`;
}

function listPanel(
	machines: readonly MachineView[],
	jobsByMachine: ReadonlyMap<string, readonly JobView[]>,
	now: number,
): Markup {
	const body = machines.length
		? machines.map((machine) => machineBlock(machine, jobsByMachine.get(machine.id) ?? [], now))
		: h`<div class="panel-body">${emptyState({
				icon: "terminal",
				title: "No machines yet",
				description: "Add one above. Once it connects, its name, directories, and queued work appear here.",
			})}</div>`;

	return h`<section class="panel"><div class="panel-head"><div><h3 class="panel-title">Your machines</h3><div class="panel-desc">Computers that run work for Eryn, and the jobs they have taken.</div></div><span class="badge">${machines.length}</span></div>${body}</section>`;
}

function machineBlock(machine: MachineView, jobs: readonly JobView[], now: number): Markup {
	const revoked = machine.revokedAt !== undefined;
	const state = revoked
		? badge("Revoked", "destructive")
		: machine.online
			? badge("Online", "success", true)
			: badge("Offline", "outline", true);
	const meta = [machine.hostname, machine.platform, "last seen " + ago(machine.lastSeenAt, now)]
		.filter((part) => part !== "")
		.join(" · ");
	const directories = machine.directories.length
		? h`<div class="row-sub mono">${machine.directories.join(" · ")}</div>`
		: "";
	const actions = revoked
		? ""
		: h`${renameForm(machine)}${removeForm(machine)}`;

	return h`<div class="mapping"><div class="mapping-top"><span class="mark">${icon("terminal")}</span><div class="mapping-main"><div class="row-title"><span class="truncate">${machine.name}</span>${state}${machine.queued > 0 ? badge(machine.queued + " queued", "warning") : ""}</div><div class="row-sub">${meta}</div>${directories}</div></div>${actions}${jobsBlock(jobs, now, machine.name)}</div>`;
}

function renameForm(machine: MachineView): Markup {
	const id = "machine-name-" + machine.id;

	return h`<details class="disclosure"><summary>${icon("chevron-right")} Rename<span class="sr-only"> ${machine.name}</span></summary><div class="disclosure-body"><form method="post" action="${MACHINES_PATH}/rename" class="form-grid"><input type="hidden" name="id" value="${machine.id}"><div class="field"><label class="label" for="${id}">Name</label><input class="input" id="${id}" name="name" value="${machine.name}" maxlength="80" required></div><button class="btn btn-outline btn-sm" type="submit" aria-label="Save name for ${machine.name}">Save name</button></form></div></details>`;
}

function removeForm(machine: MachineView): Markup {
	return h`<details class="disclosure"><summary>${icon("chevron-right")} Remove<span class="sr-only"> ${machine.name}</span></summary><div class="disclosure-body"><p class="hint">Revoking stops this machine's connection and cancels its queued work. Pair it again to bring it back.</p><form method="post" action="${MACHINES_PATH}/remove"><input type="hidden" name="id" value="${machine.id}"><button class="btn btn-danger btn-sm" type="submit" aria-label="Revoke access to ${machine.name}">Revoke access</button></form></div></details>`;
}

function jobsBlock(jobs: readonly JobView[], now: number, machineName: string): Markup {
	const body = jobs.length
		? h`<div class="rows">${jobs.slice(0, 10).map((job) => jobRow(job, now))}</div>`
		: h`<p class="hint">No work has run on this machine yet.</p>`;

	return h`<details class="disclosure"><summary>${icon("chevron-right")} Recent jobs<span class="sr-only"> for ${machineName}</span>${jobs.length > 0 ? badge(String(jobs.length), "outline") : ""}</summary><div class="disclosure-body">${body}${jobs.length > 10 ? h`<p class="hint">Showing the 10 most recent.</p>` : ""}</div></details>`;
}

function jobRow(job: JobView, now: number): Markup {
	const cancel = unfinished(job.status)
		? h`<form method="post" action="${MACHINES_PATH}/cancel"><input type="hidden" name="id" value="${job.id}"><button class="btn-link danger" type="submit" aria-label="Cancel ${jobLabel(job)} from ${ago(job.createdAt, now)}">Cancel</button></form>`
		: "";
	const detail = ago(job.createdAt, now) + (job.error ? " · " + job.error : "");

	return h`<div class="row"><div class="row-main"><div class="row-title"><span class="truncate">${jobLabel(job)}</span>${jobBadge(job.status)}</div><div class="row-sub">${detail}</div></div><div class="row-actions">${cancel}</div></div>`;
}
