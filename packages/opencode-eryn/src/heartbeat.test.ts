import assert from "node:assert/strict";
import { test } from "node:test";

import { HeartbeatMonitor } from "./heartbeat.ts";

function fakeClock() {
	let current = 0;
	return {
		now: () => current,
		advance: (ms: number) => {
			current += ms;
		},
	};
}

test("a healthy connection keeps pinging", () => {
	const clock = fakeClock();
	const heartbeat = new HeartbeatMonitor(25_000, clock.now);
	clock.advance(25_000);
	assert.equal(heartbeat.check(), "ping");
	heartbeat.pong();
	clock.advance(25_000);
	assert.equal(heartbeat.check(), "ping");
	heartbeat.pong();
	clock.advance(25_000);
	assert.equal(heartbeat.check(), "ping");
});

test("two missed pongs are dead", () => {
	const clock = fakeClock();
	const heartbeat = new HeartbeatMonitor(25_000, clock.now);
	clock.advance(25_000);
	assert.equal(heartbeat.check(), "ping");
	clock.advance(24_000);
	assert.equal(heartbeat.check(), "ping");
	clock.advance(1_000);
	assert.equal(heartbeat.check(), "dead");
});

test("a pong after a gap revives the connection", () => {
	const clock = fakeClock();
	const heartbeat = new HeartbeatMonitor(25_000, clock.now);
	clock.advance(49_000);
	assert.equal(heartbeat.check(), "ping");
	heartbeat.pong();
	clock.advance(25_000);
	assert.equal(heartbeat.check(), "ping");
});
