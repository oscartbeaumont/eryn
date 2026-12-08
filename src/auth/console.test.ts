import assert from "node:assert/strict";
import test from "node:test";

import { CONSOLE_ORIGIN, consoleLoginAttempt, safeVerificationUrl } from "./console.ts";

test("a device login attempt is unguessable and URL-safe", () => {
	const attempt = consoleLoginAttempt();

	assert.match(attempt, /^[A-Za-z0-9_-]{32}$/);
	assert.notEqual(attempt, consoleLoginAttempt());
});

test("a verification URL must stay on Console", () => {
	assert.equal(
		safeVerificationUrl(CONSOLE_ORIGIN + "/device?user_code=ABCD"),
		CONSOLE_ORIGIN + "/device?user_code=ABCD",
	);
	assert.equal(
		safeVerificationUrl("/console/device?user_code=ABCD"),
		CONSOLE_ORIGIN + "/device?user_code=ABCD",
	);
	assert.equal(safeVerificationUrl("https://example.com/console/device"), undefined);
	assert.equal(safeVerificationUrl("http://opencode.ai/console/device"), undefined);
	assert.equal(safeVerificationUrl("not a url"), undefined);
});
