import assert from "node:assert/strict";
import { test } from "node:test";

import { BotError } from "../errors.ts";
import { client, refusal } from "./rpc.ts";

interface Calls {
	readonly calls: Array<{ deploy: string | undefined; origin: string | undefined; method: string; args: readonly unknown[] }>;
}

/** A stub whose one RPC method records the call and answers with `answer`. */
function stub(answer: (method: string) => unknown): DurableObjectStub & Calls {
	const calls: Calls["calls"] = [];
	const fake = {
		calls,
		invoke: async (call: { deploy: string | undefined; origin: string | undefined }, method: string, args: readonly unknown[]) => {
			calls.push({ ...call, method, args });

			return answer(method);
		},
	};

	return fake as unknown as DurableObjectStub & Calls;
}

test("a client forwards each method, its arguments, the deploy and the origin", async () => {
	const remote = stub(() => "pong");
	const api = client<never>(remote, "v2", "https://eryn.test/") as unknown as { ping(a: number, b: string): Promise<string> };

	assert.equal(await api.ping(1, "x"), "pong");
	assert.deepEqual(remote.calls, [{ deploy: "v2", origin: "https://eryn.test", method: "ping", args: [1, "x"] }]);
});

test("a client is not a promise, so awaiting it does not call the object", async () => {
	const remote = stub(() => undefined);
	const api = client<never>(remote, undefined);

	assert.equal(await api, api);
	assert.equal(remote.calls.length, 0);
});

test("a refusal crosses RPC as a refusal, and a failure stays a failure", async () => {
	const remote = stub((method) => {
		throw method === "refuse" ? refusal("No.", undefined) : new Error("boom");
	});
	const api = client<never>(remote, undefined) as unknown as { refuse(): Promise<void>; fail(): Promise<void> };

	await assert.rejects(api.refuse(), (error) => error instanceof BotError && error.message === "No.");
	await assert.rejects(api.fail(), (error) => !(error instanceof BotError) && error instanceof Error && error.message === "boom");
});
