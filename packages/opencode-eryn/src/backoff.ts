export const BACKOFF_BASE_MS = 1_000;
export const BACKOFF_CAP_MS = 60_000;

/** The inputs to one delay, with the random source exposed for tests. */
export interface BackoffOptions {
	readonly baseMs?: number;
	readonly capMs?: number;
	readonly random?: () => number;
}

/**
 * Exponential backoff with full jitter, so a fleet of machines coming back
 * after an outage does not hit Eryn in one wave. The sample spreads over the
 * whole window rather than around its middle.
 */
export function backoffDelay(attempt: number, options: BackoffOptions = {}): number {
	const baseMs = options.baseMs ?? BACKOFF_BASE_MS;
	const capMs = options.capMs ?? BACKOFF_CAP_MS;
	const random = options.random ?? Math.random;
	const exponent = Math.min(Math.max(attempt, 0), 30);
	const ceiling = Math.min(capMs, baseMs * 2 ** exponent);
	const sample = Math.min(Math.max(random(), 0), 0.999_999);
	return Math.floor(sample * ceiling);
}

/** Remembers how many failures happened in a row, reset once a connection proves stable. */
export class Backoff {
	private attempt = 0;
	private readonly options: BackoffOptions;

	constructor(options: BackoffOptions = {}) {
		this.options = options;
	}

	/** The next delay in milliseconds, advancing the attempt count. */
	next(): number {
		const delay = backoffDelay(this.attempt, this.options);
		this.attempt += 1;
		return delay;
	}

	reset(): void {
		this.attempt = 0;
	}
}
