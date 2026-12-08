import { homedir } from "node:os";
import { join } from "node:path";

/** Where the plugin keeps its private state, following each platform's convention. */
export interface ConfigPaths {
	readonly dir: string;
	/** The credential map, one entry per Eryn origin. */
	readonly credentials: string;
	/** Job results kept for at-least-once delivery. */
	readonly jobs: string;
	/** The stable id this installation reports, generated once. */
	readonly machineId: string;
}

/** Resolves the config directory, taking the environment so tests can point it at a temp dir. */
export function configPaths(
	env: Readonly<Record<string, string | undefined>> = process.env,
	platform: string = process.platform,
	home: string = homedir(),
): ConfigPaths {
	const dir =
		platform === "win32"
			? join(env.APPDATA !== undefined && env.APPDATA.length > 0 ? env.APPDATA : join(home, "AppData", "Roaming"), "eryn")
			: join(env.XDG_CONFIG_HOME !== undefined && env.XDG_CONFIG_HOME.length > 0 ? env.XDG_CONFIG_HOME : join(home, ".config"), "eryn");
	return {
		dir,
		credentials: join(dir, "machine.json"),
		jobs: join(dir, "jobs.json"),
		machineId: join(dir, "machine-id"),
	};
}
