/**
 * The pure parts of pairing, tokens, and job delivery.
 *
 * These are the pieces worth testing without a Durable Object: the code
 * alphabet, the token digest, the job state machine, and which of a machine's
 * sockets a job goes to.
 */

import type { JobStatus } from "./schema.ts";

/**
 * The alphabet a pairing or device code uses.
 *
 * It leaves out I, O, 0, and 1, which people confuse when reading a code off a
 * screen, so every code is unambiguous when typed by hand.
 */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const CODE_LENGTH = 8;

/** A fresh XXXX-XXXX code. 32 possible characters per position, 40 bits. */
export function pairingCode(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
	let code = "";

	for (let index = 0; index < CODE_LENGTH; index++) {
		// 256 is a multiple of 32, so the modulo adds no bias.
		code += CODE_ALPHABET[(bytes[index] ?? 0) % CODE_ALPHABET.length] ?? "A";

		if (index === 3) code += "-";
	}

	return code;
}

/**
 * A code as a person typed it: case-insensitive, spaces and hyphens forgiven.
 *
 * Returns undefined for anything that cannot be a code, so a malformed value
 * never reaches a storage lookup.
 */
export function parseCode(value: string): string | undefined {
	const compact = value.toUpperCase().replaceAll(/[^A-Z0-9]/g, "");

	if (compact.length !== CODE_LENGTH) return undefined;
	for (const character of compact) if (!CODE_ALPHABET.includes(character)) return undefined;

	return compact.slice(0, 4) + "-" + compact.slice(4);
}

/** Hex SHA-256, the only form of a machine token that is stored. */
export async function sha256Hex(value: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
	let hex = "";

	for (const byte of new Uint8Array(digest)) hex += byte.toString(16).padStart(2, "0");

	return hex;
}

export type JobEvent =
	| { readonly kind: "accepted" }
	| { readonly kind: "progress" }
	| { readonly kind: "result"; readonly ok: boolean }
	| { readonly kind: "cancel" };

/** Whether a job has stopped moving. */
export function isFinished(status: JobStatus): boolean {
	return status === "done" || status === "failed" || status === "cancelled";
}

/**
 * The status after an event, or undefined when the event must be ignored.
 *
 * Delivery is at least once and several sockets may answer for one machine, so
 * a duplicate accepted, a late progress, or a second result for a job that
 * already finished must change nothing.
 */
export function nextStatus(status: JobStatus, event: JobEvent): JobStatus | undefined {
	if (isFinished(status)) return undefined;

	switch (event.kind) {
		case "accepted":
			return "running";
		case "progress":
			return status;
		case "result":
			return event.ok ? "done" : "failed";
		case "cancel":
			return "cancelled";
	}
}

/** A live socket, reduced to what delivery needs. */
export interface SocketInfo {
	directory?: string;
	connectedAt: number;
}

/**
 * The order to try a machine's sockets in.
 *
 * Several OpenCode instances can run on one machine, so a run that names a
 * directory goes to the instance in that directory first; everything else goes
 * to the most recently connected socket.
 */
export function orderSockets<T extends SocketInfo>(sockets: readonly T[], directory?: string): T[] {
	const newestFirst = [...sockets].sort((left, right) => right.connectedAt - left.connectedAt);

	if (!directory) return newestFirst;
	const matching = newestFirst.filter((socket) => socket.directory === directory);

	return [...matching, ...newestFirst.filter((socket) => socket.directory !== directory)];
}