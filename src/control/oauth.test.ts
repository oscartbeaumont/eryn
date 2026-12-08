import assert from "node:assert/strict";
import { test } from "node:test";

import { readSignedState, signState } from "../auth/state.ts";

const SECRET = "a-test-signing-secret";

test("a guild state round-trips through its signature", async () => {
	const state = {
		purpose: "guild" as const,
		serverId: "srv_1",
		userId: "usr_1",
		expiresAt: Date.now() + 60_000,
	};

	assert.deepEqual(await readSignedState(await signState(state, SECRET), SECRET), state);
});

test("an identify state round-trips without a server", async () => {
	const state = { purpose: "identify" as const, userId: "usr_1", expiresAt: Date.now() + 60_000 };

	assert.deepEqual(await readSignedState(await signState(state, SECRET), SECRET), state);
});

test("a state signed with another secret is refused", async () => {
	const state = { purpose: "identify" as const, userId: "usr_1", expiresAt: Date.now() + 60_000 };
	const token = await signState(state, "another-secret");

	assert.equal(await readSignedState(token, SECRET), undefined);
});

test("a malformed, expired, or unknown state is refused", async () => {
	assert.equal(await readSignedState("not-a-token", SECRET), undefined);
	assert.equal(await readSignedState(null, SECRET), undefined);

	const expired = { purpose: "identify" as const, userId: "usr_1", expiresAt: Date.now() - 1 };

	assert.equal(await readSignedState(await signState(expired, SECRET), SECRET), undefined);

	// SAFETY: the payload is signed below, so this is exactly what a crafted
	// state would look like if it somehow carried a purpose Eryn never issued.
	const unknown = { purpose: "forged", userId: "usr_1", expiresAt: Date.now() + 60_000 } as never;

	assert.equal(await readSignedState(await signState(unknown, SECRET), SECRET), undefined);
});
