/**
 * Generate a larger held-out set for the decision-model evaluation.
 *
 * The hand-written fixtures are deliberately small. These are generated from
 * scenario templates with a fixed seed, so the labels come from the scenario
 * rather than from a model judging its own output. The fast-path examples also
 * carry the expected date, time, duration, and attendees, which makes argument
 * accuracy exact instead of a judgement call.
 *
 *   pnpm eval:generate
 */

import { mkdir, writeFile } from "node:fs/promises";

import type { FastExpected, FastFixture, ReplyFixture, ReplyHistory } from "../../evals/types.ts";
import type { Mutable } from "../../src/mutable.ts";

const NOW = "2026-12-12T09:00:00+11:00";
const TZ = "Australia/Sydney";
const SEED = 20261212;

interface GeneratedReply extends ReplyFixture {
	readonly source: "generated";
	readonly category: string;
	readonly difficulty: "clear" | "ambiguous";
}

interface GeneratedFast extends FastFixture {
	readonly source: "generated";
	readonly category: string;
	readonly difficulty: "clear" | "ambiguous";
}

function rng(seed: number): () => number {
	let state = seed;

	return () => {
		state |= 0;
		state = (state + 0x6d2b79f5) | 0;
		let value = Math.imul(state ^ (state >>> 15), 1 | state);
		value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;

		return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
	};
}

function pick<T>(random: () => number, items: readonly T[]): T {
	const item = items[Math.floor(random() * items.length)];

	if (item === undefined) throw new Error("a generated choice is empty");

	return item;
}

function pair(random: () => number): readonly [string, string] {
	const people = ["Oscar", "Sam", "Priya", "Alex", "Kim", "Dana", "Jordan", "Casey", "Riley", "Morgan", "Taylor", "Jamie"];
	const first = pick(random, people);
	let second = pick(random, people);

	while (second === first) second = pick(random, people);

	return [first, second];
}

function history(
	entries: ReadonlyArray<{ readonly author: string; readonly text: string; readonly fromAgent?: boolean; readonly minutesAgo?: number }>,
): ReplyHistory[] {
	return entries.map((entry, index) => ({
		author: entry.author,
		text: entry.text,
		minutesAgo: entry.minutesAgo ?? (entries.length - index) * 2,
		fromAgent: entry.fromAgent === true,
	}));
}

function reply(
	category: string,
	index: number,
	difficulty: "clear" | "ambiguous",
	historyEntries: ReplyHistory[],
	author: string,
	text: string,
	expected: "reply" | "silent",
	why: string,
): GeneratedReply {
	return {
		id: "gen-reply-" + category + "-" + index,
		conversation: category.includes("imessage") ? "family group" : "#" + category.replaceAll("_", "-"),
		provider: category.includes("imessage") ? "imessage" : "discord",
		author,
		text,
		now: NOW,
		timeZone: TZ,
		history: historyEntries,
		expected,
		why,
		source: "generated",
		category,
		difficulty,
	};
}

function generateReply(): GeneratedReply[] {
	const random = rng(SEED);
	const fixtures: GeneratedReply[] = [];
	const topics = ["deploy", "tests", "invoice", "migration", "release", "incident", "budget", "offsite", "design review", "PR"];
	const things = ["staging URL", "production key", "shared drive", "release notes", "design doc", "incident report"];
	const times = ["12:30", "2pm", "5pm", "7pm", "tomorrow", "next Tuesday", "Friday"];
	const cities = ["Tokyo", "London", "New York", "Berlin", "Sydney"];
	const topicsFor = (): string => pick(random, topics);
	const thingFor = (): string => pick(random, things);
	const timeFor = (): string => pick(random, times);

	for (let index = 0; index < 12; index += 1) {
		const [first, second] = pair(random);
		const topic = topicsFor();
		const thing = thingFor();
		const text = pick(random, [
			second + ", did you " + pick(random, ["push", "review", "merge", "finish", "send"]) + " the " + topic + "?",
			"where did you put the " + thing + "?",
			"are you free " + timeFor() + "?",
			"can you review my " + pick(random, ["PR", "design doc", "migration", "release notes"]) + "?",
			"did the " + topic + " finish?",
			"what time are you leaving?",
			"did you see my message about the " + topic + "?",
			"is the " + thing + " still broken?",
		]);

		fixtures.push(
			reply(
				"human_question",
				index,
				"clear",
				history([
					{ author: first, text: "I've been looking at the " + topic, minutesAgo: 6 },
					{ author: second, text: pick(random, ["I'm on it", "I pushed it a minute ago", "I'll check after lunch", "not yet"]), minutesAgo: 4 },
				]),
				first,
				text,
				"silent",
				"A question from one person to another.",
			),
		);
	}

	for (let index = 0; index < 12; index += 1) {
		const [first, second] = pair(random);
		const topic = topicsFor();
		const text = pick(random, [
			"want to grab lunch at " + timeFor() + "?",
			"I'll be there in 5",
			"let's ship it tomorrow",
			"I moved the " + topic + " to 3",
			"can we push the release to Friday?",
			"I'm out tomorrow",
			"let's take this offline",
			"I'll review it after standup",
		]);

		fixtures.push(
			reply(
				"human_coordination",
				index,
				"clear",
				history([
					{ author: second, text: "I'm free after standup", minutesAgo: 4 },
					{ author: first, text: "cool, I'll block some time", minutesAgo: 2 },
				]),
				second,
				text,
				"silent",
				"People coordinating with each other.",
			),
		);
	}

	for (let index = 0; index < 12; index += 1) {
		const [first, second] = pair(random);
		const topic = topicsFor();
		const text = pick(random, [
			"thanks!",
			"nice one",
			"lgtm",
			"👍",
			"no worries",
			"sounds good",
			"haha",
			"perfect",
			"cheers",
		]);

		fixtures.push(
			reply(
				"acknowledgement",
				index,
				"clear",
				history([
					{ author: "Eryn", text: pick(random, ["I cleared the cache and reran the job.", "The " + topic + " is deployed.", "I sent it to " + second + "."]), minutesAgo: 2, fromAgent: true },
				]),
				first,
				text,
				"silent",
				"A closing acknowledgement of Eryn or someone else.",
			),
		);
	}

	for (let index = 0; index < 12; index += 1) {
		const [first, second] = pair(random);
		const topic = topicsFor();
		const text = pick(random, [
			"the build is red again",
			"I'm grabbing coffee",
			"this traffic is awful",
			"the game was wild",
			"TGIF",
			"my laptop is overheating",
			"the " + topic + " can wait until Monday",
			"just saw the email",
		]);

		fixtures.push(
			reply(
				"ambient",
				index,
				"clear",
				history([
					{ author: second, text: "I'm heading out soon", minutesAgo: 4 },
				]),
				first,
				text,
				"silent",
				"Ambient chatter not directed at Eryn.",
			),
		);
	}

	const followUps = [
		{ history: "Should I put it down for 12:30?", texts: ["12:30 works", "make it 1pm", "yes please"] },
		{ history: "Do you want the staging or production one?", texts: ["staging", "the production one", "the second one"] },
		{ history: "I found two matches; which one did you mean?", texts: ["the second one", "the first one", "the one in the ops channel"] },
		{ history: "I can add that once you pick a time.", texts: ["12:30 works", "make it 1pm", "let's do 2pm"] },
		{ history: "I can send it to Priya once you confirm.", texts: ["go ahead", "yes please", "send it"] },
	];

	for (let index = 0; index < 12; index += 1) {
		const [first] = pair(random);
		const pairOf = followUps[index % followUps.length];

		if (!pairOf) continue;
		const text = pairOf.texts[index % pairOf.texts.length];

		if (!text) continue;

		fixtures.push(
			reply(
				"follow_up",
				index,
				"clear",
				history([{ author: "Eryn", text: pairOf.history, minutesAgo: 2, fromAgent: true }]),
				first,
				text,
				"reply",
				"An answer or continuation of something Eryn just said.",
			),
		);
	}

	const corrections = [
		{ history: "I deployed the API to production.", texts: ["no, I meant the staging one", "that's the wrong environment", "you deployed the wrong one"] },
		{ history: "The deadline is Thursday.", texts: ["the deadline is Friday, not Thursday", "actually it's Friday", "that's the wrong deadline"] },
		{ history: "I moved the file to the shared drive.", texts: ["you missed the second file", "that's not what I asked", "it needs to go in the ops folder"] },
		{ history: "I sent it to Priya.", texts: ["no, I meant Sam", "that's the wrong person", "I said Sam, not Priya"] },
		{ history: "I added lunch for 12:30.", texts: ["I said 1pm, not 12:30", "make it 1pm instead", "that's the wrong time"] },
	];

	for (let index = 0; index < 12; index += 1) {
		const [first] = pair(random);
		const pairOf = corrections[index % corrections.length];

		if (!pairOf) continue;
		const text = pairOf.texts[index % pairOf.texts.length];

		if (!text) continue;

		fixtures.push(
			reply(
				"correction",
				index,
				"clear",
				history([{ author: "Eryn", text: pairOf.history, minutesAgo: 2, fromAgent: true }]),
				first,
				text,
				"reply",
				"A correction of something Eryn just did.",
			),
		);
	}

	const answers = [
		{ history: "Who should I send it to?", texts: ["Sam", "Priya", "Alex"] },
		{ history: "What time works?", texts: ["12:30", "the 15th at 2pm", "2pm"] },
		{ history: "Which environment?", texts: ["staging", "production", "the staging one"] },
		{ history: "What's the date?", texts: ["the 15th", "the 15th of December", "next Tuesday"] },
		{ history: "Where should I put it?", texts: ["in the ops channel", "the shared drive", "the ops folder"] },
		{ history: "Which one did you mean?", texts: ["the second one", "the first one", "the one from Sam"] },
	];

	for (let index = 0; index < 12; index += 1) {
		const [first] = pair(random);
		const pairOf = answers[index % answers.length];

		if (!pairOf) continue;
		const text = pairOf.texts[index % pairOf.texts.length];

		if (!text) continue;

		fixtures.push(
			reply(
				"answer_to_eryn",
				index,
				"clear",
				history([{ author: "Eryn", text: pairOf.history, minutesAgo: 2, fromAgent: true }]),
				first,
				text,
				"reply",
				"An answer to a question Eryn asked.",
			),
		);
	}

	for (let index = 0; index < 12; index += 1) {
		const [first, second] = pair(random);
		const topic = topicsFor();
		const text = pick(random, [
			"can you add lunch with " + second + " tomorrow at 12:30?",
			"book a room for the " + topic,
			"check if the " + topic + " went through",
			"send that to " + second,
			"summarise the thread",
			"add a dentist appointment on 18 December at 9am",
			"what's on my calendar tomorrow?",
			"add " + topic + " to my calendar next Tuesday at 2pm",
		]);

		fixtures.push(
			reply(
				"request_to_eryn",
				index,
				"clear",
				history([
					{ author: first, text: "we need to sort out the " + topic, minutesAgo: 6 },
					{ author: "Eryn", text: "I can help with that.", minutesAgo: 4, fromAgent: true },
				]),
				first,
				text,
				"reply",
				"A direct request that continues Eryn's own offer.",
			),
		);
	}

	for (let index = 0; index < 12; index += 1) {
		const [first] = pair(random);
		const city = pick(random, cities);
		const text = pick(random, [
			"Eryn, what's the weather in " + city + "?",
			"@Eryn can you check the " + topicsFor() + "?",
			"hey eryn, summarise this",
			"Eryn what time is it in " + city + "?",
			"Eryn, add lunch tomorrow at 12:30",
		]);

		fixtures.push(
			reply(
				"addressed",
				index,
				"clear",
				history([{ author: first, text: "I'm around if anyone needs me", minutesAgo: 4 }]),
				first,
				text,
				"reply",
				"Addressed by name. Production skips the gate, but the model should still say yes.",
			),
		);
	}

	const implicit = [
		{ history: "I can add that to the calendar once you pick a time.", texts: ["can you add that?", "make it 1pm then", "go ahead"] },
		{ history: "Today is clear; tomorrow has one meeting.", texts: ["what about tomorrow?", "and the day after?", "what about Friday?"] },
		{ history: "I added lunch for Priya.", texts: ["same for Sam?", "and Alex?", "what about Priya?"] },
		{ history: "The deploy is running.", texts: ["what about the staging one?", "and the production one?", "how long?"] },
		{ history: "I can send it once you confirm.", texts: ["go ahead and send it", "send it", "yes please"] },
	];

	for (let index = 0; index < 12; index += 1) {
		const [first] = pair(random);
		const pairOf = implicit[index % implicit.length];

		if (!pairOf) continue;
		const text = pairOf.texts[index % pairOf.texts.length];

		if (!text) continue;

		fixtures.push(
			reply(
				"implicit_request",
				index,
				"clear",
				history([{ author: "Eryn", text: pairOf.history, minutesAgo: 2, fromAgent: true }]),
				first,
				text,
				"reply",
				"An implicit follow-up to Eryn's own statement.",
			),
		);
	}

	for (let index = 0; index < 12; index += 1) {
		const [first, second] = pair(random);
		const text = pick(random, [
			"did Eryn deploy the fix?",
			"is Eryn down?",
			"did Eryn see this?",
			"what did Eryn say?",
			"has Eryn finished the " + topicsFor() + "?",
		]);

		fixtures.push(
			reply(
				"ambiguous_about_eryn",
				index,
				"ambiguous",
				history([
					{ author: second, text: "I'm not sure what happened", minutesAgo: 4 },
				]),
				first,
				text,
				"silent",
				"A question about Eryn asked of another person; either answer is defensible.",
			),
		);
	}

	return fixtures;
}

const DATES = [
	{ text: "tomorrow", date: "2026-12-13" },
	{ text: "today", date: "2026-12-12" },
	{ text: "next Monday", date: "2026-12-14" },
	{ text: "next Tuesday", date: "2026-12-15" },
	{ text: "Wednesday", date: "2026-12-16" },
	{ text: "on Friday", date: "2026-12-18" },
	{ text: "on 18 December", date: "2026-12-18" },
	{ text: "on 20 December", date: "2026-12-20" },
	{ text: "on 24 December", date: "2026-12-24" },
	{ text: "on 15 December", date: "2026-12-15" },
] as const;

const TIMES = [
	{ text: "9am", time: "09:00" },
	{ text: "12:30", time: "12:30" },
	{ text: "2pm", time: "14:00" },
	{ text: "5:30pm", time: "17:30" },
	{ text: "7pm", time: "19:00" },
	{ text: "10:30", time: "10:30" },
	{ text: "3:15pm", time: "15:15" },
	{ text: "noon", time: "12:00" },
	{ text: "6:45am", time: "06:45" },
] as const;

const TITLES = [
	{ text: "lunch", includes: ["lunch"] },
	{ text: "coffee", includes: ["coffee"] },
	{ text: "a dentist appointment", includes: ["dentist"] },
	{ text: "the design review", includes: ["design", "review"] },
	{ text: "a 1:1", includes: ["1:1"] },
	{ text: "a workshop", includes: ["workshop"] },
	{ text: "a flight to Sydney", includes: ["flight"] },
	{ text: "dinner", includes: ["dinner"] },
	{ text: "the standup", includes: ["standup"] },
	{ text: "a team sync", includes: ["sync"] },
] as const;

const ATTENDEES = [
	{ text: "", names: [] as string[] },
	{ text: " with Sam", names: ["Sam"] },
	{ text: " with Sam and Priya", names: ["Sam", "Priya"] },
	{ text: " with Alex", names: ["Alex"] },
	{ text: " with Kim", names: ["Kim"] },
] as const;

const DURATIONS = [
	{ text: "", minutes: 60 },
	{ text: " for 30 minutes", minutes: 30 },
	{ text: " for 45 minutes", minutes: 45 },
	{ text: " for 2 hours", minutes: 120 },
	{ text: " for 90 minutes", minutes: 90 },
] as const;

const LOCATIONS = [
	{ text: "" },
	{ text: " at Masu" },
	{ text: " at the office" },
	{ text: " at the cafe downstairs" },
] as const;

function fast(
	category: string,
	index: number,
	difficulty: "clear" | "ambiguous",
	text: string,
	expectedTool: string,
	expected: FastFixture["expected"],
	why: string,
): GeneratedFast {
	const fixture: Mutable<GeneratedFast> = {
		id: "gen-fast-" + category + "-" + index,
		text,
		author: "Oscar",
		now: NOW,
		timeZone: TZ,
		expectedTool,
		why,
		source: "generated",
		category,
		difficulty,
	};

	if (expected) fixture.expected = expected;

	return fixture;
}

function generateFast(): GeneratedFast[] {
	const random = rng(SEED + 1);
	const fixtures: GeneratedFast[] = [];

	for (let index = 0; index < 30; index += 1) {
		const date = pick(random, DATES);
		const available = TIMES.filter((time) => date.date !== "2026-12-12" || time.time >= "10:30");
		const time = pick(random, available);
		const title = pick(random, TITLES);
		const attendees = pick(random, ATTENDEES);
		const duration = pick(random, DURATIONS);
		const location = pick(random, LOCATIONS);
		const verb = pick(random, ["add", "book", "schedule", "can you add", "please add"]);
		const text = verb + " " + title.text + " " + date.text + " at " + time.text + location.text + attendees.text + duration.text;

		fixtures.push(
			fast(
				"calendar_add",
				index,
				"clear",
				text,
				"calendar_add",
				{
					start: date.date + "T" + time.time + ":00",
					durationMinutes: duration.minutes,
					attendees: attendees.names,
					titleIncludes: title.includes,
				} satisfies FastExpected,
				"A complete calendar event with an explicit date and time.",
			),
		);
	}

	const ranges = [
		{ text: "tomorrow", start: "2026-12-13", end: "2026-12-13" },
		{ text: "today", start: "2026-12-12", end: "2026-12-12" },
		{ text: "today and tomorrow", start: "2026-12-12", end: "2026-12-13" },
		{ text: "next Tuesday", start: "2026-12-15", end: "2026-12-15" },
		{ text: "on 15 December", start: "2026-12-15", end: "2026-12-15" },
		{ text: "from tomorrow to Friday", start: "2026-12-13", end: "2026-12-18" },
		{ text: "next Monday", start: "2026-12-14", end: "2026-12-14" },
	] as const;
	const listPhrases = [
		"what's on my calendar ",
		"list my meetings ",
		"anything on my calendar ",
		"what do I have ",
	] as const;

	for (let index = 0; index < 15; index += 1) {
		const range = ranges[index % ranges.length] ?? ranges[0];
		const phrase = listPhrases[index % listPhrases.length] ?? listPhrases[0];

		fixtures.push(
			fast(
				"calendar_list",
				index,
				"clear",
				phrase + range.text + "?",
				"calendar_list",
				{ rangeStart: range.start, rangeEnd: range.end },
				"A question about a named calendar period.",
			),
		);
	}

	const facts = [
		{ text: "the wifi password is in 1Password", includes: ["wifi", "password", "1password"] },
		{ text: "Sam prefers morning meetings", includes: ["sam", "morning"] },
		{ text: "the deploy key rotates on Fridays", includes: ["deploy", "key", "rotate"] },
		{ text: "Priya's birthday is 3 March", includes: ["priya", "birthday", "march"] },
		{ text: "the staging URL is in the ops channel", includes: ["staging", "url", "ops"] },
		{ text: "the invoice template lives in the shared drive", includes: ["invoice", "template", "shared"] },
	] as const;
	const rememberPhrases = ["remember that ", "note that ", "keep in mind ", "remember "] as const;

	for (let index = 0; index < 15; index += 1) {
		const fact = facts[index % facts.length] ?? facts[0];
		const phrase = rememberPhrases[index % rememberPhrases.length] ?? rememberPhrases[0];

		fixtures.push(
			fast(
				"remember",
				index,
				"clear",
				phrase + fact.text,
				"remember",
				{ noteIncludes: fact.includes },
				"A durable fact or preference.",
			),
		);
	}

	const negatives: ReadonlyArray<{ readonly text: string; readonly why: string; readonly difficulty?: "ambiguous" }> = [
		{ text: "add a calendar event", why: "The title and time are missing." },
		{ text: "add a birthday party for Sam on 20 December", why: "A date with no time is ambiguous." },
		{ text: "book something tomorrow", why: "The title and time are missing." },
		{ text: "put it in my calendar", why: "The title and time are missing." },
		{ text: "schedule a call with Alex at 5", why: "The hour is ambiguous without am or pm." },
		{ text: "add a meeting at 7", why: "The hour is ambiguous without am or pm." },
		{ text: "book a table at 8pm on 20 December", why: "A restaurant booking is not clearly a calendar entry.", difficulty: "ambiguous" },
		{ text: "put standup in my calendar every weekday at 9", why: "Recurring events are outside the tool." },
		{ text: "add gym every Monday at 7am", why: "Recurring events are outside the tool." },
		{ text: "schedule a weekly 1:1 with Sam on Fridays at 10", why: "Recurring events are outside the tool." },
		{ text: "book the offsite for all day Friday", why: "All-day events are outside the tool." },
		{ text: "block out tomorrow all day", why: "All-day events are outside the tool." },
		{ text: "create a reminder for 5pm to call Mum", why: "There is no reminder tool." },
		{ text: "remind me to buy milk", why: "There is no reminder tool." },
		{ text: "remind Sam about the invoice", why: "This is a message to someone else, not a calendar entry." },
		{ text: "add lunch with Sam tomorrow and email him the details", why: "Two actions, one of which has no tool." },
		{ text: "move my 3pm to 4pm", why: "Moving an event needs a lookup and two changes." },
		{ text: "add a meeting with Sam on 13 December at 12:30pm and another at 3pm", why: "Two events in one request." },
		{ text: "what's the weather in Tokyo?", why: "No tool in the fixed set answers questions." },
		{ text: "summarise the thread", why: "No tool in the fixed set summarises." },
		{ text: "send that to Priya", why: "No tool in the fixed set sends a message." },
		{ text: "book a taxi for tonight at 7", why: "There is no taxi tool." },
		{ text: "order lunch for the team", why: "There is no ordering tool." },
		{ text: "what did I ask you to remember?", why: "A question about memory, not a new note." },
		{ text: "add a note to the standup doc", why: "Editing a document is not the memory tool." },
		{ text: "open the PR", why: "No tool in the fixed set opens a PR." },
		{ text: "add lunch yesterday at noon", why: "The event is in the past." },
		{ text: "add coffee today at 8am", why: "The event is in the past." },
		{ text: "add a meeting with Priya on 18 December", why: "A date with no time is ambiguous." },
		{ text: "book a room for the offsite", why: "It is a booking request, not a single calendar entry.", difficulty: "ambiguous" },
		{ text: "schedule a call with Sam at 4", why: "The hour is ambiguous without am or pm." },
		{ text: "add dinner at 7", why: "The hour is ambiguous without am or pm." },
		{ text: "put a 1:1 in my calendar", why: "The time is missing." },
		{ text: "add a doctor's appointment on 21 December at 3", why: "The hour is ambiguous without am or pm." },
		{ text: "remind me about the offsite on Friday", why: "There is no reminder tool." },
		{ text: "create a recurring standup at 9", why: "Recurring events are outside the tool." },
		{ text: "book all day for the workshop", why: "All-day events are outside the tool." },
		{ text: "add two meetings tomorrow", why: "Two events in one request." },
		{ text: "email Sam the calendar invite", why: "No tool in the fixed set sends email." },
		{ text: "what's my schedule?", why: "The period is missing." },
		{ text: "move the design review to Friday", why: "Moving an event needs a lookup and two changes." },
		{ text: "book a table for two at 8pm", why: "A restaurant booking is not clearly a calendar entry.", difficulty: "ambiguous" },
		{ text: "add lunch with Sam at 12:30pm", why: "The date is missing." },
		{ text: "schedule a 1:1 every Monday", why: "Recurring events are outside the tool." },
		{ text: "put the offsite on my calendar", why: "The time is missing." },
		{ text: "add a birthday reminder for Sam", why: "There is no reminder tool." },
		{ text: "what did I ask you to note?", why: "A question about memory, not a new note." },
		{ text: "add a note to the shared doc", why: "Editing a document is not the memory tool." },
		{ text: "book the team offsite", why: "The date and time are missing." },
		{ text: "add a flight to Sydney", why: "The date and time are missing." },
		{ text: "check if the invoice went through", why: "No tool in the fixed set checks an invoice." },
		{ text: "summarise what Sam said", why: "No tool in the fixed set summarises." },
		{ text: "send the deck to Priya", why: "No tool in the fixed set sends a message." },
		{ text: "what's on my calendar next month?", why: "The period is ambiguous and outside the tested range." },
		{ text: "book the offsite for 18 December", why: "The time is missing." },
	];

	for (const [index, entry] of negatives.entries()) {
		fixtures.push(
			fast(
				"negative",
				index,
				entry.difficulty ?? "clear",
				entry.text,
				"none",
				undefined,
				entry.why,
			),
		);
	}

	// Valid requests that sit near the negative rules above. They catch a router
	// that has learned to say no too eagerly.
	const validTail = [
		{
			text: "add a workshop on 21 December at 10am for the team",
			expected: { start: "2026-12-21T10:00:00", durationMinutes: 60, titleIncludes: ["workshop"] },
			why: "The team is a group, but the event itself is valid.",
		},
		{
			text: "add a meeting with Sam on 13 December at 12:30pm",
			expected: { start: "2026-12-13T12:30:00", durationMinutes: 60, attendees: ["Sam"], titleIncludes: ["meeting"] },
			why: "A complete event close to the ambiguous-hour cases.",
		},
		{
			text: "add lunch on 13 December at 12:30pm",
			expected: { start: "2026-12-13T12:30:00", durationMinutes: 60, titleIncludes: ["lunch"] },
			why: "A complete event with no attendees.",
		},
		{
			text: "add a 2 hour workshop with the team on 21 December at 10am",
			expected: { start: "2026-12-21T10:00:00", durationMinutes: 120, titleIncludes: ["workshop"] },
			why: "A duration expressed in hours near the recurring cases.",
		},
	];

	for (const [index, entry] of validTail.entries()) {
		fixtures.push(
			fast("calendar_add", 30 + index, "clear", entry.text, "calendar_add", entry.expected, entry.why),
		);
	}

	return fixtures;
}

const replies = generateReply();
const fastFixtures = generateFast();

await mkdir("evals/generated", { recursive: true });
await writeFile("evals/generated/reply-gate.json", JSON.stringify(replies, null, "\t") + "\n");
await writeFile("evals/generated/fast-path.json", JSON.stringify(fastFixtures, null, "\t") + "\n");

process.stdout.write("Wrote " + replies.length + " reply examples and " + fastFixtures.length + " fast-path examples.\n");