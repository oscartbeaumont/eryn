/**
 * Large text stored across several Durable Object values.
 *
 * A Durable Object value tops out around 128 KiB, and a job may carry images or
 * a large tool result, so text is split into numbered chunks under one prefix.
 * Chunking happens at a boundary that never splits a surrogate pair, so joining
 * the chunks gives back exactly the string that was written.
 */

/** Characters per chunk: comfortably under the value limit even at four bytes each. */
export const CHUNK_CHARS = 24_000;

const BATCH = 32;

/** Split text into chunks, keeping surrogate pairs whole. */
export function chunkText(text: string): string[] {
	const chunks: string[] = [];
	let start = 0;

	while (start < text.length) {
		let end = Math.min(start + CHUNK_CHARS, text.length);

		// Never end a chunk on the high half of a surrogate pair: storage would
		// hold an unpaired surrogate, which is not valid UTF-8.
		if (end < text.length && isHighSurrogate(text.charCodeAt(end - 1))) end += 1;
		chunks.push(text.slice(start, end));
		start = end;
	}

	return chunks;
}

function isHighSurrogate(code: number): boolean {
	return code >= 0xd800 && code <= 0xdbff;
}

function chunkKey(prefix: string, index: number): string {
	return prefix + "/" + index;
}

/** Write text under a prefix, returning how many chunks it took. */
export async function putText(storage: DurableObjectStorage, prefix: string, text: string): Promise<number> {
	const chunks = chunkText(text);

	for (let start = 0; start < chunks.length; start += BATCH) {
		await Promise.all(
			chunks
				.slice(start, start + BATCH)
				.map((chunk, offset) => storage.put(chunkKey(prefix, start + offset), chunk)),
		);
	}

	return chunks.length;
}

/** Read text written by putText, or undefined when a chunk has gone missing. */
export async function readText(
	storage: DurableObjectStorage,
	prefix: string,
	parts: number,
): Promise<string | undefined> {
	if (parts === 0) return "";
	const keys: string[] = [];

	for (let index = 0; index < parts; index++) keys.push(chunkKey(prefix, index));

	const values = await storage.get<string>(keys);

	if (values.size !== keys.length) return undefined;
	let text = "";

	for (const key of keys) {
		const chunk = values.get(key);

		if (chunk === undefined) return undefined;
		text += chunk;
	}

	return text;
}

/** Delete text and its chunk keys. Missing keys are not an error. */
export async function removeText(storage: DurableObjectStorage, prefix: string, parts: number): Promise<void> {
	await deleteKeys(
		storage,
		Array.from({ length: parts }, (_, index) => chunkKey(prefix, index)),
	);
}

/** Delete a list of keys in batches the storage API accepts. */
export async function deleteKeys(storage: DurableObjectStorage, keys: readonly string[]): Promise<void> {
	for (let start = 0; start < keys.length; start += 128) {
		await storage.delete(keys.slice(start, start + 128));
	}
}