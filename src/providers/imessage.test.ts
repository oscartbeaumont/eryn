import assert from "node:assert/strict";
import { test } from "node:test";

import { parseWebhook, sameNumber } from "./imessage.ts";

test("a direct SendBlue message becomes an inbound message on the sender's number", () => {
	const message = parseWebhook({ content: "hi", from_number: "+15550104477", message_handle: "m1" });

	assert.equal(message?.id, "m1");
	assert.equal(message?.channel, "+15550104477");
	assert.equal(message?.provider, "imessage");
	assert.equal(message?.text, "hi");
});

test("a group message keeps its group endpoint and its media", () => {
	const message = parseWebhook({
		content: "",
		from_number: "+15550104477",
		group_id: "iMessage;+;chat1",
		media_url: "https://example.com/a.png",
	});

	assert.equal(message?.channel, "group:iMessage;+;chat1");
	assert.deepEqual(message?.attachments, [{ url: "https://example.com/a.png" }]);
});

test("an echo of Eryn's own send or an empty message is not inbound", () => {
	assert.equal(parseWebhook({ content: "hi", from_number: "+1", is_outbound: true }), undefined);
	assert.equal(parseWebhook({ from_number: "+15550104477" }), undefined);
	assert.equal(parseWebhook(undefined), undefined);
});

test("numbers match across formatting but not across subscribers", () => {
	assert.equal(sameNumber("+1 555 010 4477", "5550104477"), true);
	assert.equal(sameNumber("+15550104477", "+15550104478"), false);
	assert.equal(sameNumber("123", "123"), false);
});