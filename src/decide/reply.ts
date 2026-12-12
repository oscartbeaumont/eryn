/**
 * The decision model's answer to "should Eryn reply?".
 *
 * This is the gate in front of an unaddressed message in a group conversation.
 * It is deliberately conservative: any failure, timeout, or missing answer is
 * treated as "reply", which is exactly what Eryn did before the gate existed.
 */

import { log } from "../config.ts";
import { describeError } from "../errors.ts";
import { askClef, choiceAnswer, noulProbability, within } from "./models.ts";
import type { ClefQuestion, ModelRunner } from "./models.ts";
import { describeLocalTime } from "./time.ts";
import type { Mutable } from "../mutable.ts";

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
			"Eryn is a participant in this conversation, but the people here also talk to each other. Answer yes when a reasonable person would expect Eryn specifically to reply: the message asks Eryn something, answers or corrects Eryn, continues or clarifies a task Eryn is doing, or clearly requests an action from Eryn. Answer no when the message is between other people, thanks or acknowledges something, or is ambient chatter that Eryn should not interrupt.",
	},
	intent: {
		type: "choice",
		instructions: "Classify what the new message is doing in the conversation.",
		criteria: {
			question_for_eryn: "A question whose answer is meant for Eryn, including a follow-up to something Eryn said.",
			task_for_eryn: "An instruction or request for Eryn to do something.",
			follow_up: "A correction, clarification, addition, or continuation of work Eryn is doing.",
			human_conversation: "People talking to each other; Eryn is not expected to answer.",
			acknowledgement: "A thanks, reaction, or short acknowledgement of something Eryn or someone else did.",
			ambient: "A side conversation, joke, link, or status update not directed at Eryn.",
		},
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
		"Conversation: " + input.conversation + " (" + input.provider + ").",
		describeLocalTime(input.now, input.timeZone),
		"",
	];

	if (input.history.length > 0) {
		lines.push("Recent messages, oldest first:");

		for (const message of input.history) {
			lines.push("[" + clock(message.at, input.timeZone) + "] " + (message.fromAgent ? "Eryn" : message.author) + ": " + message.text);
		}

		lines.push("");
	}

	lines.push(
		"New message, not addressed to Eryn:",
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

		const intent = choiceAnswer(answers.intent)?.option;
		const decision: Mutable<ReplyDecision> = { reply: probability >= threshold, probability };

		if (intent) decision.intent = intent;

		return decision;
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