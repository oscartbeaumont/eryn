/**
 * The host side of the plugin sandbox boundary.
 *
 * The isolate may only reach the host through this object: every call names a
 * property path and is checked against the domains a plugin is allowed to use.
 * Arguments and results are copied as JSON, and the two flexible operations a
 * plugin needs — hooking an event and transforming the tool list — are carried
 * out here so the plugin sees the host's live objects without ever holding one.
 */

// Everything crossing the sandbox boundary is unknown until a host method
// parses it, and the bridge is the one place that is allowed to say so.
// oxlint-disable quality/no-unknown-returns

import { RpcTarget } from "cloudflare:workers";
import type { Plugin } from "@opencode/plugin";
import type { Info as ToolInfo, ToolEditor } from "@opencode/plugin/promise/tool";
import type { Schema } from "effect";

import { jsonSafe, syncInto } from "./copy.ts";

/** The domains a plugin context exposes. Everything else is refused. */
const DOMAINS = new Set([
	"session",
	"event",
	"tool",
	"permission",
	"mcp",
	"model",
	"command",
	"agent",
	"skill",
	"storage",
	"generate",
	"experimental",
	"integration",
	"provider",
	"plugin",
]);

/** A function the sandbox sends across RPC. Calling it runs in the isolate. */
type SandboxFunction = (...args: unknown[]) => unknown;

/** One tool as the sandbox serialised it. */
interface SandboxTool {
	readonly name: string;
	readonly description: string;
	readonly input: unknown;
	readonly execute?: SandboxFunction;
	readonly output?: unknown;
	readonly options?: unknown;
	readonly freeform?: unknown;
}

/** The tool-list changes a sandboxed `tool.transform` recorded. */
type ToolOperation =
	| { readonly type: "namespace"; readonly namespace: { readonly name: string; readonly description: string } }
	| { readonly type: "add"; readonly tool: SandboxTool }
	| { readonly type: "update"; readonly id: string; readonly tool: SandboxTool }
	| { readonly type: "remove"; readonly id: string };

/** A registration handed back to the sandbox; its dispose is a callable stub. */
interface Disposable {
	readonly dispose: () => Promise<void>;
}

/** What the host gives a tool call, narrowed to the parts that cross RPC. */
interface ToolCallContext {
	readonly sessionID?: string;
	readonly agent?: string;
	readonly messageID?: string;
	readonly id?: string;
	readonly codemode?: boolean;
	readonly automation?: unknown;
	readonly progress: (update: Schema.JsonObject) => Promise<void>;
}

function isRecord(value: unknown): value is Schema.JsonObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A JSON value with a sandbox function stub wherever one appeared. */
type SandboxValue =
	| SandboxFunction
	| Schema.Json
	| readonly SandboxValue[]
	| { readonly [key: string]: SandboxValue }
	| undefined;

/** Turn a function stub from the sandbox into a local function. */
function localArgument(value: unknown): SandboxValue {
	if (typeof value === "function") {
		const stub = value as SandboxFunction;

		return async (...args: unknown[]) => await stub(...args.map(jsonSafe));
	}

	if (Array.isArray(value)) return (value as unknown[]).map((item) => localArgument(item));
	if (isRecord(value)) {
		const entries = Object.entries(value).map(([key, item]): [string, unknown] => [key, localArgument(item)]);

		return Object.fromEntries(entries) as Record<string, SandboxValue>;
	}

	return value as SandboxValue;
}

function toolInfo(tool: SandboxTool): ToolInfo {
	const execute = tool.execute;
	const info = {
		name: tool.name,
		description: tool.description,
		input: tool.input,
		execute: async (input: unknown, context: ToolCallContext) => {
			if (typeof execute !== "function") throw new Error("This plugin tool cannot run here.");

			const facts = jsonSafe({
				sessionID: context.sessionID,
				agent: context.agent,
				messageID: context.messageID,
				id: context.id,
				codemode: context.codemode,
				automation: context.automation,
			});

			return await execute(input, facts, (update: unknown) =>
				context.progress(update as Schema.JsonObject),
			);
		},
		output: tool.output,
		options: tool.options,
		freeform: tool.freeform,
	};

	// SAFETY: this is the promise SDK's tool info with an execute whose context
	// is narrowed to the JSON-safe members the sandbox can receive.
	// oxlint-disable-next-line quality/no-chained-type-assertions
	return info as unknown as ToolInfo;
}

/** A tool's editable fields, writable while they are being assembled. */
type EditableFields = { -readonly [Key in keyof ToolInfo]?: ToolInfo[Key] };

/** The editable fields of a sandbox tool, without its id. */
function editableFields(tool: SandboxTool): EditableFields {
	const fields: EditableFields = {
		name: tool.name,
		description: tool.description,
		input: tool.input as ToolInfo["input"],
	};

	if (typeof tool.execute === "function") fields.execute = toolInfo(tool).execute;
	if (tool.output !== undefined) fields.output = tool.output as ToolInfo["output"];
	if (tool.options !== undefined) fields.options = tool.options as ToolInfo["options"];
	if (tool.freeform !== undefined) fields.freeform = tool.freeform as ToolInfo["freeform"];

	return fields;
}

function applyToolOperations(editor: ToolEditor, operations: readonly ToolOperation[]): void {
	for (const operation of operations) {
		if (operation.type === "namespace") {
			editor.namespace(operation.namespace);

			continue;
		}

		if (operation.type === "remove") {
			editor.remove(operation.id);

			continue;
		}

		if (operation.type === "add") {
			editor.add(toolInfo(operation.tool));

			continue;
		}

		editor.update(operation.id, (tool) => {
			Object.assign(tool, editableFields(operation.tool));
		});
	}
}

/**
 * The object a plugin sandbox holds. Every public method is an RPC entrypoint;
 * nothing else about the host is reachable from the isolate.
 */
export class HostBridge extends RpcTarget {
	readonly #context: Plugin.Context;

	constructor(context: Plugin.Context) {
		super();
		this.#context = context;
	}

	/** Walk a context path and call it, refusing domains outside the allowlist. */
	async call(path: readonly string[], args: readonly unknown[]): Promise<unknown> {
		const domain = path[0];

		if (domain === undefined || !DOMAINS.has(domain)) {
			throw new Error('Plugins may not use "ctx.' + (domain ?? "") + '".');
		}

		const called = this.#walk(path);
		const owner = path.length === 1 ? this.#context : this.#walk(path.slice(0, -1));

		if (typeof called !== "function") {
			throw new Error('"ctx.' + path.join(".") + '" is not a function.');
		}

		const callable = called as (this: unknown, ...values: unknown[]) => unknown;
		const values = args.map((argument): unknown => localArgument(argument));
		const result = await callable.call(owner, ...values);

		return jsonSafe(result);
	}

	/**
	 * Register a host hook whose event is copied to the sandbox and whose edits
	 * are merged back into the live event, so every other holder sees them.
	 */
	async hook(
		path: readonly string[],
		name: string,
		callback: (event: unknown) => Promise<unknown>,
	): Promise<Disposable> {
		const domain = this.#walk(path);
		const hook = isRecord(domain) ? domain.hook : undefined;

		if (typeof hook !== "function") throw new Error('"ctx.' + path.join(".") + '" has no hooks.');

		const register = hook as (
			hookName: string,
			handler: (event: unknown) => Promise<void>,
		) => Promise<{ readonly dispose: () => Promise<void> }>;
		const registration = await register.call(domain, name, async (event: unknown) => {
			const returned = await callback(jsonSafe(event));

			if (isRecord(returned)) syncInto(event, returned);
		});

		return { dispose: async () => await registration.dispose() };
	}

	/** Replay a sandboxed `tool.transform` against the host's real tool editor. */
	async toolTransform(operations: readonly ToolOperation[]): Promise<Disposable> {
		const registration = await this.#context.tool.transform((editor) => {
			applyToolOperations(editor, operations);
		});

		return { dispose: async () => await registration.dispose() };
	}

	/** The value at a context path. */
	#walk(path: readonly string[]): unknown {
		let value: unknown = this.#context;

		for (const key of path) {
			if (typeof value !== "object" || value === null) {
				throw new Error('"ctx.' + path.join(".") + '" does not exist.');
			}

			value = (value as Schema.JsonObject)[key];
		}

		return value;
	}
}
