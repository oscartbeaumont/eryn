/**
 * The fast-path decision: can one fixed tool handle this message?
 *
 * Clef picks a tool, or none. Clairic then extracts that tool's arguments. The
 * caller executes only when both agree with high confidence and the arguments
 * survive validation; anything else goes to the full agent.
 */

import type { Schema } from "effect";

import { log } from "../config.ts";
import { describeError } from "../errors.ts";
import type { ConversationMessage } from "./reply.ts";
import type { FastTool } from "./catalogue.ts";
import { askClef, choiceAnswer, extractFields, within } from "./models.ts";
import type { ClefQuestion, Extraction, ModelRunner } from "./models.ts";
import { describeLocalTime, localTime } from "./time.ts";

export interface RouteInput {
	readonly conversation: string;
	readonly provider: string;
	readonly author: string;
	readonly text: string;
	readonly history: readonly ConversationMessage[];
	readonly now: number;
	readonly timeZone: string;
}

export interface RouteDecision {
	readonly tool: string;
	readonly confidence: number;
	readonly probabilities: Readonly<Record<string, number>>;
	readonly failed?: boolean;
}

/** The extracted arguments, with the weakest field's confidence. */
export interface Arguments {
	readonly values: Readonly<Record<string, Schema.Json>>;
	readonly confidence: number;
	readonly truncated: boolean;
	readonly failed?: boolean;
}

export function routeQuestions(tools: readonly FastTool[]) {
	const entries: Array<readonly [string, string]> = [
		[
			"none",
			"Use this for anything that needs a normal reply, conversation, reasoning, a clarification, more than one action, or a tool that is not listed.",
		],
		...tools.map((tool): readonly [string, string] => [tool.name, tool.description]),
	];
	const criteria = Object.fromEntries(entries);

	return {
		tool: {
			type: "choice",
			instructions:
				"Choose the one tool that can complete the new message by itself. Choose a tool only when the message is an explicit request for that action and every required value is stated or unambiguous. Choose none when a required value is missing, a date or time is ambiguous, the request is recurring or all-day, or more than one action is needed.",
			criteria,
		} satisfies ClefQuestion,
	};
}

function context(input: RouteInput): string {
	const lines = [
		"Conversation: " + input.conversation + " (" + input.provider + ").",
		describeLocalTime(input.now, input.timeZone),
		"",
	];

	if (input.history.length > 0) {
		lines.push("Recent messages, oldest first:");

		for (const message of input.history) {
			lines.push((message.fromAgent ? "Eryn" : message.author) + ": " + message.text);
		}

		lines.push("");
	}

	lines.push("New message from " + input.author + ":", input.text);

	return lines.join("\n");
}

export function renderRouteState(input: RouteInput, tools: readonly FastTool[]): string {
	const lines = [context(input), "", "Tools:"];

	for (const tool of tools) {
		lines.push("- " + tool.name + ": " + tool.description);
		if (tool.required.length > 0) lines.push("  required arguments: " + tool.required.join(", "));
	}

	return lines.join("\n");
}

export function renderExtractionState(input: RouteInput, tool: FastTool): string {
	return [
		context(input),
		"",
		"Extract the arguments for " + tool.name + " from the new message.",
		"Use only values stated or directly implied by the message. Do not invent a missing value.",
	].join("\n");
}

/** Choose a tool, or none. A failure is none. */
export async function chooseTool(
	runner: ModelRunner,
	model: string,
	input: RouteInput,
	tools: readonly FastTool[],
	threshold: number,
): Promise<RouteDecision> {
	try {
		const answers = await askClef(runner, model, renderRouteState(input, tools), routeQuestions(tools));
		const answer = choiceAnswer(answers.tool);

		if (!answer) {
			log("decide", "the fast router returned no usable choice");

			return { tool: "none", confidence: 0, probabilities: {}, failed: true };
		}

		return {
			tool: answer.option,
			confidence: answer.confidence,
			probabilities: answer.probabilities,
		};
	} catch (error) {
		log("decide", "the fast router failed: " + describeError(error));

		return { tool: "none", confidence: 0, probabilities: {}, failed: true };
	}
}

/** Extract the chosen tool's arguments. A failure is marked. */
export async function extractArguments(
	runner: ModelRunner,
	model: string,
	input: RouteInput,
	tool: FastTool,
): Promise<Arguments> {
	try {
		const extraction = await extractFields(
			runner,
			model,
			renderExtractionState(input, tool),
			tool.fields,
			localTime(input.now, input.timeZone).date,
			tool.required,
		);

		return extraction;
	} catch (error) {
		log("decide", "argument extraction failed: " + describeError(error));

		return { values: {}, confidence: 0, truncated: false, failed: true };
	}
}

/** Whether every required field came back non-null. */
export function requiredPresent(tool: FastTool, extraction: Extraction): boolean {
	return tool.required.every((name) => {
		const value = extraction.values[name];

		return value !== null && value !== undefined && value !== "";
	});
}

/** The whole fast-path decision, each half with its own deadline. */
export async function routeFast(
	runner: ModelRunner,
	decision: string,
	extraction: string,
	input: RouteInput,
	tools: readonly FastTool[],
	threshold: number,
	deadlineMs = 3_000,
): Promise<{ readonly route: RouteDecision; readonly tool?: FastTool; readonly args?: Arguments }> {
	const route = await within(chooseTool(runner, decision, input, tools, threshold), deadlineMs, {
		tool: "none",
		confidence: 0,
		probabilities: {},
		failed: true,
	});

	if (route.tool === "none" || route.confidence < threshold) return { route };
	const tool = tools.find((entry) => entry.name === route.tool);

	if (!tool) return { route: { ...route, tool: "none", failed: true } };

	const rejection = tool.reject?.(input.text);

	if (rejection) return { route: { ...route, tool: "none", failed: true }, tool };

	const args = await within(extractArguments(runner, extraction, input, tool), deadlineMs, {
		values: {},
		confidence: 0,
		truncated: false,
		failed: true,
	});

	return { route, tool, args };
}