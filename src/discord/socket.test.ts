import assert from "node:assert/strict";
import { test } from "node:test";

import { DiscordSocket } from "./socket.ts";
import type { DiscordMessage, DiscordSocketHandlers } from "./socket.ts";

/** A WebSocket the test drives by hand, standing in for Discord's gateway. */
class FakeSocket {
	static readonly CONNECTING = 0;
	static readonly OPEN = 1;
	static readonly CLOSING = 2;
	static readonly CLOSED = 3;
	static all: FakeSocket[] = [];

	readyState = FakeSocket.CONNECTING;
	readonly sent: { op: number; d: unknown }[] = [];
	closed: { code: number; reason: string } | undefined;
	private readonly listeners = new Map<string, ((event: unknown) => void)[]>();

	readonly url: string;

	constructor(url: string) {
		this.url = url;
		FakeSocket.all.push(this);
	}

	addEventListener(type: string, listener: (event: unknown) => void): void {
		this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
	}

	send(data: string): void {
		this.sent.push(JSON.parse(data) as { op: number; d: unknown });
	}

	close(code: number, reason: string): void {
		this.closed = { code, reason };
		this.readyState = FakeSocket.CLOSED;
	}

	/** Discord opening the connection and saying hello. */
	hello(): void {
		this.readyState = FakeSocket.OPEN;
		this.emit("open", {});
		this.frame({ op: 10, d: { heartbeat_interval: 60_000 } });
	}

	frame(payload: unknown): void {
		this.emit("message", { data: JSON.stringify(payload) });
	}

	private emit(type: string, event: unknown): void {
		for (const listener of this.listeners.get(type) ?? []) listener(event);
	}
}

function handlers(messages: string[]): DiscordSocketHandlers {
	return {
		onMessage: (message: DiscordMessage) => messages.push(message.id),
		onInteraction: () => undefined,
		onGuild: () => undefined,
		onGuildUpdate: () => undefined,
		onThreadCreate: () => undefined,
		onChannelUpdate: () => undefined,
		onChannelDelete: () => undefined,
	};
}

const message = (id: string, s: number) => ({ op: 0, t: "MESSAGE_CREATE", s, d: { id, channel_id: "c1" } });

test("a session handed over between runs resumes where it stopped", (t) => {
	const original = globalThis.WebSocket;

	// SAFETY: the shard only uses the members FakeSocket implements.
	globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
	t.after(() => {
		globalThis.WebSocket = original;
		FakeSocket.all = [];
	});

	// The first run has nothing saved, so it identifies.
	const seen: string[] = [];
	const first = new DiscordSocket("token", () => undefined, handlers(seen), 1);

	first.ensure();
	const one = FakeSocket.all[0];

	assert.ok(one);

	one.hello();
	assert.equal(one.sent[0]?.op, 2);
	one.frame({ op: 0, t: "READY", s: 1, d: { session_id: "sess", resume_gateway_url: "wss://resume.discord.gg" } });
	one.frame(message("m1", 2));
	one.frame(message("m2", 3));
	first.suspend();

	// Closing with 1000 or 1001 would end the session; 4000 keeps it.
	assert.equal(one.closed?.code, 4000);
	assert.equal(first.identifies, 1);
	const saved = first.sessions();

	assert.deepEqual(saved, [{ session: "sess", sequence: 3, resumeUrl: "wss://resume.discord.gg" }]);

	// The next run resumes on Discord's resume URL from the saved sequence, and
	// receives what was sent in between.
	const second = new DiscordSocket("token", () => undefined, handlers(seen), 1, structuredClone(saved));

	second.ensure();
	const two = FakeSocket.all[1];

	assert.ok(two);

	assert.match(two.url, /^wss:\/\/resume\.discord\.gg\/\?/);
	two.hello();
	assert.deepEqual(two.sent[0], { op: 6, d: { token: "token", session_id: "sess", seq: 3 } });
	two.frame({ op: 0, t: "RESUMED", s: 4, d: null });
	two.frame(message("m3", 5));
	second.suspend();

	assert.equal(second.identifies, 0);
	assert.deepEqual(seen, ["m1", "m2", "m3"]);
	assert.equal(second.sessions()[0]?.sequence, 5);
});

test("sessions saved under another shard count are not resumed", () => {
	const original = globalThis.WebSocket;

	globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;

	try {
		const socket = new DiscordSocket("token", () => undefined, handlers([]), 2, [{ session: "old", sequence: 9 }]);

		assert.deepEqual(socket.sessions(), [undefined, undefined]);
		socket.stop();
	} finally {
		globalThis.WebSocket = original;
		FakeSocket.all = [];
	}
});