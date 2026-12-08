/**
 * Throttles progress frames to one every interval. The Machines object only
 * shows the latest text, so sending more often would be pure noise.
 */
export function progressReporter(
	send: ((text: string) => void) | undefined,
	intervalMs = 10_000,
	now: () => number = Date.now,
): (text: string, force?: boolean) => void {
	let lastSentAt = Number.NEGATIVE_INFINITY;
	return (text, force = false) => {
		if (send === undefined) return;
		const at = now();
		if (!force && at - lastSentAt < intervalMs) return;
		lastSentAt = at;
		send(text);
	};
}
