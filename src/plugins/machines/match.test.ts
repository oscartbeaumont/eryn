/**
 * Picking the right machine matters: a prompt sent to the wrong computer may
 * read the wrong files, so an ambiguous name is an error, not a guess.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import type { MachineView } from "./client.ts";
import { matchMachine } from "./match.ts";

const machines: readonly MachineView[] = [
	{ id: "machine-1", name: "MacBook", online: true },
	{ id: "machine-2", name: "Studio", online: false, lastSeenAt: 0 },
];

test("an exact id wins even when a name looks similar", () => {
	const result = matchMachine([...machines, { id: "machine-3", name: "machine-1", online: true }], "machine-1");

	assert.equal(result.ok, true);
	if (result.ok) assert.equal(result.machine.id, "machine-1");
});

test("a name matches case-insensitively and ignores surrounding spaces", () => {
	const result = matchMachine(machines, "  macbook ");

	assert.equal(result.ok, true);
	if (result.ok) assert.equal(result.machine.id, "machine-1");
});

test("an ambiguous name is refused and lists every candidate", () => {
	const result = matchMachine(
		[
			{ id: "machine-1", name: "Mac", online: true },
			{ id: "machine-2", name: "mac", online: false },
		],
		"MAC",
	);

	assert.equal(result.ok, false);
	if (!result.ok) {
		assert.match(result.error, /More than one machine/);
		assert.match(result.error, /machine-1/);
		assert.match(result.error, /machine-2/);
	}
});

test("an unknown name lists the machines that are paired", () => {
	const result = matchMachine(machines, "Desktop");

	assert.equal(result.ok, false);
	if (!result.ok) {
		assert.match(result.error, /No machine matches "Desktop"/);
		assert.match(result.error, /MacBook/);
		assert.match(result.error, /Studio/);
	}
});

test("an empty name explains what to do", () => {
	const result = matchMachine(machines, "   ");

	assert.equal(result.ok, false);
	if (!result.ok) assert.match(result.error, /machine_list/);
});

test("no paired machines is its own message", () => {
	const result = matchMachine([], "MacBook");

	assert.equal(result.ok, false);
	if (!result.ok) assert.match(result.error, /No machines are paired/);
});
