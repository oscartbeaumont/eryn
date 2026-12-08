/**
 * Everything the plugin says goes to stderr under one prefix. OpenCode owns
 * stdout for its interface, and a plugin that writes there corrupts it.
 */
export interface Logger {
	debug(message: string): void;
	info(message: string): void;
	warn(message: string): void;
	error(message: string): void;
	banner(lines: readonly string[]): void;
}

const PREFIX = "[eryn]";

/** Builds a logger around any line sink so tests can capture output. */
export function createLogger(
	// oxlint-disable-next-line eslint/no-console -- The console is the plugin's only sink.
	write: (line: string) => void = (line) => console.error(line),
): Logger {
	const emit = (message: string) => write(PREFIX + " " + message);
	return {
		debug: emit,
		info: emit,
		warn: (message) => emit("warning: " + message),
		error: (message) => emit("error: " + message),
		banner: (lines) => {
			const width = Math.max(20, ...lines.map((line) => line.length));
			const rule = "\u2500".repeat(width + 2);
			write(PREFIX + " \u250c" + rule + "\u2510");
			for (const line of lines) write(PREFIX + " \u2502 " + line.padEnd(width) + " \u2502");
			write(PREFIX + " \u2514" + rule + "\u2518");
		},
	};
}

/** Turns anything thrown into one readable line, without ever throwing itself. */
export function errorMessage(error: unknown): string {
	if (error instanceof Error) return error.message;
	if (typeof error === "string") return error;
	try {
		const encoded = JSON.stringify(error);
		return encoded === undefined ? String(error) : encoded;
	} catch {
		return String(error);
	}
}

/** Reads the message off a structured error object, falling back to JSON. */
export function describeError(error: unknown): string {
	if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
		return error.message;
	}
	return errorMessage(error);
}
