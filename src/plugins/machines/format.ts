/**
 * How machine state and job results reach the model.
 *
 * The object stores data; the model reads sentences. Everything here is a pure
 * formatting function so the wording can be tested without a Durable Object,
 * and so a job's result is rendered the same whether it arrived from
 * `machine_run` or a later `machine_job` call.
 */

import type { Schema } from "effect";

import type { JobStatus, JobView, MachineView } from "./client.ts";

/** Whether a status means the job will never change again. */
export function isFinished(status: JobStatus): boolean {
	return status === "done" || status === "failed" || status === "cancelled";
}

function count(value: number, noun: string): string {
	return value + " " + noun + (value === 1 ? "" : "s");
}

/** A timestamp as the short phrase a person would say. */
export function relativeTime(at: number | undefined, now: number): string {
	if (at === undefined || !Number.isFinite(at)) return "never";

	const seconds = Math.max(0, Math.round((now - at) / 1000));

	if (seconds < 10) return "just now";
	if (seconds < 60) return count(seconds, "second") + " ago";

	const minutes = Math.floor(seconds / 60);

	if (minutes < 60) return count(minutes, "minute") + " ago";

	const hours = Math.floor(minutes / 60);

	if (hours < 24) return count(hours, "hour") + " ago";

	const days = Math.floor(hours / 24);

	if (days < 30) return count(days, "day") + " ago";

	return new Date(at).toISOString().slice(0, 10);
}

/** The speaker's machines as a list the model can read and match names from. */
export function formatMachineList(machines: readonly MachineView[], now: number): string {
	if (machines.length === 0) {
		return "No machines are paired with your account yet. Pair one from the machines page in the console.";
	}

	const lines = machines.map((machine) => {
		const state = machine.online
			? "online"
			: "offline, last seen " + relativeTime(machine.lastSeenAt, now);
		const directories =
			machine.directories && machine.directories.length > 0
				? "directories: " + machine.directories.join(", ")
				: "no directories reported";
		const queued = machine.queued ?? 0;
		const waiting = queued > 0 ? ", " + count(queued, "queued job") : "";

		return "- " + machine.name + " (" + machine.id + "): " + state + "; " + directories + waiting;
	});

	return count(machines.length, "machine") + " paired:\n" + lines.join("\n");
}

function isRecord(value: unknown): value is Schema.JsonObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatValue(value: unknown): string {
	if (value === undefined) return "(no result)";
	if (typeof value === "string") return value;

	try {
		return JSON.stringify(value, null, 2) ?? String(value);
	} catch {
		return String(value);
	}
}

/** A `run` result: the assistant's text, or why there is none. */
function formatRunResult(value: unknown): string {
	if (!isRecord(value)) return formatValue(value);

	const text = typeof value.text === "string" ? value.text.trim() : "";

	if (value.status === "failed") {
		const error = typeof value.error === "string" ? value.error : "";

		return "The run failed" + (error ? ": " + error : ".");
	}

	if (text) return text;

	const sessionID = typeof value.sessionID === "string" ? value.sessionID : "";

	if (value.status === "started") {
		return sessionID
			? "The run started in session " + sessionID + " and is still going."
			: "The run started and is still going.";
	}

	return sessionID
		? "The run finished without a reply in session " + sessionID + "."
		: "The run finished without a reply.";
}

/** A `describe` result: what methods `machine_api` accepts, and where it runs. */
export function formatDescription(value: unknown): string {
	if (!isRecord(value)) return formatValue(value);

	const lines: string[] = [];

	if (typeof value.directory === "string") lines.push("Directory: " + value.directory);

	const methods = Array.isArray(value.methods)
		? value.methods.filter((method): method is string => typeof method === "string")
		: [];

	if (methods.length > 0) lines.push("Methods:", ...methods.map((method) => "- " + method));

	const sessions = Array.isArray(value.sessions) ? value.sessions : [];
	const described = sessions.flatMap((session) => {
		if (!isRecord(session) || typeof session.id !== "string") return [];
		const title = typeof session.title === "string" ? session.title : "";

		return ["- " + session.id + (title ? " — " + title : "")];
	});

	if (described.length > 0) lines.push("Recent sessions:", ...described);

	return lines.length > 0 ? lines.join("\n") : "The machine returned an empty description.";
}

function formatResult(job: JobView): string {
	if (job.op === "run") return formatRunResult(job.result);
	if (job.op === "describe") return formatDescription(job.result);

	return formatValue(job.result);
}

/** One job as status text or its final result. */
export function formatJob(job: JobView): string {
	switch (job.status) {
		case "cancelled":
			return "Job " + job.id + " was cancelled.";
		case "failed":
			return "Job " + job.id + " failed" + (job.error ? ": " + job.error : ".");
		case "done":
			return formatResult(job);
		default:
			return (
				"Job " +
				job.id +
				" is " +
				job.status +
				(job.progress ? ": " + job.progress : " (waiting for the machine).")
			);
	}
}
