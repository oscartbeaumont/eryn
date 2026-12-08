/**
 * Turning what the model named into prompt files a machine can read.
 *
 * A machine plugin receives `data:` URIs, because it may be behind a different
 * network and cannot fetch Eryn's workspace. Workspace files therefore travel
 * inline, and a remote chat attachment is downloaded once here. Both caps exist
 * so one prompt cannot exhaust the Durable Object's memory or the machine's.
 */

import type { PromptFile } from "../../../packages/opencode-eryn/src/protocol.ts";
import { SERVER_ROOT } from "../../core/paths.ts";
import { externalFetch } from "../../http.ts";
import { base64ToBytes, bytesToBase64 } from "../workspace/bytes.ts";
import { pathDenial, resolveToolPath } from "../workspace/paths.ts";
import type { FileStore } from "../workspace/store.ts";

/** The most one file may contribute to a prompt. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** The most every file in one prompt may contribute together. */
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

/** A file as `machine_run` names it: a workspace path or an HTTPS URL. */
export interface FileRequest {
	readonly path?: string;
	readonly url?: string;
	readonly name?: string;
}

/** Byte caps, overridable so a test can exercise them with tiny files. */
export interface FileLimits {
	readonly file: number;
	readonly total: number;
}

export interface ResolveFilesOptions {
	readonly store: FileStore;
	/** The conversation root that relative paths resolve from. */
	readonly root: string;
	/** Overrides the network fetch, for tests. */
	readonly fetch?: (url: string) => Promise<Response>;
	readonly limits?: FileLimits;
}

const MIME = new Map([
	[".png", "image/png"],
	[".jpg", "image/jpeg"],
	[".jpeg", "image/jpeg"],
	[".gif", "image/gif"],
	[".webp", "image/webp"],
	[".pdf", "application/pdf"],
	[".json", "application/json"],
	[".md", "text/markdown"],
	[".txt", "text/plain"],
	[".csv", "text/csv"],
	[".zip", "application/zip"],
]);

const fetchExternal = externalFetch(30_000);

/** A MIME type from the filename's extension. */
export function mimeForName(name: string): string {
	const dot = name.lastIndexOf(".");

	return dot >= 0
		? (MIME.get(name.slice(dot).toLowerCase()) ?? "application/octet-stream")
		: "application/octet-stream";
}

function normalizeContentType(value: string | undefined): string | undefined {
	if (!value) return undefined;
	const mime = value.split(";", 1)[0]?.trim().toLowerCase();

	return mime && mime.includes("/") ? mime : undefined;
}

/** What the machine will tell its prompt this file is. */
export function mimeFor(name: string, contentType?: string): string {
	return normalizeContentType(contentType) ?? mimeForName(name);
}

function describeBytes(bytes: number): string {
	const megabytes = bytes / (1024 * 1024);

	if (megabytes >= 1) return (Number.isInteger(megabytes) ? megabytes : megabytes.toFixed(1)) + " MB";

	return bytes + " bytes";
}

function baseName(path: string): string {
	const name = path.slice(path.lastIndexOf("/") + 1);

	return name || "file";
}

function fileName(url: URL): string {
	const name = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);

	try {
		return decodeURIComponent(name) || "file";
	} catch {
		return "file";
	}
}

function dataUri(mime: string, bytes: Uint8Array): string {
	return "data:" + mime + ";base64," + bytesToBase64(bytes);
}

/**
 * Read a response body, refusing to buffer past `limit` bytes.
 *
 * The declared length is checked first, then the stream is cancelled as soon
 * as it passes the cap; that covers a server that declares nothing or lies.
 */
async function readCapped(response: Response, limit: number): Promise<Uint8Array | undefined> {
	const declared = response.headers.get("content-length");

	if (declared !== null && Number(declared) > limit) return undefined;

	const reader: ReadableStreamDefaultReader<Uint8Array> | undefined = response.body?.getReader();

	if (!reader) return new Uint8Array();
	const chunks: Uint8Array[] = [];
	let total = 0;

	for (;;) {
		const chunk = await reader.read();

		if (chunk.done) break;
		total += chunk.value.byteLength;

		if (total > limit) {
			await reader.cancel().catch(() => undefined);

			return undefined;
		}

		chunks.push(chunk.value);
	}

	const bytes = new Uint8Array(total);
	let offset = 0;

	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}

	return bytes;
}

interface ResolvedFile {
	readonly bytes: Uint8Array;
	readonly mime: string;
	readonly name: string;
}

function assertSize(bytes: number, limit: number, label: string): void {
	if (bytes > limit) throw new Error(label + " is larger than " + describeBytes(limit) + ".");
}

async function resolveWorkspaceFile(
	request: FileRequest,
	path: string,
	options: ResolveFilesOptions,
	limits: FileLimits,
): Promise<ResolvedFile> {
	const resolved = await resolveToolPath({ store: options.store, root: options.root, input: path });
	const denial = pathDenial({ serverRoot: SERVER_ROOT, root: options.root, path: resolved, access: "read" });

	if (denial !== undefined) throw new Error(denial);

	const stored = await options.store.get(resolved);

	if (!stored) throw new Error("File not found: " + resolved);

	const bytes = base64ToBytes(stored.b);
	const name = request.name ?? baseName(resolved);

	assertSize(bytes.byteLength, limits.file, "That file");

	return { bytes, mime: mimeFor(name), name };
}

async function resolveUrlFile(
	request: FileRequest,
	value: string,
	options: ResolveFilesOptions,
	limits: FileLimits,
): Promise<ResolvedFile> {
	let url: URL;

	try {
		url = new URL(value);
	} catch {
		throw new Error("That file URL is not a valid URL: " + value);
	}

	if (url.protocol !== "https:") throw new Error("A remote file must be an HTTPS URL.");

	const response = await (options.fetch ?? fetchExternal)(url.toString());

	if (!response.ok) throw new Error("The file URL returned HTTP " + response.status + ".");
	const bytes = await readCapped(response, limits.file);

	if (!bytes) throw new Error("That file is larger than " + describeBytes(limits.file) + ".");
	const name = request.name ?? fileName(url);

	return {
		bytes,
		mime: mimeFor(name, response.headers.get("content-type") ?? undefined),
		name,
	};
}

async function resolveOne(
	request: FileRequest,
	options: ResolveFilesOptions,
	limits: FileLimits,
): Promise<ResolvedFile> {
	const path = request.path?.trim() ?? "";
	const url = request.url?.trim() ?? "";

	if (path && url) throw new Error("A file takes either a workspace path or a URL, not both.");
	if (!path && !url) throw new Error("Every file needs a workspace path or an HTTPS URL.");

	return path
		? await resolveWorkspaceFile(request, path, options, limits)
		: await resolveUrlFile(request, url, options, limits);
}

/**
 * Resolve every requested file to an inline prompt file.
 *
 * They are read in order so the running total can stop the whole call before
 * an oversized prompt is queued; a machine never receives half the files.
 */
export async function resolveFiles(
	requests: readonly FileRequest[],
	options: ResolveFilesOptions,
): Promise<readonly PromptFile[]> {
	const limits = options.limits ?? { file: MAX_FILE_BYTES, total: MAX_TOTAL_BYTES };
	const files: PromptFile[] = [];
	let total = 0;

	for (const request of requests) {
		const file = await resolveOne(request, options, limits);

		total += file.bytes.byteLength;

		if (total > limits.total) {
			throw new Error(
				"The attached files are larger than " + describeBytes(limits.total) + " in total.",
			);
		}

		files.push({ uri: dataUri(file.mime, file.bytes), name: file.name, mime: file.mime });
	}

	return files;
}
