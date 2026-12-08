import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { credentialStore } from "./credentials.ts";
import { configPaths } from "./paths.ts";

async function temporaryConfig(): Promise<{ readonly dir: string; readonly paths: ReturnType<typeof configPaths> }> {
	const home = await mkdtemp(join(tmpdir(), "eryn-credential-"));
	const dir = join(home, "xdg");
	await mkdir(dir, { recursive: true });
	return { dir: home, paths: configPaths({ XDG_CONFIG_HOME: dir }, "darwin", home) };
}

test("a credential round-trips per origin and the file is private", async () => {
	const { dir, paths } = await temporaryConfig();
	try {
		const store = credentialStore(paths);
		const credential = { userId: "usr_1", machineId: "mch_1", token: "secret-token", name: "Studio" };
		await store.save("https://eryn.test", credential);
		assert.deepEqual(await store.load("https://eryn.test"), credential);
		assert.equal(await store.load("https://other.test"), undefined);
		assert.equal((await stat(paths.credentials)).mode & 0o777, 0o600);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("removing an origin keeps the others", async () => {
	const { dir, paths } = await temporaryConfig();
	try {
		const store = credentialStore(paths);
		await store.save("https://one.test", { userId: "a", machineId: "m", token: "t", name: "A" });
		await store.save("https://two.test", { userId: "b", machineId: "m", token: "t", name: "B" });
		await store.remove("https://one.test");
		assert.equal(await store.load("https://one.test"), undefined);
		assert.equal((await store.load("https://two.test"))?.userId, "b");
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("a corrupt credential file reads as empty", async () => {
	const { dir, paths } = await temporaryConfig();
	try {
		await mkdir(paths.dir, { recursive: true });
		await writeFile(paths.credentials, "not json");
		const store = credentialStore(paths);
		assert.equal(await store.load("https://eryn.test"), undefined);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("the machine id is generated once and reused", async () => {
	const { dir, paths } = await temporaryConfig();
	try {
		const store = credentialStore(paths);
		const first = await store.machineId();
		const second = await credentialStore(paths).machineId();
		assert.match(first, /^[0-9a-f-]{36}$/);
		assert.equal(first, second);
		assert.equal((await readFile(paths.machineId, "utf8")).trim(), first);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
