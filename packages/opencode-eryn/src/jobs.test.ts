import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { ResultCache, limitOutcome } from "./jobs.ts";

async function temporaryPath(): Promise<{ readonly dir: string; readonly file: string }> {
	const dir = await mkdtemp(join(tmpdir(), "eryn-jobs-"));
	return { dir, file: join(dir, "jobs.json") };
}

test("a redelivered job finds its stored result", async () => {
	const { dir, file } = await temporaryPath();
	try {
		const cache = new ResultCache(file);
		await cache.load();
		await cache.put("job-1", { ok: true, value: { text: "hello" }, at: 1 });
		assert.deepEqual(cache.get("job-1"), { ok: true, value: { text: "hello" }, at: 1 });
		assert.equal(cache.get("job-2"), undefined);

		const reopened = new ResultCache(file);
		await reopened.load();
		assert.deepEqual(reopened.get("job-1"), { ok: true, value: { text: "hello" }, at: 1 });
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("the cache forgets the oldest results past its bound", async () => {
	const { dir, file } = await temporaryPath();
	try {
		const cache = new ResultCache(file, 3);
		for (let index = 0; index < 5; index += 1) {
			await cache.put("job-" + index, { ok: true, value: index, at: index });
		}
		assert.equal(cache.size(), 3);
		assert.equal(cache.get("job-0"), undefined);
		assert.equal(cache.get("job-1"), undefined);
		assert.deepEqual(cache.get("job-4"), { ok: true, value: 4, at: 4 });

		const reopened = new ResultCache(file, 3);
		await reopened.load();
		assert.deepEqual(reopened.size(), 3);
		assert.equal(reopened.get("job-1"), undefined);
		assert.notEqual(reopened.get("job-2"), undefined);
		assert.notEqual(reopened.get("job-4"), undefined);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("an outcome is cut down to the frame limit", () => {
	const huge = "x".repeat(300_000);
	const stored = limitOutcome({ ok: true, value: { text: huge } });
	const encoded = JSON.stringify(stored.value);
	assert.ok((stored.value as { truncated?: boolean }).truncated === true);
	assert.ok(Buffer.byteLength(encoded ?? "") <= 256 * 1024);
});
