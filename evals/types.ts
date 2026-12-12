/** The frozen examples the decision-model evaluation runs against. */

export interface ReplyHistory {
	readonly author: string;
	readonly text: string;
	/** How long before the new message this was sent. */
	readonly minutesAgo: number;
	readonly fromAgent?: boolean;
}

export interface ReplyFixture {
	readonly id: string;
	readonly conversation: string;
	readonly provider: "discord" | "imessage";
	readonly author: string;
	readonly text: string;
	/** ISO 8601 with an offset, so the local day is unambiguous. */
	readonly now: string;
	readonly timeZone: string;
	readonly history: readonly ReplyHistory[];
	readonly expected: "reply" | "silent";
	/** The rubric line this example is testing. */
	readonly why: string;
}

export interface FastExpected {
	readonly start?: string;
	readonly durationMinutes?: number;
	readonly attendees?: readonly string[];
	readonly titleIncludes?: readonly string[];
	readonly rangeStart?: string;
	readonly rangeEnd?: string;
	readonly noteIncludes?: readonly string[];
}

export interface FastFixture {
	readonly id: string;
	readonly text: string;
	readonly author?: string;
	readonly now: string;
	readonly timeZone: string;
	readonly history?: readonly ReplyHistory[];
	/** A tool name, or "none" when the full agent should handle it. */
	readonly expectedTool: string;
	readonly expected?: FastExpected;
	readonly why: string;
}