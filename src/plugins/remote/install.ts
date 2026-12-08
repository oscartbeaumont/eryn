/**
 * Install a plugin from npm or an HTTPS URL into a self-contained bundle.
 *
 * The workerd host cannot run a package manager, so Eryn resolves the package
 * through esm.sh and copies its module graph into R2 itself. Every fetched
 * module is flattened to `m/<hash>.js`, each import is rewritten to its flat
 * sibling, and `@opencode/plugin` is replaced with a shim the sandbox loads.
 * The bundle is content-addressed: the integrity is the hash of the sorted
 * modules, which is both the R2 key and the Worker Loader isolate id.
 *
 * Install failures are recorded in the lock rather than thrown, because one
 * broken plugin must not stop a server's host from building.
 */

import { Option, Schema } from "effect";

import { KEYS } from "../../config.ts";
import { PluginLockSchema } from "../../core/schema.ts";
import type { PluginLock } from "../../core/schema.ts";
import { botError, describeError } from "../../errors.ts";

/** One plugin as the OpenCode config lists it. */
export interface PluginEntry {
	/** A package name, `name@range`, or an https:// URL. */
	readonly spec: string;
	/** The options object an object-form entry carried. */
	// oxlint-disable-next-line quality/no-unsafe-dictionary-type -- Plugin options are arbitrary JSON the package defines.
	readonly options?: Readonly<Record<string, unknown>>;
}

/** A parsed plugin source. */
export type PluginSpec =
	| { readonly kind: "npm"; readonly name: string; readonly range?: string }
	| { readonly kind: "https"; readonly url: string };

/** One crawled module graph. */
export interface ModuleGraph {
	/** The flat module the sandbox entry imports first. */
	readonly entry: string;
	/** Flat module sources keyed `m/<hash>.js`. */
	readonly modules: Record<string, string>;
	/** The root's final URL, after redirects. */
	readonly root: string;
	/** Every URL fetched, in crawl order. */
	readonly urls: readonly string[];
}

const FETCH_TIMEOUT = 20_000;

const MAX_MODULES = 300;

const MAX_BYTES = 15 * 1024 * 1024;

/** The flat sibling standing in for the real plugin SDK. */
const SHIM_SPECIFIER = "./__opencode_plugin.js";

const NPM_NAME = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i;

const NPM_RANGE = /^[A-Za-z0-9^~<>=*|.+-]+$/;

/**
 * Static and dynamic import specifiers in minified ESM: `from "…"`,
 * `import "…"`, and `import("…")`, with optional spaces and either quote.
 */
const IMPORT_PATTERN = /(\bfrom\s*|\bimport\s*\(?\s*)(["'])([^"'\n\\]+)\2/g;

const VERSIONED_PATH = /^\/((?:@[^/]+\/)?[^/@]+)@([^/]+?)(?:\/|$)/;

const VERSION = /^\d+\.\d+\.\d+/;

const encoder = new TextEncoder();

async function sha256(value: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));

	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Parse an entry into an npm package or an HTTPS URL, refusing anything the
 * installer cannot fetch. The config editor and the console share this rule.
 */
export function parsePluginSpec(raw: string): PluginSpec {
	const spec = raw.trim();

	if (spec.startsWith("https://")) {
		try {
			new URL(spec);
		} catch {
			throw botError('"' + spec + '" is not a valid https:// URL.');
		}

		return { kind: "https", url: spec };
	}

	const at = spec.lastIndexOf("@");
	const name = at > 0 ? spec.slice(0, at) : spec;
	const range = at > 0 ? spec.slice(at + 1) : undefined;

	if (!NPM_NAME.test(name) || (range !== undefined && !NPM_RANGE.test(range))) {
		throw botError('"' + spec + '" is not an npm package name or an https:// URL.');
	}

	return range === undefined ? { kind: "npm", name } : { kind: "npm", name, range };
}

/** The URL esm.sh serves a bundled, ES2022, plugin-SDK-external copy from. */
export function pluginUrl(spec: PluginSpec): string {
	if (spec.kind === "https") return spec.url;
	const version = spec.range === undefined ? "" : "@" + encodeURIComponent(spec.range);

	return "https://esm.sh/" + spec.name + version + "?bundle&target=es2022&external=@opencode/plugin";
}

/**
 * The URL to fetch for an import, or why it stays as written. Only the plugin
 * SDK, Node built-ins, and HTTPS modules are understood: anything bare is an
 * install error, because the isolate has no resolver to ask.
 */
function importTarget(
	specifier: string,
	base: string,
): { readonly kind: "keep" } | { readonly kind: "shim" } | { readonly kind: "module"; readonly url: string } {
	if (specifier.startsWith("node:")) return { kind: "keep" };
	if (specifier === "@opencode/plugin") return { kind: "shim" };

	const relative =
		specifier.startsWith("./") || specifier.startsWith("../") || specifier.startsWith("/");
	const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(specifier);

	if (!relative && !absolute) {
		throw botError('The plugin imports "' + specifier + '", which cannot be installed.');
	}

	let url: URL;
	try {
		url = new URL(specifier, base);
	} catch {
		throw botError('The plugin imports "' + specifier + '", which is not a valid URL.');
	}

	if (url.protocol !== "https:") {
		throw botError('The plugin imports "' + specifier + '", which is not an https:// URL.');
	}

	return { kind: "module", url: url.toString() };
}

/** Every import specifier in a module, in source order. */
function scanImports(source: string): string[] {
	const found = new Set<string>();

	for (const match of source.matchAll(IMPORT_PATTERN)) {
		const specifier = match[3];

		if (specifier !== undefined) found.add(specifier);
	}

	return [...found];
}

/**
 * Fetch a module and every module it imports, then rewrite each specifier to
 * the flat module that holds it. The crawl is breadth-first so a module can
 * import one that imports it back without either hash being unknown.
 */
export async function crawlModules(rootUrl: string, fetchImpl: typeof fetch = fetch): Promise<ModuleGraph> {
	const sources = new Map<string, string>();
	const bases = new Map<string, string>();
	const pending = [rootUrl];
	let bytes = 0;

	while (pending.length > 0) {
		const url = pending.shift();

		if (url === undefined || sources.has(url)) continue;
		if (sources.size >= MAX_MODULES) {
			throw botError("The plugin has more than " + MAX_MODULES + " modules.");
		}

		const response = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT) });

		if (!response.ok) {
			throw botError("Could not fetch " + url + " (" + response.status + ").");
		}

		const source = await response.text();
		bytes += encoder.encode(source).length;

		if (bytes > MAX_BYTES) throw botError("The plugin is larger than 15 MB.");
		const base = response.url || url;

		sources.set(url, source);
		bases.set(url, base);

		for (const specifier of scanImports(source)) {
			const target = importTarget(specifier, base);

			if (target.kind === "module" && !sources.has(target.url)) pending.push(target.url);
		}
	}

	const keys = new Map<string, string>();

	for (const [url, source] of sources) {
		keys.set(url, "m/" + (await sha256(source)).slice(0, 8) + ".js");
	}

	const modules: Record<string, string> = {};

	for (const [url, source] of sources) {
		const base = bases.get(url) ?? url;
		const rewritten = source.replaceAll(
			IMPORT_PATTERN,
			(full: string, prefix: string, quote: string, specifier: string) => {
				const target = importTarget(specifier, base);

				if (target.kind === "keep") return full;
				if (target.kind === "shim") return prefix + quote + SHIM_SPECIFIER + quote;
				const key = keys.get(target.url);

				if (key === undefined) {
					throw botError('The plugin imports "' + specifier + '", which was not fetched.');
				}

				return prefix + quote + "./" + key.slice("m/".length) + quote;
			},
		);

		modules[keys.get(url) ?? ""] = rewritten;
	}

	return {
		entry: keys.get(rootUrl) ?? "",
		modules: Object.fromEntries(Object.entries(modules).sort(([left], [right]) => left.localeCompare(right))),
		root: bases.get(rootUrl) ?? rootUrl,
		urls: [...sources.keys()],
	};
}

/** SHA-256 over the sorted modules: the bundle's identity and R2 key. */
export async function integrityOf(modules: Record<string, string>): Promise<string> {
	let material = "";

	for (const name of Object.keys(modules).sort()) {
		material += name + "\n" + modules[name] + "\n";
	}

	return await sha256(material);
}

/**
 * The version an npm entry actually resolved to, read from the esm.sh module
 * paths ("name@1.2.3"), or the final URL for an HTTPS entry.
 */
export function resolvedVersion(spec: PluginSpec, graph: ModuleGraph): string {
	if (spec.kind === "https") return graph.root;

	for (const url of [graph.root, ...graph.urls]) {
		let path: string;

		try {
			path = new URL(url).pathname;
		} catch {
			continue;
		}

		const match = VERSIONED_PATH.exec(path);

		if (match?.[1] === spec.name && match[2] !== undefined && VERSION.test(match[2])) {
			return spec.name + "@" + decodeURIComponent(match[2]);
		}
	}

	return graph.root;
}

/** Read a lock, ignoring anything an older shape left behind. */
export async function readPluginLock(
	storage: DurableObjectStorage,
	spec: string,
): Promise<PluginLock | undefined> {
	const value = await storage.get(KEYS.pluginLock + spec);

	return Option.getOrUndefined(Schema.decodeUnknownOption(PluginLockSchema)(value));
}

/** Resolve, fetch, and store one entry. A failure is recorded, never thrown. */
async function installPlugin(
	env: Env,
	storage: DurableObjectStorage,
	entry: PluginEntry,
): Promise<PluginLock> {
	const key = KEYS.pluginLock + entry.spec;

	try {
		const spec = parsePluginSpec(entry.spec);
		const graph = await crawlModules(pluginUrl(spec));
		const integrity = await integrityOf(graph.modules);
		const lock: PluginLock = {
			spec: entry.spec,
			resolved: resolvedVersion(spec, graph),
			integrity,
			entry: graph.entry,
			fetchedAt: Date.now(),
		};

		await env.ARTIFACTS.put(
			"plugins/" + integrity + ".json",
			JSON.stringify({ entry: graph.entry, modules: graph.modules }),
		);
		await storage.put(key, lock);

		return lock;
	} catch (error) {
		const lock: PluginLock = { spec: entry.spec, fetchedAt: Date.now(), error: describeError(error) };

		await storage.put(key, lock);

		return lock;
	}
}

/**
 * Install every entry that has no lock yet, or every entry when forced. Locks
 * are returned in entry order so a caller can report a status per plugin.
 */
export async function installPlugins(input: {
	env: Env;
	storage: DurableObjectStorage;
	entries: readonly PluginEntry[];
	force?: boolean;
}): Promise<PluginLock[]> {
	const locks: PluginLock[] = [];

	for (const entry of input.entries) {
		const existing = await readPluginLock(input.storage, entry.spec);

		if (existing !== undefined && input.force !== true) {
			locks.push(existing);
			continue;
		}

		locks.push(await installPlugin(input.env, input.storage, entry));
	}

	return locks;
}
