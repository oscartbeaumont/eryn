import assert from "node:assert/strict";
import { test } from "node:test";

import { byteLength, describeMethods, jsonSafe, resolveMethod, truncateText } from "./methods.ts";
import type { JsonValue } from "./object.ts";

const context = {
	app: { version: "0.0.1" },
	credential: { activate: () => undefined },
	hook: { register: () => undefined },
	session: {
		create: (input?: unknown) => ({ created: input }),
		messages: () => ["hello"],
		hook: { register: () => undefined },
	},
	tool: { list: () => [], deep: { nope: () => undefined } },
};

test("describe lists callable paths and hides hooks and credentials", () => {
	assert.deepEqual(describeMethods(context), ["session.create", "session.messages", "tool.list"]);
});

test("resolve accepts only allowlisted paths", () => {
	assert.equal(resolveMethod(context, "session.create")?.path, "session.create");
	assert.equal(resolveMethod(context, "tool.list")?.path, "tool.list");
	assert.equal(resolveMethod(context, "credential.activate"), undefined);
	assert.equal(resolveMethod(context, "hook.register"), undefined);
	assert.equal(resolveMethod(context, "session.hook"), undefined);
	assert.equal(resolveMethod(context, "tool.deep.nope"), undefined);
	assert.equal(resolveMethod(context, "session.missing"), undefined);
	assert.equal(resolveMethod(context, ""), undefined);
});

test("a resolved method is bound to its domain", async () => {
	const result = await resolveMethod(context, "session.create")?.call({ hello: true });
	assert.deepEqual(result, { created: { hello: true } });
	assert.deepEqual(await resolveMethod(context, "session.messages")?.call(), ["hello"]);
});

test("results are JSON-safe and bounded", () => {
	assert.deepEqual(jsonSafe({ a: 1 }), { a: 1 });
	assert.deepEqual(jsonSafe(undefined), undefined);
	const circular: { [key: string]: JsonValue } = {};
	circular.self = circular;
	assert.equal((jsonSafe(circular) as { error: string }).error.startsWith("the result is not JSON-serialisable"), true);

	const huge = { text: "y".repeat(300_000) };
	const cut = jsonSafe(huge) as { truncated: boolean; bytes: number; preview: string };
	assert.equal(cut.truncated, true);
	assert.ok(byteLength(cut.preview) <= 256 * 1024);
	assert.ok(cut.bytes > 256 * 1024);
});

test("truncateText never splits past the byte budget", () => {
	assert.equal(truncateText("short", 100), "short");
	const cut = truncateText("\u00e9".repeat(1000), 100);
	assert.ok(byteLength(cut) <= 100);
});
