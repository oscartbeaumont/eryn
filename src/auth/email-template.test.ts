import assert from "node:assert/strict";
import { test } from "node:test";

import { loginEmail } from "./email-template.ts";

test("the login email carries the code, the expiry and an absolute logo", () => {
	const email = loginEmail({ to: "ada@example.com", code: "123456", origin: "https://mail.example.com/" });

	assert.equal(email.subject, "Your Eryn login code: 123456");
	assert.match(email.text, /Your Eryn login code is 123456\./);
	assert.match(email.text, /expires in 10 minutes/);
	assert.match(email.html, /<img src="https:\/\/mail\.example\.com\/brand\/icon-128\.png"/);
	assert.match(email.html, /123456/);
	assert.doesNotMatch(email.html, /mail\.example\.com\/\//);
});

test("the recipient is escaped where it enters the HTML body", () => {
	const email = loginEmail({
		to: 'ada"<b>@example.com',
		code: "000000",
		origin: "https://example.com",
	});

	assert.doesNotMatch(email.html, /<b>@example\.com/);
	assert.match(email.html, /ada&quot;&lt;b&gt;@example\.com/);
});

test("without an origin the default deployment address is used", () => {
	const email = loginEmail({ to: "ada@example.com", code: "123456" });

	assert.match(email.html, /src="https:\/\/eryn\.otbeaumont\.me\/brand\/icon-128\.png"/);
});
