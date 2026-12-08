/**
 * The agent tools for a person's own computers.
 *
 * A machine is a laptop or workstation running OpenCode with the Eryn machine
 * plugin. The agent can list them, run a prompt on one, call any method on its
 * plugin API, and check or cancel the jobs it queued. Everything goes through
 * the person's Machines object, which owns delivery and the offline queue, so
 * the same tools work whether the machine is connected right now or not.
 *
 * Access is the speaker's own: the conversation must be linked to an Eryn
 * account, and that account must have allowed this server to use its machines.
 */

import { Plugin } from "@opencode/plugin";
import type { Schema } from "effect";

import type { ApiInput, JobOp, RunInput } from "../../../packages/opencode-eryn/src/protocol.ts";
import type { Mutable } from "../../mutable.ts";
import { declaredInput, objectSchema, toolExecute } from "../tool.ts";
import type { ToolSpec } from "../tool.ts";
import { fileStore } from "../workspace/store.ts";
import { machinesClient } from "./client.ts";
import type { JobOrigin, JobView, MachineView, MachinesApi } from "./client.ts";
import { resolveFiles } from "./files.ts";
import type { FileRequest } from "./files.ts";
import { formatJob, formatMachineList, isFinished } from "./format.ts";
import { matchMachine } from "./match.ts";

const DEFAULT_TIMEOUT_SECONDS = 60;

const MAX_TIMEOUT_SECONDS = 600;

const DESCRIBE_TIMEOUT_MS = 20_000;

/** Who is speaking in a session, as the plugin needs to know it. */
export interface MachinePrincipal {
	readonly userId?: string;
	readonly name: string;
	readonly channel: string;
}

export interface MachinesPluginOptions {
	readonly env: Env;
	readonly serverId: string;
	readonly origin: string;
	readonly storage: DurableObjectStorage;
	/** The conversation's current speaker, or `undefined` before one is frozen. */
	readonly principalFor: (sessionID: string) => Promise<MachinePrincipal | undefined>;
	/** The conversation root that workspace file paths resolve from. */
	readonly rootForSession: (sessionID: string) => string;
}

interface RunToolInput {
	readonly machine: string;
	readonly text: string;
	readonly sessionID?: string;
	readonly directory?: string;
	readonly title?: string;
	readonly agent?: string;
	readonly model?: string;
	readonly files?: readonly FileRequest[];
	readonly wait?: boolean;
	readonly timeoutSeconds?: number;
}

interface ApiToolInput {
	readonly machine: string;
	readonly method: string;
	readonly input?: Schema.Json;
	readonly wait?: boolean;
	readonly timeoutSeconds?: number;
}

interface DescribeToolInput {
	readonly machine: string;
}

interface JobToolInput {
	readonly jobId: string;
	readonly cancel?: boolean;
}

/**
 * The account's client, after checking the speaker may use machines at all.
 *
 * Both failures are instructions rather than bugs: a person who has not linked
 * their chat identity, or who has not allowed this server, can fix it in the
 * console, so the model is told where.
 */
async function reach(
	options: MachinesPluginOptions,
	sessionID: string,
): Promise<{ readonly client: MachinesApi; readonly principal: MachinePrincipal }> {
	const principal = await options.principalFor(sessionID);

	if (!principal?.userId) {
		throw new Error(
			"This conversation is not linked to an Eryn account. Link your Discord or iMessage identity at " +
				options.origin +
				"/console/account to use your own machines.",
		);
	}

	const client = machinesClient(options.env, principal.userId);
	const settings = await client.settings();

	if (!settings.allowedServers.includes(options.serverId)) {
		throw new Error(
			"This server is not allowed to use your machines. Allow it at " +
				options.origin +
				"/console/account/machines.",
		);
	}

	return { client, principal };
}

function jobOrigin(options: MachinesPluginOptions, principal: MachinePrincipal, sessionID: string): JobOrigin {
	return { serverId: options.serverId, channel: principal.channel, sessionID };
}

async function machineFor(client: MachinesApi, query: string): Promise<MachineView> {
	const match = matchMachine(await client.machines(), query);

	if (!match.ok) throw new Error(match.error);

	return match.machine;
}

function timeoutSeconds(value: number | undefined): number {
	if (value === undefined || !Number.isFinite(value) || value <= 0) return DEFAULT_TIMEOUT_SECONDS;

	return Math.min(Math.floor(value), MAX_TIMEOUT_SECONDS);
}

/**
 * Wait for a job and render it, or explain that it is still going.
 *
 * An offline machine has no socket to deliver to, so waiting would only burn
 * the turn's timeout; the job is left in the queue and the object reports the
 * result to the conversation later.
 */
async function settle(
	client: MachinesApi,
	target: MachineView,
	job: JobView,
	wait: boolean,
	timeoutMs: number,
): Promise<string> {
	if (!target.online) {
		return (
			"Queued job " +
			job.id +
			" for " +
			target.name +
			". The machine is offline, so it will start when it reconnects; this conversation will be told when it finishes."
		);
	}

	if (!wait) {
		return (
			"Started job " +
			job.id +
			" on " +
			target.name +
			". This conversation will be told when it finishes."
		);
	}

	const settled = await client.waitForJob(job.id, timeoutMs);

	if (!isFinished(settled.status)) {
		return (
			"Job " +
			settled.id +
			" is still " +
			settled.status +
			". Wait or check it again with machine_job."
		);
	}

	return formatJob(settled);
}

export function machinesPlugin(options: MachinesPluginOptions) {
	const store = fileStore(options.storage);

	const tools: ToolSpec[] = [
		{
			name: "machine_list",
			description:
				"List the computers paired with your Eryn account, whether each is online, and any queued jobs.",
			input: objectSchema({}),
			async run(_rawInput, call) {
				const { client } = await reach(options, call.sessionID);
				const machines = await client.machines();

				return formatMachineList(machines, Date.now());
			},
		},
		{
			name: "machine_run",
			description:
				"Run a prompt on one of your own computers through its OpenCode machine plugin, optionally with " +
				"workspace files or image URLs. Waits for the assistant's reply by default.",
			input: objectSchema(
				{
					machine: {
						type: "string",
						description: "Machine name or id. Use machine_list to find one.",
					},
					text: { type: "string", description: "The prompt to run" },
					sessionID: {
						type: "string",
						description: "Continue this session on the machine instead of creating one",
					},
					directory: {
						type: "string",
						description: "Directory on the machine to create the session in",
					},
					title: { type: "string", description: "Title for a new session" },
					agent: { type: "string", description: "Agent to run" },
					model: { type: "string", description: "Model to run, as provider/model" },
					files: {
						type: "array",
						description: "Files to include in the prompt",
						items: {
							type: "object",
							properties: {
								path: {
									type: "string",
									description: "A workspace path, relative to the channel or absolute",
								},
								url: { type: "string", description: "An HTTPS URL to fetch, such as a chat attachment" },
								name: { type: "string", description: "A filename to show the machine" },
							},
							additionalProperties: false,
						},
					},
					wait: {
						type: "boolean",
						description: "Wait for the turn to finish and return its reply (default true)",
					},
					timeoutSeconds: {
						type: "number",
						description: "How long to wait when wait is true (default 60, max 600)",
					},
				},
				["machine", "text"],
			),
			async run(rawInput, call) {
				const input = declaredInput<RunToolInput>(rawInput);

				if (!input.text?.trim()) throw new Error("Give the machine a prompt to run.");

				const { client, principal } = await reach(options, call.sessionID);
				const target = await machineFor(client, input.machine);
				const run: Mutable<RunInput> = { text: input.text };

				if (input.sessionID) run.sessionID = input.sessionID;
				if (input.directory) run.directory = input.directory;
				if (input.title) run.title = input.title;
				if (input.agent) run.agent = input.agent;
				if (input.model) run.model = input.model;

				if (input.files && input.files.length > 0) {
					run.files = await resolveFiles(input.files, {
						store,
						root: options.rootForSession(call.sessionID),
					});
				}

				const job = await client.enqueue(
					target.id,
					{ op: "run", input: run },
					jobOrigin(options, principal, call.sessionID),
				);

				return await settle(
					client,
					target,
					job,
					input.wait !== false,
					timeoutSeconds(input.timeoutSeconds) * 1000,
				);
			},
		},
		{
			name: "machine_api",
			description:
				"Call any method on a paired machine's OpenCode plugin API, for example session.create or " +
				"session.messages. Call machine_describe first to discover the methods it offers.",
			input: objectSchema(
				{
					machine: {
						type: "string",
						description: "Machine name or id. Use machine_list to find one.",
					},
					method: { type: "string", description: "Dotted method path, e.g. session.create" },
					input: { description: "The argument to pass to the method, as JSON" },
					wait: {
						type: "boolean",
						description: "Wait for the method to return (default true)",
					},
					timeoutSeconds: {
						type: "number",
						description: "How long to wait when wait is true (default 60, max 600)",
					},
				},
				["machine", "method"],
			),
			async run(rawInput, call) {
				const input = declaredInput<ApiToolInput>(rawInput);
				const method = input.method?.trim();

				if (!method) throw new Error("Name a method to call.");

				const { client, principal } = await reach(options, call.sessionID);
				const target = await machineFor(client, input.machine);
				const request: Mutable<ApiInput> = { method };

				if (input.input !== undefined) request.input = input.input;

				const job = await client.enqueue(
					target.id,
					{ op: "api", input: request },
					jobOrigin(options, principal, call.sessionID),
				);

				return await settle(
					client,
					target,
					job,
					input.wait !== false,
					timeoutSeconds(input.timeoutSeconds) * 1000,
				);
			},
		},
		{
			name: "machine_describe",
			description:
				"Ask a paired machine what methods its OpenCode plugin API offers, plus its directory and recent sessions.",
			input: objectSchema(
				{
					machine: {
						type: "string",
						description: "Machine name or id. Use machine_list to find one.",
					},
				},
				["machine"],
			),
			async run(rawInput, call) {
				const input = declaredInput<DescribeToolInput>(rawInput);
				const { client, principal } = await reach(options, call.sessionID);
				const target = await machineFor(client, input.machine);
				const op: JobOp = { op: "describe" };
				const job = await client.enqueue(target.id, op, jobOrigin(options, principal, call.sessionID));

				return await settle(client, target, job, true, DESCRIBE_TIMEOUT_MS);
			},
		},
		{
			name: "machine_job",
			description: "Check a machine job's status or result, or cancel it.",
			input: objectSchema(
				{
					jobId: { type: "string", description: "The job id machine_run or machine_api returned" },
					cancel: { type: "boolean", description: "Cancel the job instead of reading it" },
				},
				["jobId"],
			),
			async run(rawInput, call) {
				const input = declaredInput<JobToolInput>(rawInput);
				const jobId = input.jobId?.trim();

				if (!jobId) throw new Error("Name the job to check.");

				const { client } = await reach(options, call.sessionID);

				if (input.cancel === true) await client.cancel(jobId);

				const job = await client.job(jobId);

				if (!job) {
					if (input.cancel === true) return "Cancelled job " + jobId + ".";

					throw new Error("No job " + jobId + " was found.");
				}

				return formatJob(job);
			},
		},
	];

	return Plugin.define({
		id: "eryn.machines",
		async setup(ctx) {
			await ctx.tool.transform((editor) => {
				tools.forEach((spec) => {
					editor.add({
						name: spec.name,
						description: spec.description,
						input: spec.input,
						execute: (input, context) => toolExecute(spec, ctx)(input as Schema.JsonObject, context),
					});
				});
			});
		},
	});
}
