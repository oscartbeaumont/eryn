/**
 * Plugins from the config's `plugins` array, installed and run in a sandbox.
 *
 * The embedded host's workerd profile cannot install packages, so Eryn resolves
 * a config entry itself, stores the bundle in R2, and gives OpenCode a promise
 * plugin whose setup loads the bundle through the Worker Loader. A remote
 * plugin therefore behaves like any other plugin to the host: it registers
 * hooks, transforms tools, and stores data, but its code runs in its own
 * isolate with no access to the host except the bridge.
 *
 * A broken plugin is a status, not a crash: install failures live in the lock
 * and runtime failures in {@link PluginRuntime}, and neither stops a host from
 * building.
 */

import { Plugin } from "@opencode/plugin";
import { Schema } from "effect";

import { log } from "../../config.ts";
import type { PluginLock } from "../../core/schema.ts";
import { describeError } from "../../errors.ts";
import { HostBridge } from "./bridge.ts";
import { jsonSafe } from "./copy.ts";
import { installPlugins, readPluginLock } from "./install.ts";
import type { PluginEntry } from "./install.ts";
import { SHIM_SOURCE, entrySource } from "./sandbox.ts";

export type { PluginEntry };

/** A plugin as the console lists it: the lock plus what happened this run. */
export interface PluginStatus {
	readonly spec: string;
	/** Whether the config entry carried an options object. */
	readonly hasOptions: boolean;
	/** What the entry resolved to. */
	readonly resolved?: string;
	/** The bundle hash, also the R2 key and isolate name. */
	readonly integrity?: string;
	/** When the bundle was fetched. */
	readonly fetchedAt?: number;
	readonly state: "loaded" | "failed" | "installed" | "not-installed";
	/** Why it failed, when it did. */
	readonly error?: string;
}

type RuntimeState =
	| { readonly state: "loaded" }
	| { readonly state: "failed"; readonly error: string };

/** The bundle JSON stored under `plugins/<integrity>.json`. */
const PluginBundleSchema = Schema.Struct({
	entry: Schema.String,
	modules: Schema.Record(Schema.String, Schema.String),
});

/** Dynamic isolates held for as long as the plugins loaded in them are registered. */
const isolates = new Set<WorkerStub>();

/** The method the sandbox entrypoint exposes to the host. */
interface SandboxEntrypoint {
	setup(
		bridge: HostBridge,
		input: { readonly options: unknown; readonly location: unknown },
	): Promise<(() => Promise<void>) | undefined | void>;
}

/**
 * Which remote plugins loaded or failed in the current host.
 *
 * A host build creates one runtime and passes it to every build; a rebuild
 * calls `reset` so status reflects only the plugins the new host loaded.
 */
export class PluginRuntime {
	private readonly entries = new Map<string, RuntimeState>();

	/** Record that a plugin's setup finished. */
	loaded(spec: string): void {
		this.entries.set(spec, { state: "loaded" });
	}

	/** Record that a plugin could not be installed or started. */
	failed(spec: string, message: string): void {
		this.entries.set(spec, { state: "failed", error: message });
	}

	/** This run's state for a plugin, or `undefined` when it is not loaded. */
	state(spec: string): RuntimeState | undefined {
		return this.entries.get(spec);
	}

	/** Forget every state, as a new host build starts. */
	reset(): void {
		this.entries.clear();
	}
}

/**
 * Promise plugins to pass to `createHost`: one per entry with a good lock,
 * after installing the entries that have no lock yet. Entries that fail to
 * install or start are recorded in the runtime and skipped.
 */
export async function remotePlugins(input: {
	env: Env;
	storage: DurableObjectStorage;
	entries: readonly PluginEntry[];
	runtime: PluginRuntime;
}): Promise<Plugin.Plugin[]> {
	const locks = await installPlugins({
		env: input.env,
		storage: input.storage,
		entries: input.entries,
	});
	const bySpec = new Map(locks.map((lock) => [lock.spec, lock]));
	const plugins: Plugin.Plugin[] = [];

	for (const entry of input.entries) {
		const lock = bySpec.get(entry.spec);
		const integrity = lock?.integrity;
		const moduleEntry = lock?.entry;

		if (lock?.error !== undefined || integrity === undefined || moduleEntry === undefined) continue;

		plugins.push(remotePlugin(input.env, entry, integrity, moduleEntry, input.runtime));
	}

	return plugins;
}

function remotePlugin(
	env: Env,
	entry: PluginEntry,
	integrity: string,
	moduleEntry: string,
	runtime: PluginRuntime,
): Plugin.Plugin {
	return Plugin.define({
		id: "remote:" + entry.spec,
		async setup(ctx) {
			try {
				const object = await env.ARTIFACTS.get("plugins/" + integrity + ".json");

				if (object === null) throw new Error("the stored bundle is missing");
				const bundle = Schema.decodeUnknownSync(PluginBundleSchema)(await object.json());

				if (!bundle.entry || Object.keys(bundle.modules).length === 0) {
					throw new Error("the stored bundle is empty");
				}

				const worker = env.LOADER.get("plugin:" + integrity, () => ({
					compatibilityDate: "2026-11-20",
					compatibilityFlags: ["nodejs_compat"],
					mainModule: "m/__entry.js",
					modules: {
						...bundle.modules,
						"m/__entry.js": entrySource(moduleEntry),
						"m/__opencode_plugin.js": SHIM_SOURCE,
					},
					env: {},
				}));
				// Holding the worker stub keeps the isolate, and the function stubs
				// it handed the host, alive until this plugin is unloaded.
				isolates.add(worker);
				// oxlint-disable-next-line quality/no-chained-type-assertions -- The loader's generic entrypoint type cannot name the sandbox's method.
				const sandbox = worker.getEntrypoint() as unknown as SandboxEntrypoint;
				const cleanup = await sandbox.setup(new HostBridge(ctx), {
					options: entry.options ?? {},
					location: jsonSafe(ctx.location),
				});

				runtime.loaded(entry.spec);

				return async () => {
					isolates.delete(worker);

					if (typeof cleanup === "function") await cleanup();
				};
			} catch (error) {
				const message = describeError(error);

				runtime.failed(entry.spec, message);
				log("plugins", entry.spec + " failed: " + message);
			}
		},
	});
}

/**
 * The lock and runtime state of every configured plugin. This is what the
 * console's plugin list reads, without loading any plugin code.
 */
export async function pluginStatus(input: {
	storage: DurableObjectStorage;
	entries: readonly PluginEntry[];
	runtime: PluginRuntime;
}): Promise<PluginStatus[]> {
	const statuses: PluginStatus[] = [];

	for (const entry of input.entries) {
		const lock: PluginLock | undefined = await readPluginLock(input.storage, entry.spec);
		const live = input.runtime.state(entry.spec);
		const base = {
			spec: entry.spec,
			hasOptions: entry.options !== undefined,
			resolved: lock?.resolved,
			integrity: lock?.integrity,
			fetchedAt: lock?.fetchedAt,
		};

		if (live?.state === "loaded") {
			statuses.push({ ...base, state: "loaded" });

			continue;
		}

		if (live?.state === "failed") {
			statuses.push({ ...base, state: "failed", error: live.error });

			continue;
		}

		if (lock === undefined) {
			statuses.push({ ...base, state: "not-installed" });

			continue;
		}

		if (lock.error !== undefined) {
			statuses.push({ ...base, state: "failed", error: lock.error });

			continue;
		}

		statuses.push({ ...base, state: "installed" });
	}

	return statuses;
}
