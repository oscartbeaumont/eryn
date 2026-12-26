/**
 * The agent runtime for one server.
 *
 * It owns the embedded host, one OpenCode project per channel, and the
 * automations that turn Hub's `message` events into agent turns. Nothing here
 * knows how a message is delivered: replies leave through the MCP server.
 */

import { capture } from "../analytics.ts";
import { log } from "../config.ts";
import { SERVER_ROOT, channelRoot } from "../core/paths.ts";
import type { InboundMessage } from "../core/schema.ts";
import { describeError } from "../errors.ts";
import type { HostConfig } from "./host.ts";
import type { HostInterface } from "../agent/host.ts";
import { seedChannel } from "./seed.ts";
import type {
	Conversation,
	Project,
	TriggerPromptResult,
	TriggerReadResult,
} from "./models.ts";
import { grantRule } from "../core/policy.ts";
import type { Principal, Rule } from "../core/policy.ts";
import type { LinkStore } from "../mcp/links.ts";
import { PluginRuntime } from "../plugins/remote/index.ts";
import { ApprovalBroker } from "./approvals.ts";
import { ConnectBroker } from "./connect.ts";
import type { McpLink } from "../core/schema.ts";
import type { TurnPrincipal } from "../mcp/host-fetch.ts";
import type { ApprovalField } from "./approvals.ts";
import { stringField, toJsonObject } from "../json.ts";
import { fromObject } from "../platform/clients.ts";
import type { Schema } from "effect";
import type { Mutable } from "../mutable.ts";

export interface AgentDeps {
	readonly env: Env;
	readonly storage: DurableObjectStorage;
	/** The storage OpenCode gets, whose alarm calls share the Server's alarm. */
	readonly hostStorage: DurableObjectStorage;
	readonly serverId: string;
	readonly origin: () => string | undefined;
	/** Every bound conversation, joined with its project. */
	readonly conversations: () => Promise<Conversation[]>;
	readonly saveProject: (project: Project) => Promise<void>;
	readonly settings: () => Promise<{ model: string; timeZone?: string }>;
	readonly connections: () => Promise<HostConfig["connections"]>;
	readonly links: () => Promise<HostConfig["links"]>;
	/** The server's link storage, which the host's MCP fetch shares. */
	readonly linkStore: LinkStore;
	/**
	 * Ask a speaker to connect a personal MCP account where they are. Returns
	 * false when they cannot be asked.
	 */
	readonly promptConnection: (principal: TurnPrincipal & { readonly channel: string }, link: McpLink) => Promise<boolean>;
	/** A host finished building. The Server arms its idle check from here. */
	readonly hostStarted: () => void;
}

interface RunningHost {
	readonly promise: Promise<HostInterface>;
	readonly signature: string;
}

/** Split a `provider/model#variant` reference. */
interface CreateSessionRequest {
	title: string;
	location: { directory: string };
	model?: ModelRef;
}

interface ModelRef {
	readonly providerID: string;
	readonly id: string;
	readonly variant?: string;
}

function modelRef(model: string): ModelRef | undefined {
	const [base, variant] = model.split("#", 2);
	const slash = (base ?? "").indexOf("/");

	if (slash <= 0) return undefined;
	const providerID = (base ?? "").slice(0, slash);
	const id = (base ?? "").slice(slash + 1);

	return variant ? { providerID, id, variant } : { providerID, id };
}

interface CommandSummary {
	name: string;
	description?: string;
}

const HOST_VERSION = "8";

/** Host events that mean a conversation is moving. */
const TURN_EVENT = /^(session|message|permission|question)\./;

/** The name Eryn's own messaging MCP server has in every host. */
const ERYN_MCP = "eryn";

function automationName(channelId: string): string {
	return "messages:" + channelId;
}

function renderMessage(message: InboundMessage): string {
	const lines = [
		"[" + message.provider + " message from " + message.author.name + " in " + message.channel + "]",
		message.text || "(no text)",
	];

	for (const attachment of message.attachments) {
		lines.push("[attachment] " + (attachment.name ?? attachment.url) + " " + attachment.url);
	}

	lines.push(
		"",
		"Reply with send_message if a reply is warranted.",
		'If this conversation has no message watch yet, create one now with watch_mcp_event: server "eryn", event "message", arguments {"channel":"' +
			message.channel +
			'"}, named "messages:' +
			message.channel +
			'". Do this once per conversation.',
	);

	return lines.join("\n");
}

/** How long an MCP trigger waits for its turn before returning "running". */
const TRIGGER_WAIT_MS = 20_000;

function renderTrigger(name: string, text: string, kind: "mcp" | "webhook"): string {
	if (kind === "webhook") {
		return [
			"[Webhook: " + name + "]",
			"This prompt arrived through a webhook. Nobody is waiting for your reply,",
			"so use this conversation's messaging tools if people should hear about it.",
			"",
			text,
		].join("\n");
	}

	return [
		"[MCP trigger: " + name + "]",
		"This prompt arrived through an MCP trigger from an external agent.",
		"Answer it directly in your response text. Do not call send_message, start_thread,",
		"or any other messaging tool: the caller receives your final text reply.",
		"",
		text,
	].join("\n");
}

export class ServerAgent {
	private running: RunningHost | undefined;
	private readonly sessionChannel = new Map<string, string>();
	private readonly attaching = new Map<string, Promise<Conversation>>();
	private readonly channelSession = new Map<string, string>();
	private readonly grants = new Map<string, Rule[]>();
	/** Remote plugin state for this server, reset for every host build. */
	readonly runtime = new PluginRuntime();
	private readonly triggerTurns = new Map<string, number>();
	private readonly approvals: ApprovalBroker;
	private readonly connections: ConnectBroker;
	private consuming: Promise<void> | undefined;
	private abort: AbortController | undefined;
	private readyAt = 0;
	/** Sessions OpenCode reports as running a turn, from `session.status` events. */
	private readonly busySessions = new Set<string>();
	/**
	 * When the host last sent an event about a turn. A running turn streams them
	 * steadily, and \`session.status\` idle is the last one, so this is when the
	 * conversation last moved. Bus-wide events are not counted, so a periodic
	 * one cannot keep an idle host up.
	 */
	lastTurnEventAt = 0;

	constructor(private readonly deps: AgentDeps) {
		this.connections = new ConnectBroker({
			prompt: async (principal, link) =>
				principal.channel ? await this.deps.promptConnection({ ...principal, channel: principal.channel }, link) : false,
		});
		this.approvals = new ApprovalBroker({
			send: async (message) => {
				await this.hub().send(message);
			},
			replyPermission: async (input) => {
				const host = await this.currentHost();

				if (!host) return;
				await host.permission.reply(input);
			},
			replyForm: async (input) => {
				const host = await this.currentHost();

				if (!host) return;
				await host.session.form.reply(input);
			},
			cancelForm: async (input) => {
				const host = await this.currentHost();

				if (!host) return;
				await host.session.form.cancel(input);
			},
			grant: (sessionID, tool) => this.grant(sessionID, tool),
		});
	}

	rootForSession(sessionID: string): string {
		const channel = this.sessionChannel.get(sessionID);

		return channel ? channelRoot(channel) : SERVER_ROOT;
	}

	/** Whether a live host is likely to have its MCP event stream open. */
	ready(): boolean {
		return this.running !== undefined && Date.now() >= this.readyAt;
	}

	hasHost(): boolean {
		return this.running !== undefined;
	}

	/**
	 * Whether closing the host now would lose work: a turn is running, a person
	 * is being asked something, or a trigger or attach is still in progress.
	 * Everything here lives in memory and does not survive the object sleeping.
	 */
	busy(): boolean {
		return (
			this.busySessions.size > 0 ||
			this.approvals.waiting > 0 ||
			this.connections.size > 0 ||
			this.triggerTurns.size > 0 ||
			this.attaching.size > 0 ||
			this.handling.size > 0
		);
	}

	/**
	 * What a sleeping host would miss. Time-based automations only need a wake
	 * at their next due time. Watches on Eryn's own MCP server are caught up by
	 * the next inbound message, because OpenCode resumes a watch from its saved
	 * cursor. A watch on any other MCP server needs the stream held open, so a
	 * server with one stays awake.
	 */
	async sleepPlan(): Promise<{ readonly keepAwake: boolean; readonly nextDueAt?: number }> {
		const host = this.running ? await this.running.promise.catch(() => undefined) : undefined;

		if (!host) return { keepAwake: false };
		const automations = await host.experimental.automation.list();
		let nextDueAt: number | undefined;
		let keepAwake = false;

		for (const automation of automations) {
			if (automation.status !== "active") continue;

			if (automation.trigger.type === "event") {
				if (automation.trigger.server !== ERYN_MCP) keepAwake = true;
				continue;
			}

			if (automation.nextDueAt !== undefined) nextDueAt = Math.min(nextDueAt ?? Infinity, automation.nextDueAt);
		}

		return nextDueAt === undefined ? { keepAwake } : { keepAwake, nextDueAt };
	}

	/** Build or reuse a host whose inputs have not changed. */
	async ensureHost(): Promise<HostInterface> {
		const origin = this.deps.origin();

		if (!origin) throw new Error("Eryn does not know its public URL yet. Open the site once.");
		// The OpenCode host is large. Import it when a server actually needs it,
		// not while the Worker is evaluating every Durable Object export.
		const { buildHost, hostSignature } = await import("./host.ts");
		const [connections, links, signature, settings] = await Promise.all([
			this.deps.connections(),
			this.deps.links(),
			hostSignature(this.deps.storage),
			this.deps.settings(),
		]);
		const config: HostConfig = {
			connections,
			links,
			model: settings.model,
			timeZone: settings.timeZone ?? "UTC",
			workspace: signature,
		};
		const key = JSON.stringify({
			host: HOST_VERSION,
			deploy: this.deps.env.CF_VERSION?.id ?? "",
			timeZone: config.timeZone,
			connections: connections.map((entry) => entry.integrationID + ":" + entry.method + ":" + entry.key),
			links: links.map((entry) =>
				[entry.id, entry.url, entry.token ?? "", entry.enabled === false ? "off" : "on", entry.header ?? "", entry.prefix ?? ""].join(":"),
			),
			workspace: signature,
		});

		if (this.running?.signature === key) return await this.running.promise;

		const previous = this.running?.promise;

		// A rebuild replaces the event stream the old host was serving.
		this.abort?.abort();
		this.abort = undefined;
		this.consuming = undefined;
		this.approvals.close();
		this.connections.close();
		this.busySessions.clear();
		// Plugin status describes the plugins this build loads, not a previous one.
		this.runtime.reset();
		const promise = buildHost(config, {
			env: this.deps.env,
			storage: this.deps.storage,
			hostStorage: this.deps.hostStorage,
			serverId: this.deps.serverId,
			origin,
			rootForSession: (sessionID) => this.rootForSession(sessionID),
			contextFor: (sessionID) => this.contextFor(sessionID),
			grantFor: (sessionID) => this.grants.get(sessionID) ?? [],
			principalFor: (sessionID) => this.principalFor(sessionID),
			requestConnection: async (request) => await this.connections.request(request),
			linkStore: this.deps.linkStore,
			runtime: this.runtime,
		});

		this.running = { promise, signature: key };
		this.readyAt = Date.now() + 3_000;
		const started = Date.now();

		void promise
			.then(async (host) => {
				this.readyAt = Date.now() + 3_000;
				// Every message after an idle close pays this, so it is worth seeing.
				log("server", "host started in " + (Date.now() - started) + "ms");
				this.deps.hostStarted();
				this.startConsuming(host);
				await this.attachAll(host);
				await previous?.then((old) => old.close()).catch(() => undefined);
			})
			.catch((error: unknown) => {
				if (this.running?.promise === promise) this.running = undefined;
				log("server", "host build failed: " + describeError(error));
			});

		return await promise;
	}

	/** Run OpenCode's workspace suspend, which it scheduled through the shared alarm. */
	async workspaceAlarm(): Promise<void> {
		const host = this.running ? await this.running.promise.catch(() => undefined) : undefined;

		await host?.alarm();
	}

	/** Ensure the host and every bound channel's session and automation. */
	async wake(): Promise<void> {
		const host = await this.ensureHost();

		this.startConsuming(host);
	}

	/**
	 * Rebuild the host from the current workspace and settings.
	 *
	 * This is the equivalent of OpenCode's own reload: the config, skills, and
	 * instructions are re-read, open sessions are reattached, and the old host is
	 * closed. A turn in flight is interrupted, so a save is a deliberate restart.
	 */
	async reload(): Promise<void> {
		await this.close();
		await this.wake();
	}

	private async attachAll(host: HostInterface): Promise<void> {
		for (const channel of await this.deps.conversations()) {
			try {
				await this.attach(host, channel);
			} catch (error) {
				log("server", "could not attach " + channel.channelId + ": " + describeError(error));
			}
		}
	}

	/** Create the session and message automation for one channel. */
	async attach(host: HostInterface, input: Conversation): Promise<Conversation> {
		const pending = this.attaching.get(input.channelId);

		if (pending) return await pending;
		const run = this.attachInner(host, input).finally(() => {
			this.attaching.delete(input.channelId);
		});

		this.attaching.set(input.channelId, run);

		return await run;
	}

	private async attachInner(host: HostInterface, input: Conversation): Promise<Conversation> {
		await seedChannel(this.deps.storage, input.channelId, input.provider, input.name);
		const root = channelRoot(input.channelId);
		const ref = modelRef((await this.deps.settings()).model);
		let sessionID = input.sessionID;

		if (sessionID) {
			try {
				await host.sessions.get({ sessionID });
			} catch {
				sessionID = undefined;
			}
		}

		if (!sessionID) {
			const request: CreateSessionRequest = {
				title: input.name ?? input.channelId,
				location: { directory: root },
			};

			if (ref) request.model = ref;
			const session = await host.sessions.create(request);

			sessionID = session.id;
		}

		this.sessionChannel.set(sessionID, input.channelId);
		this.channelSession.set(input.channelId, sessionID);

		if (ref) {
			await host.sessions
				.switchModel({ sessionID, model: ref })
				.catch((error: unknown) => log("server", "could not set the model: " + describeError(error)));
		}

		let automationID = input.automationID;
		const name = automationName(input.channelId);

		// The agent creates the watch itself through `watch_mcp_event`; this only
		// discovers one it has already made, so a restart keeps using it. The id
		// is taken from the host rather than memory: a watch deleted from the UI
		// must not keep suppressing prompts forever.
		try {
			const automations = await host.experimental.automation.list({ sessionID });
			// A paused or finished watch delivers nothing, so it must not suppress
			// the direct prompt either.
			const existing = automations.find((entry) => entry.name === name && entry.status === "active");

			automationID = existing?.id;
		} catch (error) {
			log("server", "could not list automations: " + describeError(error));
		}

		await this.deps.saveProject({ channelId: input.channelId, sessionID, automationID });
		await this.hub().rememberSession(sessionID, input.channelId).catch(() => undefined);

		return { ...input, sessionID, automationID };
	}

	private hub() {
		return fromObject(this.deps.env).hub(this.deps.serverId);
	}

	private async currentHost(): Promise<HostInterface | undefined> {
		return this.running ? await this.running.promise : undefined;
	}

	/** Follow permission and form events so they can be answered in chat. */
	private readonly handling = new Set<Promise<void>>();

	private trackEvent(event: unknown): void {
		const run = (async () => {
			try {
				await this.handleEvent(event as never);
			} catch (error) {
				log("server", "could not handle a host event: " + describeError(error));
			}
		})();

		this.handling.add(run);
		void run.finally(() => this.handling.delete(run));
	}

	private startConsuming(host: HostInterface): void {
		if (this.consuming) return;
		const controller = new AbortController();

		this.abort = controller;
		const loop = (async () => {
			for await (const event of host.events.subscribe({ signal: controller.signal })) {
				// An approval waits for a person, sometimes for minutes. Awaiting it
				// here would stall every other event until the SDK's buffer overflows
				// and the stream ends, so each event runs on its own.
				this.trackEvent(event);
			}
		})();
		const settled = loop
			.catch((error: unknown) => log("server", "host event stream ended: " + describeError(error)))
			.finally(() => {
				if (this.consuming === settled) this.consuming = undefined;
			});

		this.consuming = settled;
	}

	private async handleEvent(raw: Schema.Json | undefined): Promise<void> {
		const event = toJsonObject(raw);
		const type = stringField(event, "type");
		const data = toJsonObject(event?.data);

		if (!type || !data) return;
		if (TURN_EVENT.test(type)) this.lastTurnEventAt = Date.now();

		if (type === "session.status") {
			const sessionID = stringField(data, "sessionID");
			const status = stringField(toJsonObject(data.status), "type");

			if (!sessionID || !status) return;
			if (status === "idle") this.busySessions.delete(sessionID);
			else this.busySessions.add(sessionID);

			return;
		}

		if (type === "permission.asked") {
			const sessionID = stringField(data, "sessionID");
			const requestID = stringField(data, "id");
			const channel = sessionID ? this.sessionChannel.get(sessionID) : undefined;

			if (!sessionID || !requestID || !channel) return;
			const context = await this.contextFor(sessionID);
			const approval: Parameters<ApprovalBroker["permission"]>[0] = {
				sessionID,
				channel,
				requestID,
				action: stringField(data, "action") ?? "tool",
				resources: Array.isArray(data.resources)
					? data.resources.filter((value): value is string => typeof value === "string")
					: [],
			};

			if (context?.authorId) approval.requesterId = context.authorId;
			if (context?.name) approval.requesterName = context.name;
			void capture(
				this.deps.env,
				"eryn_approval_requested",
				{ tool: approval.action },
				{ serverId: this.deps.serverId },
			);
			const decision = await this.approvals.permission(approval);

			void capture(
				this.deps.env,
				"eryn_approval_answered",
				{ tool: approval.action, decision },
				{ serverId: this.deps.serverId },
			);

			return;
		}

		if (type === "form.created") {
			const form = toJsonObject(data.form);
			const sessionID = stringField(form, "sessionID") ?? stringField(data, "sessionID");

			if (!form || !sessionID) return;
			const channel = this.sessionChannel.get(sessionID);

			if (!channel) return;
			const context = await this.contextFor(sessionID);
			const formID = stringField(form, "id");
			const title = stringField(form, "title") ?? "Input needed";

			if (!formID) return;
			const request: Parameters<ApprovalBroker["form"]>[0] = {
				sessionID,
				channel,
				formID,
				title,
				fields: form.fields,
			};

			if (context?.authorId) request.requesterId = context.authorId;
			void capture(this.deps.env, "eryn_form_requested", {}, { serverId: this.deps.serverId });
			await this.approvals.form(request);
		}
	}

	/** Consume an approval or form answer before it becomes a new turn. */
	async consumeText(channel: string, text: string, userId?: string): Promise<boolean> {
		return await this.approvals.consumeText(channel, text, userId);
	}

	/** The fields of a pending form, for a Discord modal. */
	formDefinition(id: string): { title: string; fields: readonly ApprovalField[] } | undefined {
		return this.approvals.formDefinition(id);
	}

	/** Submit a Discord modal as one form answer. */
	async submitForm(id: string, values: Record<string, string>, userId: string | undefined): Promise<boolean> {
		return await this.approvals.submitForm(id, values, userId);
	}

	/** Resolve an approval from a Discord button or another caller. */
	async replyApproval(
		approvalId: string,
		decision: "once" | "always" | "block",
		userId: string | undefined,
	): Promise<boolean> {
		return await this.approvals.reply(approvalId, decision, userId);
	}

	/** The conversation and permissions Hub resolved for a session. */
	private async contextFor(sessionID: string): Promise<Principal | undefined> {
		try {
			return await this.hub().context(sessionID);
		} catch (error) {
			log("server", "could not read the turn context: " + describeError(error));

			return undefined;
		}
	}

	/** The speaker, their console user, and the conversation behind a session's turn. */
	private async principalFor(sessionID: string): Promise<(TurnPrincipal & { readonly channel: string }) | undefined> {
		const principal = await this.contextFor(sessionID);

		if (!principal) return undefined;

		const result: Mutable<TurnPrincipal & { channel: string }> = {
			name: principal.name,
			channel: principal.channel,
			authorId: principal.authorId,
		};

		if (principal.userId) result.userId = principal.userId;
		if (principal.identityKind) result.identityKind = principal.identityKind;

		return result;
	}

	/**
	 * A personal credential was stored for a subject. Any tool call waiting on
	 * it goes ahead.
	 */
	personalConnected(linkId: string, subject: string): void {
		this.connections.connected(linkId, subject);
	}

	/**
	 * Revoke one credential, or every credential an integration was given for an
	 * older connection that never recorded which one it owns.
	 */
	async forgetCredential(integrationID: string, credentialID?: string): Promise<void> {
		const host = this.running ? await this.running.promise.catch(() => undefined) : undefined;

		if (!host) return;
		const credentials = await host.credential.list().catch(() => []);

		for (const entry of credentials) {
			if (entry.integrationID !== integrationID) continue;
			if (credentialID && entry.id !== credentialID) continue;
			await host.credential.remove({ credentialID: entry.id }).catch(() => undefined);
		}
	}

	/** Make a credential the one its integration uses, when the host is running. */
	async activateCredential(credentialID: string): Promise<void> {
		const host = this.running ? await this.running.promise.catch(() => undefined) : undefined;

		if (!host) return;
		await host.credential.activate({ credentialID }).catch(() => undefined);
	}

	/** Remember an `always` decision for the rest of this session. */
	async grant(sessionID: string, action: string): Promise<void> {
		const grants = this.grants.get(sessionID) ?? [];

		grants.push(grantRule(action));
		this.grants.set(sessionID, grants);
	}

	/** Attach a new conversation, after Hub has bound it. */
	async attachChannel(input: Conversation): Promise<Conversation> {
		const host = await this.ensureHost();

		return await this.attach(host, input);
	}

	/**
	 * Prompt a conversation directly while its agent-owned message watch is
	 * absent. Hub has already accepted the message, so a conversation it opened
	 * (a mention, a new iMessage sender, a thread) gets its project here.
	 */
	async prompt(message: InboundMessage): Promise<boolean> {
		const host = await this.ensureHost();
		const channel = message.channel;
		const existing = (await this.deps.conversations()).find((entry) => entry.channelId === channel);
		const record = await this.attach(
			host,
			existing ?? { channelId: channel, provider: message.provider, name: message.channelName ?? message.author.name },
		);

		// Freeze who is asking before the turn starts, so a message arriving
		// mid-turn cannot change the permissions this turn runs with.
		if (record.sessionID) await this.freezePrincipal(record.sessionID, channel);

		// Once the agent has created its watch, the event drives the turn and
		// prompting here would run it twice. The host may have been asleep: the
		// watch resumes from its saved cursor when the host starts, so Hub replays
		// this message to it and the turn still happens exactly once.
		if (record.automationID) return false;

		if (!record.sessionID) return false;
		const ref = modelRef((await this.deps.settings()).model);

		if (ref) await host.sessions.switchModel({ sessionID: record.sessionID, model: ref }).catch(() => undefined);
		await host.sessions.prompt({
			sessionID: record.sessionID,
			text: renderMessage(message),
		});

		return true;
	}

	/**
	 * Prompt a conversation from an MCP trigger, as the owner, and optionally
	 * wait for the turn so the caller can read the assistant's text.
	 *
	 * This deliberately bypasses the inbound message path: a trigger is not a
	 * surface, and it must not depend on a message watch being absent.
	 */
	async trigger(input: {
		readonly conversation: Conversation;
		readonly triggerId: string;
		readonly triggerName: string;
		/** The console user whose identity this trigger turn speaks as. */
		readonly ownerUserId?: string;
		readonly text: string;
		readonly wait: boolean;
		readonly kind?: "mcp" | "webhook";
	}): Promise<TriggerPromptResult> {
		const host = await this.ensureHost();
		const record = await this.attach(host, input.conversation);
		const sessionID = record.sessionID;

		if (!sessionID) throw new Error("The conversation has no agent session.");

		await this.hub().bindTriggerPrincipal(
			sessionID,
			record.channelId,
			input.triggerId,
			input.triggerName,
			input.ownerUserId,
		);

		const ref = modelRef((await this.deps.settings()).model);

		if (ref) {
			await host.sessions
				.switchModel({ sessionID, model: ref })
				.catch((error: unknown) => log("server", "could not set the trigger model: " + describeError(error)));
		}

		const before = new Set<string>(
			(await this.triggerMessages(host, sessionID)).map((message) => message.id),
		);

		this.triggerTurns.set(sessionID, (this.triggerTurns.get(sessionID) ?? 0) + 1);

		try {
			await host.sessions.prompt({
				sessionID,
				text: renderTrigger(input.triggerName, input.text, input.kind ?? "mcp"),
				delivery: "queue",
			});

			if (!input.wait) {
				this.continueTrigger(host, sessionID, input.triggerId);

				return { channelId: record.channelId, sessionID, status: "running" };
			}

			const completed = await this.waitForTrigger(host, sessionID);
			const reply = await this.triggerReply(host, sessionID, before);

			if (completed) {
				await this.finishTrigger(sessionID, input.triggerId);
			} else {
				// The turn outlived the MCP call. Drop its owner authority when it
				// finishes; a real message also clears it in Hub.
				this.continueTrigger(host, sessionID, input.triggerId);
			}

			return {
				channelId: record.channelId,
				sessionID,
				status: completed ? reply.status : "running",
				text: reply.text,
			};
		} catch (error) {
			await this.finishTrigger(sessionID, input.triggerId);

			throw error;
		}
	}

	/** Read the latest assistant text for a trigger without prompting it. */
	async triggerRead(conversation: Conversation): Promise<TriggerReadResult> {
		const sessionID = conversation.sessionID;

		if (!sessionID) return { channelId: conversation.channelId, status: "running" };
		const host = this.running ? await this.running.promise.catch(() => undefined) : undefined;

		if (!host) return { channelId: conversation.channelId, status: "running" };
		const reply = await this.triggerReply(host, sessionID);

		return { channelId: conversation.channelId, status: reply.status, text: reply.text };
	}

	/** Wait for a turn that outlived the MCP call, then drop trigger authority. */
	private continueTrigger(host: HostInterface, sessionID: string, triggerId: string): void {
		void host.experimental.session
			.wait({ sessionID })
			.catch(() => undefined)
			.then(() => this.finishTrigger(sessionID, triggerId))
			.catch(() => undefined);
	}

	/**
	 * Drop one in-flight trigger turn. The frozen principal survives while
	 * another trigger turn is still queued in the same session.
	 */
	private async finishTrigger(sessionID: string, triggerId: string): Promise<void> {
		const active = (this.triggerTurns.get(sessionID) ?? 1) - 1;

		if (active > 0) {
			this.triggerTurns.set(sessionID, active);

			return;
		}

		this.triggerTurns.delete(sessionID);
		await this.hub().clearTriggerPrincipal(sessionID, triggerId).catch(() => undefined);
	}

	private async waitForTrigger(host: HostInterface, sessionID: string): Promise<boolean> {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<"timeout">((resolve) => {
			timer = setTimeout(() => resolve("timeout"), TRIGGER_WAIT_MS);
		});
		const done = host.experimental.session
			.wait({ sessionID })
			.then(() => "done" as const)
			.catch(() => "done" as const);
		const result = await Promise.race([done, timeout]);

		if (timer !== undefined) clearTimeout(timer);

		return result === "done";
	}

	/** The most recent messages, oldest first, so a new turn can be diffed. */
	private async triggerMessages(host: HostInterface, sessionID: string) {
		const response = await host.message
			.list({ sessionID, order: "desc", limit: 50 })
			.catch(() => ({ data: [] }));

		return [...response.data].sort((left, right) => left.time.created - right.time.created);
	}

	/**
	 * The assistant text after a prompt. With `before`, only messages created by
	 * that turn are used; without it, the latest assistant message is returned.
	 */
	private async triggerReply(
		host: HostInterface,
		sessionID: string,
		before?: ReadonlySet<string>,
	): Promise<{ readonly status: "completed" | "running"; readonly text?: string }> {
		const messages = await this.triggerMessages(host, sessionID);
		const latest = messages.at(-1);
		const status =
			latest?.type === "assistant" && latest.time.completed !== undefined
				? "completed"
				: latest?.type === "idle"
					? "completed"
					: "running";
		const fresh = messages.filter(
			(message) =>
				message.type === "assistant" &&
				(before === undefined || !before.has(message.id)) &&
				message.content.some((part) => part.type === "text" && part.text.trim() !== ""),
		);
		const selected = fresh.slice(-1);
		const text = selected
			.flatMap((message) =>
				message.type === "assistant"
					? message.content.flatMap((part) => (part.type === "text" ? [part.text] : []))
					: [],
			)
			.join("\n\n")
			.trim();

		return text ? { status, text } : { status };
	}

	/** Snapshot the speaker as this session's principal. */
	private async freezePrincipal(sessionID: string, channel: string): Promise<void> {
		await this.hub().bindPrincipal(sessionID, channel).catch((error: unknown) => log("server", "could not freeze the principal: " + describeError(error)));
	}

	/** Remove a channel's watch and session when it is detached. */
	async detach(record: Project): Promise<void> {
		const channel = record.channelId;
		const sessionID = record.sessionID ?? this.channelSession.get(channel);

		if (!sessionID) return;
		const host = this.running
			? await this.running.promise
			: await this.ensureHost().catch(() => undefined);

		if (!host) return;

		try {
			const automations = await host.experimental.automation.list({ sessionID });
			const name = automationName(channel);

			for (const automation of automations) {
				if (automation.name !== name) continue;
				await host.experimental.automation.delete({ automationID: automation.id }).catch(() => undefined);
			}
		} catch (error) {
			log("server", "could not remove the channel watch: " + describeError(error));
		}

		await host.sessions.remove({ sessionID }).catch(() => undefined);
		this.channelSession.delete(channel);
		this.sessionChannel.delete(sessionID);
		this.grants.delete(sessionID);
		this.approvals.cancelSession(sessionID);
		this.connections.cancelSession(sessionID);
	}

	/** Point every open session at the server's current model. */
	async refreshModels(): Promise<void> {
		if (!this.running) return;
		const ref = modelRef((await this.deps.settings()).model);

		if (!ref) return;
		const host = await this.running.promise;

		for (const sessionID of this.channelSession.values()) {
			await host.sessions.switchModel({ sessionID, model: ref }).catch(() => undefined);
		}
	}

	/** Compact one conversation's history. */
	async compact(channel: string): Promise<boolean> {
		const host = await this.ensureHost();
		const record = (await this.deps.conversations()).find((entry) => entry.channelId === channel);
		const sessionID = record?.sessionID ?? this.channelSession.get(channel);

		if (!sessionID) return false;
		await host.sessions.compact({ sessionID });

		return true;
	}

	/** Run one OpenCode command in a conversation. */
	async command(channel: string, name: string, text: string): Promise<boolean> {
		const host = await this.ensureHost();
		const record = (await this.deps.conversations()).find((entry) => entry.channelId === channel);
		const sessionID = record?.sessionID ?? this.channelSession.get(channel);

		if (!sessionID) return false;
		await host.sessions.command({ sessionID, name, text });

		return true;
	}

	/** List the commands available in a conversation's project. */
	async commands(channel: string): Promise<CommandSummary[]> {
		const host = await this.ensureHost();
		const listed = await host.command.list({ location: { directory: channelRoot(channel) } });

		return listed.data.map((command) => {
			const entry: CommandSummary = { name: command.name };

			if (command.description) entry.description = command.description;

			return entry;
		});
	}

	/** Stop the run in one channel. */
	async interrupt(channel: string): Promise<boolean> {
		if (!this.running) return false;
		const sessionID = this.channelSession.get(channel);

		if (!sessionID) return false;
		const host = await this.running.promise;

		await host.sessions.interrupt({ sessionID }).catch(() => undefined);

		return true;
	}

	async close(): Promise<void> {
		const running = this.running;

		this.abort?.abort();
		this.abort = undefined;
		this.consuming = undefined;
		this.approvals.close();
		this.connections.close();
		this.running = undefined;
		this.sessionChannel.clear();
		this.channelSession.clear();
		this.busySessions.clear();
		await running?.promise.then((host) => host.close()).catch(() => undefined);
	}
}
