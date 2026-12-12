/**
 * Workers AI clients for the two System One models.
 *
 * Clef answers typed questions about a message; Clairic extracts the arguments
 * of the tool Clef chose. Both return data rather than prose, so a result can
 * be checked against its schema before anything acts on it.
 *
 * A model can be swapped for an evaluation run by handing in a different
 * {@link ModelRunner}. That is the only seam between production and the eval
 * harness, and it keeps the prompts and parsers identical in both.
 */

import { Schema } from "effect";

import { optional } from "../config.ts";
import { toJsonObject } from "../json.ts";

export const DEFAULT_DECISION_MODEL = "@cf/cloudflare/clef";

export const DEFAULT_EXTRACTION_MODEL = "@cf/cloudflare/clairic";

/** One request to a decision or extraction model. */
export interface ModelRequest {
	readonly model: string;
	readonly state: string;
	readonly questions?: Readonly<Record<string, ClefQuestion>>;
	readonly reference_date?: string;
	readonly fields?: Readonly<Record<string, ExtractionField>>;
}

/** Run one model. The eval harness replaces this with the CLI. */
export type ModelRunner = (model: string, input: ModelRequest) => Promise<Schema.Json>;

/** A runner that calls the deployment's Workers AI binding. */
export function workersAi(env: Env): ModelRunner {
	// SAFETY: the binding is the platform's `Ai` object. Its per-model overloads
	// cannot name a model id that is only known at runtime, so the values go
	// through `never` to reach the one generic run method.
	const ai = env.AI;

	return async (model, input) => {
		const output = await ai.run(model as never, input as never);

		return asJson(output);
	};
}

/** Narrow a platform value that is known to be JSON. */
function asJson(value: unknown): Schema.Json {
	// SAFETY: both System One models answer with JSON; the non-streaming call
	// only ever resolves the object branch of the binding's return type.
	return value as Schema.Json;
}

/** The model selector a request repeats in its body. */
export function selector(model: string): string {
	return model.slice(model.lastIndexOf("/") + 1);
}

export function decisionModel(env: Env): string {
	return optional(env, "ERYN_CLEF_MODEL") ?? DEFAULT_DECISION_MODEL;
}

export function extractionModel(env: Env): string {
	return optional(env, "ERYN_CLAIRIC_MODEL") ?? DEFAULT_EXTRACTION_MODEL;
}

/** One binary question. The answer is a probability that the answer is yes. */
export interface NoulQuestion {
	readonly type: "noul";
	readonly instructions: string;
}

/** One unordered choice. */
export interface ChoiceQuestion {
	readonly type: "choice";
	readonly instructions: string;
	readonly criteria: Readonly<Record<string, string>>;
}

export type ClefQuestion = NoulQuestion | ChoiceQuestion;

/** A choice answer as Clef returns it. */
export interface ChoiceAnswer {
	readonly option: string;
	readonly confidence: number;
	readonly probabilities: Readonly<Record<string, number>>;
}

const NoulAnswerSchema = Schema.Struct({
	type: Schema.Literals(["noul"]),
	noul: Schema.Finite,
});

const ChoiceAnswerSchema = Schema.Struct({
	type: Schema.Literals(["choice"]),
	choice: Schema.String,
	confidence: Schema.Finite,
	probabilities: Schema.optional(Schema.Record(Schema.String, Schema.Finite)),
});

/**
 * Ask Clef a set of questions.
 *
 * Throws when the response has no answers object at all; a single malformed
 * answer stays undefined so one bad answer does not discard the others.
 */
export async function askClef(
	runner: ModelRunner,
	model: string,
	state: string,
	questions: Readonly<Record<string, ClefQuestion>>,
): Promise<Schema.JsonObject> {
	const output = await runner(model, { model: selector(model), state, questions });
	const body = toJsonObject(output);
	const answers = body ? toJsonObject(body.answers) : undefined;

	if (!answers) throw new Error("Clef returned no answers.");

	return answers;
}

/** The probability of yes from a noul answer. */
export function noulProbability(answer: Schema.Json | undefined): number | undefined {
	const decoded = Schema.decodeUnknownOption(NoulAnswerSchema)(answer);

	return decoded._tag === "Some" ? Math.min(1, Math.max(0, decoded.value.noul)) : undefined;
}

/** A normalized choice answer. */
export function choiceAnswer(answer: Schema.Json | undefined): ChoiceAnswer | undefined {
	const decoded = Schema.decodeUnknownOption(ChoiceAnswerSchema)(answer);

	if (decoded._tag === "None") return undefined;

	return {
		option: decoded.value.choice,
		confidence: Math.min(1, Math.max(0, decoded.value.confidence)),
		probabilities: decoded.value.probabilities ?? {},
	};
}

/** One field Clairic should extract. */
export interface ExtractionField {
	readonly type: "text" | "date" | "datetime" | "number" | "list";
	readonly instructions: string;
	readonly items?: "text";
	readonly decimals?: number;
}

/** The values extracted for a tool, and the weakest field's confidence. */
export interface Extraction {
	readonly values: Readonly<Record<string, Schema.Json>>;
	readonly confidence: number;
	readonly truncated: boolean;
}

const ExtractedFieldSchema = Schema.Struct({
	value: Schema.Json,
	confidence: Schema.optional(Schema.Finite),
});

/**
 * Extract every field from one state.
 *
 * Confidence is the minimum over the required fields: one uncertain required
 * value is enough to send the message back to the full agent.
 */
export async function extractFields(
	runner: ModelRunner,
	model: string,
	state: string,
	fields: Readonly<Record<string, ExtractionField>>,
	referenceDate: string,
	required: readonly string[],
): Promise<Extraction> {
	const output = await runner(model, {
		model: selector(model),
		state,
		reference_date: referenceDate,
		fields,
	});
	const body = toJsonObject(output);
	const answers = body ? toJsonObject(body.answers) : undefined;

	if (!answers) throw new Error("Clairic returned no answers.");
	const values: Record<string, Schema.Json> = {};
	let confidence = 1;

	for (const name of Object.keys(fields)) {
		const decoded = Schema.decodeUnknownOption(ExtractedFieldSchema)(answers[name]);
		const field = decoded._tag === "Some" ? decoded.value : undefined;
		const fieldConfidence = typeof field?.confidence === "number" ? field.confidence : 0;

		values[name] = field?.value ?? null;

		// Optional values often come back null with no confidence. Only a
		// required argument decides whether this extraction is safe to run.
		if (required.includes(name)) confidence = Math.min(confidence, Math.min(1, Math.max(0, fieldConfidence)));
	}

	return { values, confidence, truncated: body?.truncated === true };
}

/**
 * Give a model call a deadline.
 *
 * These calls sit in front of a reply, so a slow model must not hold the
 * message. The fallback is always the safe path: deliver to the agent.
 */
export async function within<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<T>((resolve) => {
		timer = setTimeout(() => resolve(fallback), ms);
	});

	try {
		return await Promise.race([work, timeout]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}