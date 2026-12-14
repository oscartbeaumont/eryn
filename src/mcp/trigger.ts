/**
 * The external prompt-trigger MCP server.
 *
 * One URL targets one conversation. Another agent can call `prompt` to run a
 * turn in that conversation and read Eryn's reply, or `read_reply` if the turn
 * outlived the MCP call. The protocol transport is the same small Streamable
 * HTTP surface as Eryn's embedded MCP server; the tool schemas and result
 * shapes come from Effect AI.
 */

import { Schema } from "effect";
import { McpProtocol, McpSchema, Tool } from "effect/ai";

import { capture } from "../analytics.ts";
import { describeError } from "../errors.ts";
import { fromWorker } from "../platform/clients.ts";

const HEADERS = {
	"cache-control": "no-store",
	"x-content-type-options": "nosniff",
} as const;

const PromptParameters = Schema.Struct({
	text: Schema.String.annotate({ description: "The prompt to send to the agent." }),
	wait: Schema.optionalKey(
		Schema.Boolean.annotate({
			description:
				"Wait for the turn and return its reply. Defaults to true; false returns immediately.",
		}),
	),
});

const PromptSuccess = Schema.Struct({
	status: Schema.Literals(["completed", "running"]),
	conversation: Schema.String,
	sessionID: Schema.String,
	text: Schema.optionalKey(Schema.String),
});

const ReadSuccess = Schema.Struct({
	status: Schema.Literals(["completed", "running"]),
	conversation: Schema.String,
	text: Schema.optionalKey(Schema.String),
});

const PromptTool = Tool.make("prompt", {
	description:
		"Prompt the Eryn agent in the conversation this trigger belongs to. Waits briefly for the turn and returns its final reply. If it returns running, call read_reply later.",
	parameters: PromptParameters,
	success: PromptSuccess,
});

const ReadTool = Tool.make("read_reply", {
	description:
		"Read the latest assistant reply for the conversation this trigger belongs to, without sending another prompt.",
	success: ReadSuccess,
});

const TOOLS = [PromptTool, ReadTool] as const;

const SUPPORTED_PROTOCOLS = new Set<string>([
	McpProtocol.v2024_11_05.protocolVersion,
	McpProtocol.v2025_03_26.protocolVersion,
	McpProtocol.v2025_06_18.protocolVersion,
	McpProtocol.v2025_11_25.protocolVersion,
	McpProtocol.v2026_07_28.protocolVersion,
]);

const MCP_TOOLS: ReadonlyArray<McpSchema.Tool> = TOOLS.map((tool) => {
	// SAFETY: Tool.getJsonSchema always produces a JSON Schema object for the
	// tool's parameters, which is exactly what MCP's inputSchema carries.
	const schema = Tool.getJsonSchema(tool) as McpSchema.ToolJson;
	const inputSchema = { ...schema, properties: schema.properties ?? {}, additionalProperties: false };

	return {
		name: tool.name,
		description: tool.description,
		inputSchema,
	};
});

export interface TriggerMcpOptions {
	readonly env: Env;
	readonly origin: string;
	readonly serverId: string;
	readonly triggerId: string;
	readonly triggerName?: string;
	readonly ctx: ExecutionContext;
}

function accepted(): Response {
	return new Response(null, { status: 202, headers: HEADERS });
}

function jsonRpcResult(id: string | number, value: unknown): Response {
	const body: McpSchema.JsonRpcResponse = { jsonrpc: "2.0", id, result: value };

	return Response.json(body, { headers: HEADERS });
}

function jsonRpcError(id: string | number | null, code: number, message: string): Response {
	const body: McpSchema.JsonRpcResponse = {
		jsonrpc: "2.0",
		id: id ?? null,
		error: { code, message },
	};

	return Response.json(body, { headers: HEADERS });
}

interface ToolStructuredContent {
	status?: "completed" | "running" | "error";
	conversation?: string;
	sessionID?: string;
	text?: string;
}

function toolResult(
	text: string,
	structuredContent?: ToolStructuredContent,
	isError = false,
): McpSchema.CallToolResult {
	// SAFETY: the MCP content block union accepts this encoded text block.
	const content = [{ type: "text", text }] as ReadonlyArray<McpSchema.ContentBlock>;

	if (structuredContent === undefined) {
		return isError ? { content, isError: true } : { content };
	}

	return isError ? { content, structuredContent, isError: true } : { content, structuredContent };
}

function initialize(protocolVersion: string, triggerName: string | undefined): McpSchema.InitializeResult {
	return {
		protocolVersion,
		capabilities: { tools: {} },
		serverInfo: {
			name: "eryn-trigger",
			title: triggerName ? "Eryn trigger: " + triggerName : "Eryn prompt trigger",
			version: "2.0.0",
		},
		instructions:
			"Use prompt to send text to the Eryn agent in this trigger's conversation. It waits briefly for the turn; if it returns running, call read_reply to fetch the answer.",
	};
}

async function callTool(
	options: TriggerMcpOptions,
	name: string,
	args: unknown,
): Promise<McpSchema.CallToolResult> {
	try {
		if (name === PromptTool.name) {
			const params = Schema.decodeUnknownOption(PromptTool.parametersSchema)(args);

			if (params._tag !== "Some") return toolResult("The prompt arguments were not valid.", undefined, true);
			const result = await fromWorker(options.env, options.origin)
				.server(options.serverId)
				.triggerPrompt(options.triggerId, params.value.text, params.value.wait ?? true);
			const text =
				result.status === "completed"
					? result.text ?? "The agent finished without a text reply."
					: "The prompt was accepted. The agent is still working; call read_reply to fetch the answer.";

			options.ctx.waitUntil(
				capture(options.env, "eryn_mcp_trigger_called", { tool: name, success: true }, { serverId: options.serverId }),
			);
			const structured: ToolStructuredContent = {
				status: result.status,
				conversation: result.channelId,
				sessionID: result.sessionID,
			};

			if (result.text !== undefined) structured.text = result.text;

			return toolResult(text, structured);
		}

		if (name === ReadTool.name) {
			const result = await fromWorker(options.env, options.origin)
				.server(options.serverId)
				.triggerRead(options.triggerId);

			options.ctx.waitUntil(
				capture(options.env, "eryn_mcp_trigger_called", { tool: name, success: true }, { serverId: options.serverId }),
			);
			const structured: ToolStructuredContent = {
				status: result.status,
				conversation: result.channelId,
			};

			if (result.text !== undefined) structured.text = result.text;

			return toolResult(result.text ?? "No assistant reply yet.", structured);
		}

		throw new Error("Unknown tool: " + name);
	} catch (error) {
		options.ctx.waitUntil(
			capture(options.env, "eryn_mcp_trigger_called", { tool: name, success: false }, { serverId: options.serverId }),
		);

		return toolResult(describeError(error), undefined, true);
	}
}

/** Serve one Streamable HTTP exchange for a prompt trigger. */
export async function handleTriggerMcp(
	options: TriggerMcpOptions,
	request: Request,
): Promise<Response> {
	if (request.method !== "POST") {
		return new Response(null, { status: 405, headers: { ...HEADERS, allow: "POST" } });
	}

	const parsed: unknown = await request.json().catch(() => undefined);

	if (Array.isArray(parsed)) {
		return jsonRpcError(null, McpSchema.INVALID_REQUEST_ERROR_CODE, "Batched requests are not supported.");
	}

	const decoded = Schema.decodeUnknownOption(McpSchema.JsonRpcMessage)(parsed);

	if (decoded._tag !== "Some") {
		return jsonRpcError(null, McpSchema.INVALID_REQUEST_ERROR_CODE, "Invalid JSON-RPC request.");
	}

	const message = decoded.value;

	if (!("method" in message)) {
		return jsonRpcError(null, McpSchema.INVALID_REQUEST_ERROR_CODE, "Expected a JSON-RPC request.");
	}

	const id = "id" in message ? message.id : undefined;

	if (id === undefined) return accepted();

	switch (message.method) {
		case "initialize": {
			const requested = message.params?.protocolVersion;
			const version =
				typeof requested === "string" && SUPPORTED_PROTOCOLS.has(requested)
					? requested
					: McpProtocol.v2025_06_18.protocolVersion;

			return jsonRpcResult(id, initialize(version, options.triggerName));
		}
		case "ping":
			return jsonRpcResult(id, {});
		case "tools/list": {
			const list: McpSchema.ListToolsResult = { tools: MCP_TOOLS };

			return jsonRpcResult(id, list);
		}
		case "tools/call": {
			const params = Schema.decodeUnknownOption(McpSchema.CallTool.payloadSchema)(message.params);

			if (params._tag !== "Some") {
				return jsonRpcError(id, McpSchema.INVALID_PARAMS_ERROR_CODE, "Invalid tool call parameters.");
			}

			if (!TOOLS.some((tool) => tool.name === params.value.name)) {
				return jsonRpcError(
					id,
					McpSchema.INVALID_PARAMS_ERROR_CODE,
					"Unknown tool: " + params.value.name,
				);
			}

			return jsonRpcResult(id, await callTool(options, params.value.name, params.value.arguments));
		}
		default:
			return jsonRpcError(id, McpSchema.METHOD_NOT_FOUND_ERROR_CODE, "Method not found: " + message.method);
	}
}
