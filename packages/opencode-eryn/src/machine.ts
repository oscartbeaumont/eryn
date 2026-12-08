import { hostname } from "node:os";
import type { Plugin } from "@opencode/plugin";
import { openBrowser } from "./browser.ts";
import { MachineClient } from "./connection.ts";
import { credentialStore } from "./credentials.ts";
import { createExecutor } from "./execute.ts";
import { ResultCache } from "./jobs.ts";
import { errorMessage } from "./log.ts";
import type { Logger } from "./log.ts";
import { readPluginConfig } from "./options.ts";
import { BUILD_ORIGIN, normaliseOrigin } from "./origin.ts";
import { deviceFlow, pairWithCode } from "./pairing.ts";
import { configPaths } from "./paths.ts";
import type { MachineInfo } from "./protocol.ts";
import { PLUGIN_VERSION } from "./version.ts";

/** What setup hands back so OpenCode can shut the plugin down. */
export interface MachineHandle {
	stop(): void;
}

/**
 * Brings one OpenCode instance online with Eryn: a stored credential connects,
 * a configured pairing code trades itself for one, and otherwise the person
 * approves this machine in their browser. Anything slow happens in the
 * background so OpenCode's startup is never held hostage by the network.
 */
export async function startMachine(context: Plugin.Context, logger: Logger): Promise<MachineHandle> {
	const config = readPluginConfig(context.options);
	const origin = normaliseOrigin(config.url ?? BUILD_ORIGIN);
	if (origin === undefined) {
		logger.error(
			'no Eryn origin is configured. Set the plugin option "url" to your Eryn origin, or load the bundle from Eryn at /machines/plugin.js',
		);
		return { stop: () => undefined };
	}

	const paths = configPaths();
	const store = credentialStore(paths);
	const results = new ResultCache(paths.jobs, 500, logger);
	await results.load();
	const machineId = await store.machineId();
	const baseInfo: MachineInfo = {
		machineId,
		name: config.name ?? safeHostname(),
		hostname: safeHostname(),
		platform: process.platform,
		opencodeVersion: context.app.version,
		pluginVersion: PLUGIN_VERSION,
		directory: context.location.directory,
	};
	const abort = new AbortController();
	let client: MachineClient | undefined;
	const handle: MachineHandle = {
		stop: () => {
			abort.abort();
			client?.stop();
		},
	};

	void bootstrap(origin).catch((error: unknown) => {
		if (abort.signal.aborted) return;
		logger.error("the machine plugin could not start: " + errorMessage(error));
	});
	return handle;

	async function bootstrap(origin: string): Promise<void> {
		let credential = await store.load(origin);
		if (credential === undefined && config.pair !== undefined) {
			try {
				credential = await pairWithCode(origin, config.pair, baseInfo, { logger, signal: abort.signal });
				await store.save(origin, credential);
			} catch (error) {
				if (abort.signal.aborted) return;
				// A used or invalid code is not fatal: the device flow still works.
				logger.warn("pairing with the configured code failed (" + errorMessage(error) + "); starting the device flow");
			}
		}
		if (credential === undefined) {
			credential = await deviceFlow(origin, baseInfo, { logger, signal: abort.signal, open: openBrowser });
			await store.save(origin, credential);
			logger.info("this machine is paired with " + origin);
		}
		abort.signal.throwIfAborted();
		const info: MachineInfo = {
			...baseInfo,
			machineId: credential.machineId,
			name: credential.name.length > 0 ? credential.name : baseInfo.name,
		};
		const connection = new MachineClient({
			origin,
			credential,
			info,
			execute: createExecutor(context, logger),
			results,
			logger,
			onCredentialRejected: async () => {
				await store.remove(origin);
				logger.error("the stored credential was removed. Pair again with a code, or restart OpenCode to use the device flow");
			},
		});
		client = connection;
		abort.signal.addEventListener("abort", () => connection.stop(), { once: true });
		connection.start();
	}
}

function safeHostname(): string {
	try {
		return hostname();
	} catch {
		return "unknown";
	}
}
