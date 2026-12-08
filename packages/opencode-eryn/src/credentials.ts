import { randomUUID } from "node:crypto";
import { readJsonFile, readTextFile, writeJsonFile, writeTextFile } from "./json-file.ts";
import { isRecord } from "./object.ts";
import type { ConfigPaths } from "./paths.ts";
import type { Credential } from "./protocol.ts";

/** The credential file: one stored credential per Eryn origin. */
export type CredentialMap = Record<string, Credential>;

/** The plugin's stored identity, kept out of the bundle and out of the config. */
export interface CredentialStore {
	load(origin: string): Promise<Credential | undefined>;
	save(origin: string, credential: Credential): Promise<void>;
	remove(origin: string): Promise<void>;
	/** The stable machine id, generated once on first use. */
	machineId(): Promise<string>;
}

/** Opens the credential file at the configured location. */
export function credentialStore(paths: ConfigPaths): CredentialStore {
	return {
		load: async (origin) => {
			const map = await readCredentialMap(paths.credentials);
			return map[origin];
		},
		save: async (origin, credential) => {
			const map = await readCredentialMap(paths.credentials);
			map[origin] = credential;
			await writeJsonFile(paths.credentials, map);
		},
		remove: async (origin) => {
			const map = await readCredentialMap(paths.credentials);
			delete map[origin];
			await writeJsonFile(paths.credentials, map);
		},
		machineId: async () => {
			const existing = (await readTextFile(paths.machineId))?.trim();
			if (existing !== undefined && /^[0-9a-zA-Z-]{8,64}$/.test(existing)) return existing;
			const generated = randomUUID();
			await writeTextFile(paths.machineId, generated + "\n");
			return generated;
		},
	};
}

/** Parses a credential, so a hand-edited or truncated file is ignored as a whole. */
export function parseCredential(value: unknown): Credential | undefined {
	if (!isRecord(value)) return undefined;
	const { userId, machineId, token, name } = value;
	if (typeof userId !== "string" || typeof machineId !== "string" || typeof token !== "string" || typeof name !== "string") {
		return undefined;
	}
	if (userId.length === 0 || machineId.length === 0 || token.length === 0) return undefined;
	return { userId, machineId, token, name };
}

async function readCredentialMap(path: string): Promise<CredentialMap> {
	const stored = await readJsonFile(path);
	if (!isRecord(stored)) return {};
	const map: CredentialMap = {};
	for (const [origin, value] of Object.entries(stored)) {
		const credential = parseCredential(value);
		if (credential !== undefined) map[origin] = credential;
	}
	return map;
}
