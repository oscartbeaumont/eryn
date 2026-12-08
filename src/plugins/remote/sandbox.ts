/**
 * The JavaScript that runs inside the plugin isolate.
 *
 * A plugin is loaded by the Worker Loader as a tiny entrypoint module of its
 * own. It has no import of Eryn and no access to the host's objects: the only
 * way out is the bridge it is handed. These sources are plain ES2022 strings
 * because they are never compiled with the rest of the Worker; keeping them
 * here, next to the installer that names them, makes the module layout obvious.
 */

/** The stand-in for `@opencode/plugin`, which lives in the host, not the isolate. */
export const SHIM_SOURCE = [
	"// The plugin SDK only supplies `define` plus data namespaces the plugin may",
	"// import for types. The sandbox has no host to load the real package from.",
	"export const Plugin = { define: (plugin) => plugin };",
	"export const Agent = {};",
	"export const Artifact = {};",
	"export const Command = {};",
	"export const Connection = {};",
	"export const Credential = {};",
	"export const Integration = {};",
	"export const Location = {};",
	"export const Mcp = {};",
	"export const Model = {};",
	"export const PersistentPty = {};",
	"export const Provider = {};",
	"export const Reference = {};",
	"export const Rpc = {};",
	"export const Skill = {};",
	"export const Vcs = {};",
	"export const WebSearch = {};",
	"export const Worktree = {};",
	"export default { Plugin };",
	"",
].join("\n");

/**
 * The isolate's main module: collect the plugin objects the entry exports and
 * run each setup against a context whose calls go through the bridge.
 *
 * The context is a proxy. Its plain members are `options` and `location`;
 * every other property path is a potential host call, and a hook or a tool
 * transform gets the extra handling the host side expects.
 */
export function entrySource(entry: string): string {
	const specifier = entry.startsWith("m/") ? "./" + entry.slice("m/".length) : "./" + entry;

	return `import { WorkerEntrypoint } from "cloudflare:workers";
import * as pluginModule from ${JSON.stringify(specifier)};

// The domains a plugin may reach. The host checks this again.
const DOMAINS = new Set(["session", "event", "tool", "permission", "mcp", "model", "command", "agent", "skill", "storage", "generate", "experimental", "integration", "provider", "plugin"]);

function pluginsOf(module) {
	const values = [module.default, ...Object.values(module)];
	const found = [];

	for (const value of values) {
		const candidates = Array.isArray(value) ? value : [value];

		for (const candidate of candidates) {
			if (!candidate || typeof candidate !== "object") continue;
			if (typeof candidate.id !== "string" || typeof candidate.setup !== "function") continue;
			if (!found.includes(candidate)) found.push(candidate);
		}
	}

	return found;
}

function isPlainObject(value) {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const prototype = Object.getPrototypeOf(value);

	return prototype === Object.prototype || prototype === null;
}

// A plugin tool's input is declared as a Standard Schema, a plain JSON Schema,
// or something Effect can expose as JSON. Anything else is an empty object.
function inputSchema(schema) {
	if (schema && typeof schema === "object") {
		const standard = schema["~standard"];
		const json = standard && standard.jsonSchema;

		if (json && typeof json.input === "function") return json.input();
		if (isPlainObject(schema)) return schema;
	}

	return { type: "object" };
}

async function validate(schema, input) {
	const standard = schema && typeof schema === "object" ? schema["~standard"] : undefined;

	if (!standard || typeof standard.validate !== "function") return input;
	const result = await standard.validate(input);

	if (result && Array.isArray(result.issues) && result.issues.length > 0) {
		throw new Error(result.issues.map((issue) => issue.message).join("; "));
	}

	return result && "value" in result ? result.value : input;
}

// The host calls this stub to run the plugin's tool. It validates, gives the
// plugin a fresh abort signal, and passes progress straight to the host.
function makeExecute(tool) {
	return async (input, facts, progress) => {
		const value = await validate(tool.input, input);
		const context = Object.assign({}, facts, {
			signal: new AbortController().signal,
			progress: typeof progress === "function" ? progress : async () => {},
		});

		return await tool.execute(value, context);
	};
}

function serializeTool(tool) {
	const info = {
		name: tool.name,
		description: tool.description,
		input: inputSchema(tool.input),
	};

	if (typeof tool.execute === "function") info.execute = makeExecute(tool);
	if (tool.output !== undefined) info.output = tool.output;
	if (tool.options !== undefined) info.options = tool.options;
	if (tool.freeform !== undefined) info.freeform = tool.freeform;

	return info;
}

// The recording editor a \`tool.transform\` callback sees: it lists the host's
// current tools and records what the callback changes so the host can replay
// the same operations against its real editor.
async function transformTools(bridge, callback) {
	const listed = await bridge.call(["tool", "list"], []);
	const tools = Array.isArray(listed) ? listed : [];
	const operations = [];
	const editor = {
		list: () => tools,
		get: (id) => tools.find((tool) => tool.id === id),
		namespace: (namespace) => operations.push({ type: "namespace", namespace }),
		add: (tool) => {
			tools.push(Object.assign({}, tool, { id: tool.name }));
			operations.push({ type: "add", tool: serializeTool(tool) });
		},
		update: (id, update) => {
			const tool = tools.find((entry) => entry.id === id);

			if (!tool) return;
			update(tool);
			operations.push({ type: "update", id, tool: serializeTool(tool) });
		},
		remove: (id) => operations.push({ type: "remove", id }),
	};

	await callback(editor);

	return await bridge.toolTransform(operations);
}

async function invoke(bridge, path, args) {
	const name = path[path.length - 1];

	if (name === "hook" && path.length > 1) {
		const [hookName, callback] = args;

		return await bridge.hook(path.slice(0, -1), hookName, async (event) => {
			await callback(event);

			return event;
		});
	}

	if (path.length === 2 && path[0] === "tool" && name === "transform") {
		return await transformTools(bridge, args[0]);
	}

	return await bridge.call(path, args);
}

function domain(bridge, path) {
	const target = function () {};

	return new Proxy(target, {
		get(_target, property) {
			if (property === "then" || typeof property !== "string") return undefined;

			return domain(bridge, path.concat(property));
		},
		apply(_target, _this, args) {
			return invoke(bridge, path, args);
		},
	});
}

function createContext(bridge, options, location) {
	const plain = { options, location };

	return new Proxy(plain, {
		get(target, property) {
			if (property in target) return target[property];
			if (typeof property !== "string" || !DOMAINS.has(property)) return undefined;

			return domain(bridge, [property]);
		},
	});
}

export default class PluginSandbox extends WorkerEntrypoint {
	async setup(bridge, input) {
		const cleanups = [];
		const options = (input && input.options) || {};
		const location = input ? input.location : undefined;

		for (const plugin of pluginsOf(pluginModule)) {
			const cleanup = await plugin.setup(createContext(bridge, options, location));

			if (typeof cleanup === "function") cleanups.push(cleanup);
		}

		return async () => {
			for (const cleanup of cleanups.reverse()) {
				try {
					await cleanup();
				} catch {
					// One failing cleanup must not stop the others.
				}
			}
		};
	}
}
`;
}
