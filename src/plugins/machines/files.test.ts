/**
 * Prompt files are read into memory before they are queued, so the caps and
 * the workspace confinement are the two things that must never regress.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import type { FileStore, StoredFile } from "../workspace/store.ts";
import { bytesToBase64, textToBytes } from "../workspace/bytes.ts";
import { MAX_FILE_BYTES, mimeForName, resolveFiles } from "./files.ts";

const ROOT = "/workspace/channels/channel-1";

const pngResponse = async () =>
	new Response(new Uint8Array([1, 2, 3]), {
		headers: { "content-type": "image/png; charset=binary" },
	});

const streamedResponse = async () => {
	const stream = new ReadableStream({
		start(controller) {
			controller.enqueue(new Uint8Array(4));
			controller.enqueue(new Uint8Array(4));
			controller.close();
		},
	});

	return new Response(stream);
};

function workspace(entries: Record<string, Uint8Array | string>): FileStore {
	const files = new Map<string, StoredFile>();

	for (const [path, value] of Object.entries(entries)) {
		const bytes = typeof value === "string" ? textToBytes(value) : value;

		files.set(path, { b: bytesToBase64(bytes), m: 0 });
	}

	return {
		async get(path) {
			return files.get(path);
		},
		async put() {},
		async delete() {},
		async list() {
			return [];
		},
	};
}

test("a workspace file becomes a data URI with a MIME type from its extension", async () => {
	const bytes = new Uint8Array([137, 80, 78, 71]);
	const store = workspace({ [ROOT + "/images/ticket.png"]: bytes });
	const files = await resolveFiles([{ path: "images/ticket.png" }], { store, root: ROOT });

	assert.equal(files.length, 1);
	assert.equal(files[0]?.name, "ticket.png");
	assert.equal(files[0]?.mime, "image/png");
	assert.equal(files[0]?.uri, "data:image/png;base64," + bytesToBase64(bytes));
});

test("an explicit name overrides the path's basename", async () => {
	const store = workspace({ [ROOT + "/notes.txt"]: "hello" });
	const files = await resolveFiles([{ path: "notes.txt", name: "context.md" }], { store, root: ROOT });

	assert.equal(files[0]?.name, "context.md");
	assert.equal(files[0]?.mime, "text/markdown");
});

test("a missing workspace file is an error", async () => {
	const store = workspace({});

	await assert.rejects(resolveFiles([{ path: "nope.txt" }], { store, root: ROOT }), /File not found/);
});

test("a path in another conversation is refused", async () => {
	const store = workspace({ "/workspace/channels/channel-2/secret.txt": "no" });

	await assert.rejects(
		resolveFiles([{ path: "../../channels/channel-2/secret.txt" }], { store, root: ROOT }),
		/belongs to another conversation/,
	);
});

test("a file over the per-file cap is refused", async () => {
	const store = workspace({ [ROOT + "/big.bin"]: new Uint8Array(8) });

	await assert.rejects(
		resolveFiles([{ path: "big.bin" }], { store, root: ROOT, limits: { file: 4, total: 100 } }),
		/larger than 4 bytes/,
	);
});

test("files over the total cap are refused together", async () => {
	const store = workspace({
		[ROOT + "/a.bin"]: new Uint8Array(8),
		[ROOT + "/b.bin"]: new Uint8Array(8),
	});

	await assert.rejects(
		resolveFiles([{ path: "a.bin" }, { path: "b.bin" }], {
			store,
			root: ROOT,
			limits: { file: 100, total: 12 },
		}),
		/larger than 12 bytes in total/,
	);
});

test("a URL file uses the response's content type and the URL's name", async () => {
	const store = workspace({});
	const files = await resolveFiles([{ url: "https://example.com/files/photo" }], {
		store,
		root: ROOT,
		fetch: pngResponse,
	});

	assert.equal(files[0]?.name, "photo");
	assert.equal(files[0]?.mime, "image/png");
	assert.equal(files[0]?.uri, "data:image/png;base64," + bytesToBase64(new Uint8Array([1, 2, 3])));
});

test("a streamed body is cut off at the cap", async () => {
	const store = workspace({});

	await assert.rejects(
		resolveFiles([{ url: "https://example.com/big.bin" }], {
			store,
			root: ROOT,
			fetch: streamedResponse,
			limits: { file: 5, total: 100 },
		}),
		/larger than 5 bytes/,
	);
});

test("a non-HTTPS URL is refused before it is fetched", async () => {
	let called = false;
	const fetch = async () => {
		called = true;

		return new Response("nope");
	};

	await assert.rejects(
		resolveFiles([{ url: "http://example.com/a.txt" }], { store: workspace({}), root: ROOT, fetch }),
		/HTTPS/,
	);
	assert.equal(called, false);
});

test("a file takes exactly one of path and url", async () => {
	const store = workspace({});

	await assert.rejects(
		resolveFiles([{ path: "a.txt", url: "https://example.com/a.txt" }], { store, root: ROOT }),
		/either a workspace path or a URL/,
	);
	await assert.rejects(resolveFiles([{}], { store, root: ROOT }), /needs a workspace path or an HTTPS URL/);
});

test("the exported caps are the documented ones", () => {
	assert.equal(MAX_FILE_BYTES, 10 * 1024 * 1024);
	assert.equal(mimeForName("photo.JPG"), "image/jpeg");
	assert.equal(mimeForName("README"), "application/octet-stream");
});
