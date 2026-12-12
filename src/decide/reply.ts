/**
 * The decision model's answer to "should Eryn reply?".
 *
 * This is the gate in front of an unaddressed message in a group conversation.
 * It is deliberately conservative: any failure, timeout, or missing answer is
 * treated as "reply", which is exactly what Eryn did before the gate existed.
 */

import { log } from "../config.ts";
import { describeError } from "../errors.ts";
import { askClef, noulProbability, within } from "./models.ts";
import type { ClefQuestion, ModelRunner } from "./models.ts";
import { describeLocalTime } from "./time.ts";

/** One message the model may use as context. */
export interface ConversationMessage {
	readonly author: string;
	readonly text: string;
	/** Milliseconds since the epoch. */
	readonly at: number;
	/** Whether Eryn sent it. */
	readonly fromAgent: boolean;
}

export interface ReplyInput {
	readonly conversation: string;
	readonly provider: string;
	readonly author: string;
	readonly text: string;
	readonly history: readonly ConversationMessage[];
	readonly now: number;
	readonly timeZone: string;
}

export interface ReplyDecision {
	/** Whether the message should reach the agent. */
	readonly reply: boolean;
	/** Probability of yes, when the model answered. */
	readonly probability?: number;
	/** A coarse classification used for evaluation and analytics. */
	readonly intent?: string;
	/** Whether the model failed or answered in an unusable shape. */
	readonly failed?: boolean;
}

const REPLY_QUESTIONS = {
	reply: {
		type: "noul",
		instructions:
			"Eryn is an active participant in this conversation, but the people here also talk to each other. Eryn does not need to be named. Answer yes when Eryn is the natural person to respond: the message asks for something Eryn can do, answers or corrects Eryn, continues or clarifies a task Eryn is doing, or is a short confirmation of something Eryn proposed. The previous message often tells you which: a short \"yes\", a name, a time, or a correction after Eryn spoke is usually for Eryn. Answer no when the message is clearly between other people, is a reaction or thanks with no new information, or is ambient chatter that Eryn should not interrupt.",
	},
} satisfies Readonly<Record<string, ClefQuestion>>;

function clock(at: number, timeZone: string): string {
	return new Intl.DateTimeFormat("en-GB", {
		timeZone,
		weekday: "short",
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	}).format(new Date(at));
}

/** The state the gate reads: who is here, what was just said, and what is new. */
export function renderReplyState(input: ReplyInput): string {
	const lines = [
		"Eryn is an active participant in this conversation.",
		"Conversation: " + input.conversation + " (" + input.provider + ").",
		describeLocalTime(input.now, input.timeZone),
		"",
	];

	if (input.history.length > 0) {
		lines.push("Recent messages, oldest first:");

		for (const message of input.history) {
			lines.push("[" + clock(message.at, input.timeZone) + "] " + (message.fromAgent ? "Eryn" : message.author) + ": " + message.text);
		}

		const last = input.history.at(-1);

		if (last) lines.push("", "The last message was from " + (last.fromAgent ? "Eryn" : last.author) + ".");
		lines.push("");
	}

	lines.push(
		"New message:",
		"[" + clock(input.now, input.timeZone) + "] " + input.author + ": " + input.text,
	);

	return lines.join("\n");
}

/** Ask the gate. Every failure resolves to "reply". */
export async function decideReply(
	runner: ModelRunner,
	model: string,
	input: ReplyInput,
	threshold: number,
): Promise<ReplyDecision> {
	const state = renderReplyState(input);

	try {
		const answers = await askClef(runner, model, state, REPLY_QUESTIONS);
		const probability = noulProbability(answers.reply);

		if (probability === undefined) {
			log("decide", "the reply gate returned no usable answer");

			return { reply: true, failed: true };
		}

		return { reply: probability >= threshold, probability };
	} catch (error) {
		log("decide", "the reply gate failed open: " + describeError(error));

		return { reply: true, failed: true };
	}
}

/** Run the gate with a deadline. */
export async function shouldReply(
	runner: ModelRunner,
	model: string,
	input: ReplyInput,
	threshold: number,
	deadlineMs = 2_500,
): Promise<ReplyDecision> {
	return await within(decideReply(runner, model, input, threshold), deadlineMs, { reply: true, failed: true });
}