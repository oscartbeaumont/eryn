/**
 * Deterministic reasons to skip the reply gate.
 *
 * The model is good at deciding that two people are talking to each other. It
 * is much worse at the reverse direction: a one-word answer, a correction, or
 * a request after Eryn spoke often looks like ambient chatter to it. Those are
 * exactly the messages Eryn must not miss, so they are recognised here and
 * delivered without asking the model at all.
 *
 * Every rule requires Eryn to have spoken last. That keeps a human-to-human
 * question like "can you review my PR?" in front of the model, which is where
 * the gate is strongest.
 */

import type { ConversationMessage } from "./reply.ts";

export type GateBypass = "eryn_asked" | "correction" | "follow_up" | "request";

export interface GateInput {
	readonly text: string;
	readonly history: readonly ConversationMessage[];
}

/** A reason to deliver, or undefined when the model should decide. */
export function mustDeliver(input: GateInput): GateBypass | undefined {
	const last = input.history.at(-1);

	if (!last?.fromAgent) return undefined;

	// An answer to Eryn's own question is always for Eryn, however short.
	if (/\?\s*$/.test(last.text)) return "eryn_asked";

	// A correction is a direct reply, even without Eryn's name.
	if (/\b(not|wrong|meant|instead|missed|other account|actually)\b/i.test(input.text)) return "correction";

	// A continuation of Eryn's last statement.
	if (/\b(what about|same for|make it|go ahead|and the)\b/i.test(input.text)) return "follow_up";

	// A request Eryn can act on. This deliberately covers the fast-path
	// vocabulary too, so a simple tool request is never silenced.
	if (/\b(calendar|schedule|book|add|remember|note that|remind|summari[sz]e|check|send|move)\b/i.test(input.text)) {
		return "request";
	}

	return undefined;
}