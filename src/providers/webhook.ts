/**
 * The webhook surface.
 *
 * A webhook can create its own conversations, which have no address outside
 * Eryn. This provider exists so Hub can treat one like any other surface: it
 * accepts a reply and records it in the conversation's history, and offers no
 * operations the surface cannot do.
 */

import type { MessagingProvider } from "./types.ts";

export function webhookProvider(): MessagingProvider {
	return {
		kind: "webhook",
		send: async () => ({}),
		operations: {},
	};
}
