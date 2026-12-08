/**
 * A job result is the model's only view of what happened on the machine, so
 * every status has to say something useful rather than print raw JSON.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import type { JobView } from "./client.ts";
import {
	formatDescription,
	formatJob,
	formatMachineList,
	isFinished,
	relativeTime,
} from "./format.ts";

const NOW = Date.parse("2026-05-10T12:00:00Z");

function job(overrides: Partial<JobView>): JobView {
	return { id: "job-1", machineId: "machine-1", op: "run", status: "queued", ...overrides };
}

test("relative time describes seconds through days", () => {
	assert.equal(relativeTime(NOW - 5_000, NOW), "just now");
	assert.equal(relativeTime(NOW - 45_000, NOW), "45 seconds ago");
	assert.equal(relativeTime(NOW - 90_000, NOW), "1 minute ago");
	assert.equal(relativeTime(NOW - 2 * 60 * 60 * 1000, NOW), "2 hours ago");
	assert.equal(relativeTime(NOW - 3 * 24 * 60 * 60 * 1000, NOW), "3 days ago");
	assert.equal(relativeTime(NOW - 40 * 24 * 60 * 60 * 1000, NOW), "2026-03-31");
	assert.equal(relativeTime(undefined, NOW), "never");
});

test("a machine list says state, directories, and queued work", () => {
	const text = formatMachineList(
		[
			{ id: "machine-1", name: "Laptop", online: true, directories: ["/work/a"], queued: 0 },
			{
				id: "machine-2",
				name: "Studio",
				online: false,
				lastSeenAt: NOW - 120_000,
				directories: [],
				queued: 2,
			},
		],
		NOW,
	);

	assert.match(text, /^2 machines paired:/);
	assert.match(text, /Laptop \(machine-1\): online; directories: \/work\/a$/m);
	assert.match(text, /Studio \(machine-2\): offline, last seen 2 minutes ago; no directories reported, 2 queued jobs/);
});

test("no machines says how it reads", () => {
	assert.match(formatMachineList([], NOW), /No machines are paired/);
});

test("a finished run returns the assistant text", () => {
	const text = formatJob(
		job({
			status: "done",
			result: { sessionID: "ses_1", status: "completed", text: "It compiled.\n" },
		}),
	);

	assert.equal(text, "It compiled.");
});

test("a failed run returns the machine's error", () => {
	const text = formatJob(
		job({ status: "done", result: { sessionID: "ses_1", status: "failed", error: "no such agent" } }),
	);

	assert.equal(text, "The run failed: no such agent");
});

test("an api result is JSON for the model to read", () => {
	const text = formatJob(job({ op: "api", status: "done", result: { id: "ses_1", title: "Hello" } }));

	assert.equal(text, '{\n  "id": "ses_1",\n  "title": "Hello"\n}');
});

test("a describe result lists methods and sessions", () => {
	const text = formatDescription({
		directory: "/work/app",
		methods: ["session.create", "session.messages"],
		sessions: [{ id: "ses_1", title: "Fix the build" }],
	});

	assert.match(text, /Directory: \/work\/app/);
	assert.match(text, /- session.create/);
	assert.match(text, /- session.messages/);
	assert.match(text, /- ses_1 — Fix the build/);
});

test("a job that has not finished reports its status and progress", () => {
	const text = formatJob(job({ status: "running", progress: "running tests" }));

	assert.equal(text, "Job job-1 is running: running tests");
	assert.equal(formatJob(job({ status: "queued" })), "Job job-1 is queued (waiting for the machine).");
});

test("a cancelled or failed job says so without a result", () => {
	assert.equal(formatJob(job({ status: "cancelled" })), "Job job-1 was cancelled.");
	assert.equal(formatJob(job({ status: "failed", error: "socket closed" })), "Job job-1 failed: socket closed");
	assert.equal(formatJob(job({ status: "failed" })), "Job job-1 failed.");
});

test("only the last three statuses are finished", () => {
	assert.equal(isFinished("queued"), false);
	assert.equal(isFinished("sent"), false);
	assert.equal(isFinished("running"), false);
	assert.equal(isFinished("done"), true);
	assert.equal(isFinished("failed"), true);
	assert.equal(isFinished("cancelled"), true);
});
