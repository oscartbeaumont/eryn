import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { JsonValue } from "./object.ts";

/**
 * Reads a JSON file, treating a missing or corrupt file as empty state: a
 * damaged cache or credential file must never stop OpenCode from starting.
 */
export async function readJsonFile(path: string): Promise<JsonValue | undefined> {
	let text: string;
	try {
		text = await readFile(path, "utf8");
	} catch {
		return undefined;
	}
	try {
		return JSON.parse(text) as JsonValue;
	} catch {
		return undefined;
	}
}

/** Reads a small text file, or undefined when it does not exist yet. */
export async function readTextFile(path: string): Promise<string | undefined> {
	try {
		return await readFile(path, "utf8");
	} catch {
		return undefined;
	}
}

/** Writes text with owner-only permissions, creating the directory first. */
export async function writeTextFile(path: string, text: string): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	const temporary = path + "." + process.pid + ".tmp";
	try {
		await writeFile(temporary, text, { encoding: "utf8", mode: 0o600 });
		await rename(temporary, path);
	} catch (error) {
		await rm(temporary, { force: true }).catch(() => undefined);
		throw error;
	}
	try {
		// mode above only applies to a new file, so tighten a replaced one too.
		await chmod(path, 0o600);
	} catch {
		// Windows and some network filesystems do not carry POSIX modes.
	}
}

/** Writes JSON atomically and privately; a half-written file can never be read back. */
export async function writeJsonFile(path: string, value: unknown): Promise<void> {
	await writeTextFile(path, JSON.stringify(value) + "\n");
}
