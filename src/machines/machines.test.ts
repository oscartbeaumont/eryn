/**
 * The pure parts of the Machines object: codes, the token digest, job
 * transitions, socket choice, and chunked storage. The Durable Object itself
 * needs workerd, so its behaviour is exercised through these functions.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { chunkText, putText, readText, removeText, CHUNK_CHARS } from "./blob.ts";
import { CODE_ALPHABET, isFinished, nextStatus, orderSockets, pairingCode, parseCode, sha256Hex } from "./codes.ts";

test("a pairing code uses the unambiguous alphabet in a XXXX-XXXX shape", () => {
	const code = pairingCode();

	assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
	for (const character of code.replace("-", "")) assert.ok(CODE_ALPHABET.includes(character));
	assert.ok(!/[IO01]/.test(code));
});

test("pairing codes are distinct across a burst", () => {
	const codes = new Set(Array.from({ length: 500 }, () => pairingCode()));

	assert.equal(codes.size, 500);
});

test("parseCode forgives case, spaces, and hyphens but rejects impossible codes", () => {
	assert.equal(parseCode("abcd-efgh"), "ABCD-EFGH");
	assert.equal(parseCode(" abcd efgh "), "ABCD-EFGH");
	assert.equal(parseCode("ABCD-EFG"), undefined);
	assert.equal(parseCode("ABCD-EFGI"), undefined);
	assert.equal(parseCode("ABCD-EFG0"), undefined);
});

test("a token digest is the hex SHA-256 of the token", async () => {
	assert.equal(
		await sha256Hex("abc"),
		"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
	);
});

test("job transitions ignore anything after a finished state", () => {
	assert.equal(nextStatus("queued", { kind: "accepted" }), "running");
	assert.equal(nextStatus("sent", { kind: "accepted" }), "running");
	assert.equal(nextStatus("running", { kind: "accepted" }), "running");
	assert.equal(nextStatus("running", { kind: "progress" }), "running");
	assert.equal(nextStatus("running", { kind: "result", ok: true }), "done");
	assert.equal(nextStatus("running", { kind: "result", ok: false }), "failed");
	assert.equal(nextStatus("queued", { kind: "cancel" }), "cancelled");

	for (const status of ["done", "failed", "cancelled"] as const) {
		assert.ok(isFinished(status));
		assert.equal(nextStatus(status, { kind: "result", ok: true }), undefined);
		assert.equal(nextStatus(status, { kind: "cancel" }), undefined);
	}
});

test("delivery prefers the socket in the requested directory, then the newest", () => {
	const sockets = [
		{ id: "old-a", directory: "/a", connectedAt: 1 },
		{ id: "new-a", directory: "/a", connectedAt: 3 },
		{ id: "b", directory: "/b", connectedAt: 2 },
		{ id: "none", connectedAt: 4 },
	];

	assert.deepEqual(
		orderSockets(sockets, "/a").map((socket) => socket.id),
		["new-a", "old-a", "none", "b"],
	);
	assert.deepEqual(
		orderSockets(sockets).map((socket) => socket.id),
		["none", "new-a", "b", "old-a"],
	);
	assert.deepEqual(
		orderSockets(sockets, "/missing").map((socket) => socket.id),
		["none", "new-a", "b", "old-a"],
	);
});

test("chunks never split a surrogate pair and join back exactly", () => {
	const text = "a".repeat(CHUNK_CHARS - 1) + "😀" + "b".repeat(10);
	const chunks = chunkText(text);

	assert.equal(chunks.join(""), text);
	assert.ok(chunks.every((chunk) => chunk.length <= CHUNK_CHARS + 1));
	assert.ok(chunks[0]?.endsWith("😀"));
});

class MemoryStorage {
	readonly values = new Map<string, string>();

	async get(key: string | string[]): Promise<Map<string, string> | string | undefined> {
		if (Array.isArray(key)) {
			const found = new Map<string, string>();

			for (const name of key) {
				const value = this.values.get(name);

				if (value !== undefined) found.set(name, value);
			}

			return found;
		}

		return this.values.get(key);
	}

	async put(key: string, value: string): Promise<void> {
		this.values.set(key, value);
	}

	async delete(keys: string | string[]): Promise<void> {
		for (const key of Array.isArray(keys) ? keys : [keys]) this.values.delete(key);
	}
}

test("chunked text round trips through storage and can be removed", async () => {
	const memory = new MemoryStorage();
	const storage = memory as unknown as DurableObjectStorage;
	const text = "x".repeat(CHUNK_CHARS * 2 + 7);
	const parts = await putText(storage, "blob:one", text);

	assert.equal(parts, 3);
	assert.equal(await readText(storage, "blob:one", parts), text);

	memory.values.delete("blob:one/1");
	assert.equal(await readText(storage, "blob:one", parts), undefined);

	await removeText(storage, "blob:one", parts);
	assert.equal(memory.values.size, 0);
});