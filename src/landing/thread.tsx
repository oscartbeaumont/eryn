import type { JSX } from "@solidjs/web";

import { BRAND } from "../public";
import { CONSOLE, DEPLOY, REPOSITORY } from "./content";
import { BrandIcon, Icon } from "./icons";
import { Action, Brand, BUTTON, Footer, SkipLink } from "./parts";

/**
 * Thread, rebuilt around setup. The page follows one person from an empty
 * chat to an agent that does things, and each fact has one home:
 *
 * - Hero: the promise. The
 *   visual is the map: the ways in (chat apps, webhooks, MCP triggers and
 *   more) funnel into one OpenCode agent, which fans out to what it can use.
 * - Setup: the three steps. Step 1 owns the chat apps (and that it is one
 *   agent in both), step 2 owns providers, model choice and billing, step 3
 *   owns the first reply.
 * - Once it's running: one annotated iMessage evening. It owns looking things
 *   up, connected apps, rules and approvals, memory and paired computers.
 * - Start: hosted or self-hosted. It owns where it runs, the Cloudflare parts
 *   and the self-hosting guide.
 *
 * Plain language leads; technical names appear only as small mono tags. The
 * `brand` token is the only accent.
 */

const SELF_HOSTING = `${REPOSITORY}/blob/main/SELF_HOSTING.md`;

const LEDE = "Set it up once in a chat app you already use. After that, just send it a message.";

interface Note {
	readonly mark: string;
	/** What it does, in plain language. */
	readonly plain: string;
	/** The name of the part doing it, for technical readers. */
	readonly part: string;
	readonly body: string;
}

const NOTES = {
	lookup: {
		mark: "1",
		plain: "It looks things up",
		part: "the web",
		body: "If it doesn't know something, it looks it up instead of guessing.",
	},
	apps: {
		mark: "2",
		plain: "It uses your apps",
		part: "connected apps · MCP",
		body: "Connect apps like your calendar. Personal connections sign in as whoever is asking, so it sees your calendar, not someone else's.",
	},
	rules: {
		mark: "3",
		plain: "It asks first",
		part: "your rules",
		body: "You choose who can talk to it and what needs approval. It asks in the chat, and only the person who made the request can answer.",
	},
	memory: {
		mark: "4",
		plain: "It remembers",
		part: "workspace",
		body: "Each conversation keeps its own notes and files, so your list is still there next week.",
	},
	computer: {
		mark: "5",
		plain: "It can use your computer",
		part: "paired computer",
		body: "Pair a computer and it can run tasks there. Pairing is optional, and you can revoke access at any time.",
	},
} as const satisfies Record<string, Note>;

const EVENING_NOTES: readonly Note[] = [NOTES.lookup, NOTES.apps, NOTES.rules, NOTES.memory, NOTES.computer];

/** Step 2's provider list. OpenCode Go signs in; the rest take a key. */
const PROVIDERS: readonly { name: string; how: string }[] = [
	{ name: "OpenCode Go", how: "Sign in" },
	{ name: "OpenRouter", how: "Key" },
	{ name: "OpenAI", how: "Key" },
	{ name: "Anthropic", how: "Key" },
	{ name: "Google", how: "Key" },
];

/** Small inline mono tags next to plain text (`agent`, `key`, `via SendBlue`). */
const TAG = "font-mono text-[10px] uppercase tracking-[0.12em] text-faint";

/** A mono section label. The colour is its own prop: a second `text-*` class would not reliably win. */
function Label(props: { children: JSX.Element; class?: string; tone?: string }) {
	return (
		<span class={`font-mono text-[11px] uppercase tracking-[0.14em] ${props.tone ?? "text-faint"} ${props.class ?? ""}`}>
			{props.children}
		</span>
	);
}

/** A numbered callout mark. */
function Mark(props: { children: string; class?: string }) {
	return (
		<span
			class={`inline-grid size-[18px] flex-none place-items-center rounded-full border border-brand/60 bg-canvas font-mono text-[10px] leading-none text-brand ${props.class ?? ""}`}
		>
			{props.children}
		</span>
	);
}

function SectionHead(props: { label: string; title: string; children?: JSX.Element }) {
	return (
		<div class="grid gap-4 border-b border-line pb-8 md:grid-cols-[12rem_minmax(0,1fr)] md:items-baseline">
			<Label>{props.label}</Label>
			<div class="min-w-0">
				<h2 class="text-[clamp(1.75rem,3.4vw,2.5rem)] font-semibold leading-[1.1] tracking-[-0.035em] text-balance">
					{props.title}
				</h2>
				{props.children ? <p class="mt-3 max-w-[60ch] text-[15px] leading-[1.65] text-muted">{props.children}</p> : null}
			</div>
		</div>
	);
}

/**
 * One note beside the phone. Below xl the name and its tag share a line above
 * the body, which keeps each row short enough to stay level with its reply; at
 * xl the name sits in its own column so the body keeps a readable line length.
 */
function Annotation(props: { note: Note }) {
	return (
		<div class="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-x-3 xl:grid-cols-[auto_13rem_minmax(0,1fr)] xl:gap-x-6">
			<Mark class="mt-0.5">{props.note.mark}</Mark>
			<div class="flex min-w-0 flex-wrap items-baseline gap-x-2.5 xl:block">
				<p class="text-[14px] font-semibold leading-[22px] tracking-[-0.01em] text-ink">{props.note.plain}</p>
				<p class={`xl:mt-0.5 ${TAG}`}>{props.note.part}</p>
			</div>
			<p class="col-start-2 mt-1.5 max-w-[60ch] text-[14px] leading-[22px] text-pretty text-muted lg:max-w-[68ch] xl:col-start-3 xl:mt-0 xl:max-w-[60ch]">
				{props.note.body}
			</p>
		</div>
	);
}

/** A mono note sized for the diagram's narrow chips. Not uppercased, and it wraps rather than clips at 360px. */
const NOTE = "font-mono text-[10px] leading-[14px] tracking-[0.02em] text-faint";

interface Endpoint {
	readonly name: string;
	/** A small technical note, only where it helps. */
	readonly note?: string;
	readonly icon: () => JSX.Element;
}

/** The ways a message reaches the agent. The last chip says the list is open. */
const WAYS_IN: readonly Endpoint[] = [
	{ name: "Discord", note: "mention it", icon: () => <BrandIcon class="size-4 text-discord" name="discord" /> },
	{ name: "iMessage", note: "via SendBlue", icon: () => <BrandIcon class="size-4 text-success" name="imessage" /> },
	{ name: "Webhook", note: "from other apps", icon: () => <Icon class="size-4 text-muted" name="bolt" /> },
	{ name: "MCP trigger", note: "from other agents", icon: () => <BrandIcon class="size-4 text-muted" name="mcp" /> },
];

/** What the agent can reach for once a turn starts. */
const WAYS_OUT: readonly Endpoint[] = [
	{ name: "Your apps", note: "via MCP", icon: () => <BrandIcon class="size-4 text-muted" name="mcp" /> },
	{ name: "Your computer", note: "once paired", icon: () => <Icon class="size-4 text-muted" name="terminal" /> },
	{ name: "Its own files", note: "kept between chats", icon: () => <Icon class="size-4 text-muted" name="file" /> },
	{ name: "Plugins", note: "from OpenCode", icon: () => <Icon class="size-4 text-muted" name="puzzle" /> },
];

function EndpointChip(props: { endpoint: Endpoint }) {
	return (
		<li class="flex min-w-0 items-center gap-2 rounded-[10px] border border-line bg-canvas px-2.5 py-2.5 sm:gap-2.5 sm:px-3">
			<span class="grid size-4 flex-none place-items-center">{props.endpoint.icon()}</span>
			<span class="min-w-0">
				<span class="block text-[13px] font-semibold leading-[18px] tracking-[-0.01em] text-ink">
					{props.endpoint.name}
				</span>
				{props.endpoint.note ? <span class={`block text-pretty ${NOTE}`}>{props.endpoint.note}</span> : null}
			</span>
		</li>
	);
}

/** A group heading inside the diagram: `Connections` or `Tools`. */
function FlowHead(props: { children: string }) {
	return (
		<div class="mb-2.5">
			<Label tone="text-brand">{props.children}</Label>
		</div>
	);
}

/**
 * The vertical stem between a group and the agent, with a short note on the
 * side saying what travels along it. The arrowhead points down.
 */
function Stem(props: { children: string }) {
	return (
		<div class="relative flex flex-col items-center">
			<span class="h-5 w-px bg-linear-to-b from-line-strong to-brand/70" />
			<Icon class="-mt-[7px] size-3 text-brand" name="chevron-down" />
			<span class={`absolute top-1/2 left-[calc(50%+14px)] -translate-y-1/2 whitespace-nowrap ${NOTE}`}>{props.children}</span>
		</div>
	);
}

/**
 * The hero object: a map of the product. Ways in funnel into one OpenCode
 * agent, and the agent fans out to what it can use. It reads top to bottom at
 * every width, because the hero column is too narrow for three readable
 * columns. Both groups are two columns wide, and the brackets end over each
 * column's centre, so the funnel and the fan line up with the chips. The setup
 * section below owns the how-to; this only shows the shape.
 */
function FlowDiagram() {
	return (
		<div class="w-full min-w-0 max-w-[32rem] lg:ml-auto lg:max-w-[30rem]">
			<p class="sr-only">
				How eryn works: messages arrive from Discord, iMessage (through SendBlue), other apps through webhooks, and
				other agents through MCP. Each one starts an agent that can use your apps through MCP, OpenCode plugins, a
				computer you've paired, and its own files.
			</p>
			<div
				aria-hidden="true"
				class="rounded-[18px] border border-line-strong bg-panel p-4 shadow-[0_40px_80px_-40px_rgba(0,0,0,0.9)] sm:p-5"
			>
				<FlowHead>Connections</FlowHead>
				<ul class="grid grid-cols-2 gap-2">
					{WAYS_IN.map((endpoint) => (
						<EndpointChip endpoint={endpoint} />
					))}
					<li class="col-span-2 flex min-w-0 items-center gap-2 rounded-[10px] border border-dashed border-line-strong px-2.5 py-2 sm:gap-2.5 sm:px-3">
						<Icon class="size-4 flex-none text-faint" name="plus" />
						<span class="min-w-0 text-[12.5px] leading-[1.4] text-muted">And more</span>
					</li>
				</ul>

				{/* The funnel: its ends sit over the centres of the two columns (25% less half the 8px gap, less half the 1px line). */}
				<div class="mx-[calc(25%-2.5px)] h-3 rounded-b-[10px] border-x border-b border-line-strong" />
				<Stem>starts an agent</Stem>

				<div class="relative mt-1 rounded-[14px] border border-brand/50 bg-brand/[0.07] p-4 shadow-[0_0_40px_-12px_var(--color-brand)]">
					<div class="flex items-center gap-3">
						<img alt="" class="size-9 flex-none rounded-[10px] object-cover" height="36" src={BRAND.icon} width="36" />
						<div class="min-w-0 flex-1">
							<p class="flex min-w-0 items-baseline gap-2 text-[15px] font-semibold tracking-[-0.02em]">
								eryn
								<span class={`${TAG} min-w-0 truncate font-normal`}>OpenCode agent</span>
							</p>
							<p class="mt-0.5 text-[12.5px] leading-[1.45] text-muted">
								Does the work, then replies in the conversation.
							</p>
						</div>
						<span class="relative flex size-2 flex-none max-[380px]:hidden">
							<span class="absolute inset-0 rounded-full bg-brand/60 motion-safe:animate-ping" />
							<span class="relative size-2 rounded-full bg-brand" />
						</span>
					</div>
				</div>

				<div class="mt-1">
					<Stem>can use</Stem>
				</div>
				{/* The fan: the mirror of the funnel, with an arrowhead into each column. */}
				<div class="mx-[calc(25%-2.5px)] h-3 rounded-t-[10px] border-x border-t border-line-strong" />
				<div class="-mt-1 mb-1 grid grid-cols-2 justify-items-center gap-2">
					<Icon class="size-3 text-line-strong" name="chevron-down" />
					<Icon class="size-3 text-line-strong" name="chevron-down" />
				</div>

				<FlowHead>Tools</FlowHead>
				<ul class="grid grid-cols-2 gap-2">
					{WAYS_OUT.map((endpoint) => (
						<EndpointChip endpoint={endpoint} />
					))}
				</ul>
			</div>
		</div>
	);
}

/**
 * One setup step: what to do in words, then what it looks like. At lg the
 * cards share two subgrid rows, so the dividers line up across all three and
 * each visual gets the same height to sit centred in.
 */
function StepCard(props: { step: number; title: string; body: string; children: JSX.Element }) {
	return (
		<li class="flex min-w-0 flex-col overflow-hidden rounded-[16px] border border-line-strong bg-panel lg:row-span-2 lg:grid lg:grid-rows-subgrid lg:gap-0">
			<div class="p-5 sm:p-6">
				<Label>{`Step ${props.step}`}</Label>
				<h3 class="mt-3 text-[18px] font-semibold tracking-[-0.025em]">{props.title}</h3>
				<p class="mt-2 max-w-[48ch] text-[13.5px] leading-[1.65] text-muted">{props.body}</p>
			</div>
			<div class="flex flex-col justify-center border-t border-line bg-canvas/40 p-5 sm:p-6">{props.children}</div>
		</li>
	);
}

function ConnectorStep() {
	const row = "flex items-center gap-3 rounded-[10px] border border-line bg-panel px-3.5 py-3";
	const tile = "grid size-8 flex-none place-items-center rounded-[9px] border border-line bg-canvas";

	return (
		<StepCard
			body="Add eryn to a Discord server, or give it an iMessage number. Use one or both; it's the same agent in each."
			step={1}
			title="Pick a chat app"
		>
			<ul aria-label="Chat apps" class="grid gap-2">
				<li class={row}>
					<span class={tile}>
						<BrandIcon class="size-4 text-discord" name="discord" />
					</span>
					<div class="min-w-0">
						<p class="text-[13.5px] font-semibold">Discord</p>
						<p class="text-[12px] text-muted">Mention @eryn in a channel</p>
					</div>
					<span aria-hidden="true" class="ml-auto inline-flex flex-none items-center gap-1 text-[12px] text-success">
						<Icon class="size-3.5" name="check" />
						Added
					</span>
				</li>
				<li class={row}>
					<span class={tile}>
						<BrandIcon class="size-4 text-success" name="imessage" />
					</span>
					<div class="min-w-0">
						<p class="text-[13.5px] font-semibold">iMessage</p>
						<p class="text-[12px] text-muted">Text it like anyone else</p>
					</div>
					<span class={`ml-auto flex-none ${TAG}`}>via SendBlue</span>
				</li>
			</ul>
		</StepCard>
	);
}

function InferenceStep() {
	return (
		<StepCard
			body="Connect an AI provider and pick a model. It runs on your own account, so usage is billed to you."
			step={2}
			title="Choose an AI model"
		>
			<ul aria-label="AI providers" class="flex flex-wrap gap-1.5">
				{PROVIDERS.map((provider, index) => (
					<li
						class={`inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-full border bg-panel px-3 text-[12.5px] ${
							index === 0 ? "border-brand/60" : "border-line"
						}`}
					>
						{index === 0 ? <Icon class="size-3 text-brand" name="check" /> : null}
						{provider.name}
						<span class={TAG}>{provider.how}</span>
					</li>
				))}
				<li class="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3 py-1 text-[12.5px] text-muted">
					<Icon class="size-3 flex-none" name="plus" />
					Any provider OpenCode supports
				</li>
			</ul>
			<div
				aria-hidden="true"
				class="mt-3 flex h-10 items-center gap-3 rounded-[10px] border border-line bg-panel px-3.5 text-[12.5px]"
			>
				<span class={TAG}>Model</span>
				<span class="min-w-0 flex-1 truncate text-ink">Your pick</span>
				<Icon class="size-3.5 flex-none text-faint" name="chevron-down" />
			</div>
		</StepCard>
	);
}

function HelloStep() {
	const sent = "ml-auto max-w-[80%] rounded-[16px] rounded-br-[5px] bg-[#0a84ff] px-3 py-2 text-white";
	const received = "max-w-[84%] rounded-[16px] rounded-bl-[5px] bg-raised px-3 py-2";

	return (
		<StepCard body="Send it a message. It replies in the same chat." step={3} title="Say hello">
			<p class="sr-only">Example: you say hey, and eryn replies that it's set up and asks what to start with.</p>
			<div aria-hidden="true" class="mx-auto flex w-full max-w-[22rem] flex-col gap-1.5 text-[13px] leading-[1.4] sm:max-w-[28rem] lg:max-w-[22rem]">
				<span class="mb-1 text-center text-[10px] text-faint">Today 9:02 AM</span>
				<p class={sent}>hey eryn</p>
				<div class="flex items-end gap-2">
					<img alt="" class="size-6 flex-none rounded-full" height="24" src={BRAND.icon} width="24" />
					<p class={received}>Hey! I'm all set up. What should we start with?</p>
				</div>
			</div>
		</StepCard>
	);
}

/**
 * One reply in the phone and the mark of its note. The marks sit in a fixed
 * rail down the right edge of the thread, so they form one column whatever
 * the bubble's width; a short dashed leader runs from the bubble to its mark
 * so each still reads as an annotation of that reply.
 */
function Reply(props: { mark: string; children: JSX.Element }) {
	return (
		<div class="grid grid-cols-[minmax(0,1fr)_18px] items-end gap-x-1.5">
			<div class="flex min-w-0 items-end">
				{props.children}
				<span class="mb-[12.5px] ml-1 h-0 min-w-2 flex-1 border-t border-dashed border-brand/35" />
			</div>
			<Mark class="mb-1">{props.mark}</Mark>
		</div>
	);
}

/** The evening of texts. Each reply carries the mark of its note in the rail. */
function PhoneWindow() {
	// Sent bubbles stop at the rail (18px mark + 6px gap), so the rail is its own lane.
	const sent = "mr-6 ml-auto max-w-[84%] rounded-[18px] rounded-br-[5px] bg-[#0a84ff] px-3 py-2 text-pretty text-white";
	const received = "max-w-[88%] rounded-[18px] rounded-bl-[5px] bg-raised px-3 py-2 text-pretty";

	return (
		<div
			aria-hidden="true"
			class="w-full max-w-[300px] overflow-hidden rounded-[30px] border border-line-strong bg-[#0d0d0c] p-2 shadow-[0_40px_100px_-30px_rgba(0,0,0,0.95)]"
		>
			<div class="rounded-[24px] bg-panel">
				<div class="flex flex-col items-center gap-1 border-b border-line pt-5 pb-3">
					<img alt="" class="size-10 rounded-full" height="40" src={BRAND.icon} width="40" />
					<span class="text-[11px] text-muted">eryn</span>
				</div>
				<div class="flex flex-col gap-1.5 p-3.5 text-[13px] leading-[1.4]">
					<span class="mb-1 text-center text-[10px] text-faint">iMessage · Today 6:42 PM</span>
					<p class={sent}>when does the farmers market open saturday?</p>
					<Reply mark={NOTES.lookup.mark}>
						<p class={received}>8am at the plaza, until 1pm.</p>
					</Reply>

					<p class={`mt-2 ${sent}`}>am I free then?</p>
					<Reply mark={NOTES.apps.mark}>
						<p class={received}>Until brunch with Sam at 11.</p>
					</Reply>

					<p class={`mt-2 ${sent}`}>email Sam I'll be 15 min late</p>
					<Reply mark={NOTES.rules.mark}>
						<div class="min-w-0 rounded-[16px] rounded-bl-[5px] border border-line bg-canvas p-2.5">
							<p class="flex items-center gap-1.5 text-[12.5px] font-semibold">
								<Icon class="size-3.5 flex-none text-warning" name="shield" />
								Send an email to Sam?
							</p>
							<div class="mt-2 flex flex-wrap gap-1.5 text-[11.5px] font-medium">
								<span class="rounded-md bg-success/20 px-2 py-1 whitespace-nowrap text-success">Allow once</span>
								<span class="rounded-md bg-raised px-2 py-1">Always</span>
								<span class="rounded-md bg-raised px-2 py-1 text-[#f08b83]">Block</span>
							</div>
						</div>
					</Reply>

					<p class={`mt-2 ${sent}`}>add tomatoes to the shopping list</p>
					<Reply mark={NOTES.memory.mark}>
						<p class={received}>Added. That's 6 things on the list.</p>
					</Reply>

					<p class={`mt-2 ${sent}`}>did the video on my desktop finish exporting?</p>
					<Reply mark={NOTES.computer.mark}>
						<p class={received}>Yes, 4 minutes ago. It's in your Movies folder.</p>
					</Reply>
				</div>
			</div>
		</div>
	);
}

export function ThreadLanding() {
	return (
		<div class="min-h-screen overflow-x-clip bg-canvas text-ink">
			<SkipLink target="main" />
			<header class="sticky top-0 z-40 border-b border-line bg-canvas/90 backdrop-blur-md">
				<div class="mx-auto flex h-14 w-full max-w-[1280px] items-center justify-between gap-6 px-5 sm:px-8">
					<Brand />
					<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.sm}`} href={CONSOLE} location="nav">
						Get started
					</Action>
				</div>
			</header>

			<main id="main">
				<section class="relative isolate border-b border-line" id="hero">
					<div aria-hidden="true" class="bp-grid bp-fade absolute inset-0 -z-10" />
					<div class="mx-auto grid w-full max-w-[1280px] gap-14 px-5 pt-16 pb-20 sm:px-8 sm:pt-20 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-16 lg:pt-24 lg:pb-28">
						<div class="min-w-0">
							<h1 class="max-w-[15ch] text-[clamp(2.5rem,6vw,5rem)] font-semibold leading-[1] tracking-[-0.05em] text-balance">
								Your own AI agent, <span class="text-brand">a message away.</span>
							</h1>
							<p class="mt-6 max-w-[42ch] text-[16px] leading-[1.65] text-muted">{LEDE}</p>
							<div class="mt-9 flex flex-wrap gap-2">
								<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.md}`} href={CONSOLE} location="hero">
									Get started <Icon name="arrow-right" />
								</Action>
								<Action
									analytics="repository_clicked"
									class={`${BUTTON.outline} ${BUTTON.md}`}
									href={REPOSITORY}
									location="hero"
								>
									<Icon name="github" /> View source
								</Action>
							</div>
						</div>

						<FlowDiagram />
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-20 sm:px-8 lg:py-28" id="setup">
					<SectionHead label="Setup" title="Three steps to your first reply.">
						Sign in with your email. A checklist walks you through the rest.
					</SectionHead>
					<ol class="mt-10 grid gap-4 lg:grid-cols-3 lg:grid-rows-[auto_auto]">
						<ConnectorStep />
						<InferenceStep />
						<HelloStep />
					</ol>
				</section>

				<section class="border-y border-line bg-page" id="capabilities">
					<div class="mx-auto w-full max-w-[1280px] px-5 py-20 sm:px-8 lg:py-28">
						<SectionHead label="Once it's running" title="Then just ask.">
							An evening of texts. Each number marks something eryn did.
						</SectionHead>
						<figure class="mt-10 grid gap-10 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-16">
							<div class="flex items-start justify-center lg:justify-start">
								<PhoneWindow />
							</div>
							{/*
							 * At lg the notes stretch to the phone's height and split it into
							 * five equal rows, starting below the phone's header, so each note
							 * sits roughly level with the reply it marks. A row that needs more
							 * room grows rather than overflowing into the next.
							 */}
							<figcaption class="mx-auto w-full min-w-0 max-w-[36rem] lg:mx-0 lg:flex lg:max-w-none lg:flex-col lg:pt-36">
								<span class="sr-only">
									An iMessage conversation with eryn. Each numbered note explains what eryn did in that reply.
								</span>
								<ol class="divide-y divide-line border-y border-line lg:grid lg:flex-1 lg:grid-rows-[repeat(5,1fr)]">
									{EVENING_NOTES.map((note) => (
										<li class="flex items-center py-5 lg:py-3 xl:py-5">
											<Annotation note={note} />
										</li>
									))}
								</ol>
							</figcaption>
						</figure>
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-20 sm:px-8 lg:py-28" id="start">
					<SectionHead label="Where it runs" title="We host it, or you do." />
					{/*
					 * At md the two cards share two subgrid rows, so the footer hairlines
					 * stay level even when the self-hosted buttons wrap onto two lines.
					 */}
					<div class="mt-10 grid gap-4 md:grid-cols-2 md:grid-rows-[auto_auto] md:gap-y-0">
						<div class="flex min-w-0 flex-col rounded-[16px] border border-line-strong bg-panel p-6 sm:p-8 md:row-span-2 md:grid md:grid-rows-subgrid md:gap-0">
							<div>
								<Label>Hosted</Label>
								<h3 class="mt-3 text-[20px] font-semibold tracking-[-0.03em] text-balance">We run it for you</h3>
								<p class="mt-2 mb-8 max-w-[46ch] text-[14px] leading-[1.65] text-muted">
									Nothing to install or maintain. Sign in with your email to start setup.
								</p>
							</div>
							<div class="mt-auto flex flex-wrap content-start gap-2 border-t border-line pt-6">
								<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.md}`} href={CONSOLE} location="cta">
									Get started <Icon name="arrow-right" />
								</Action>
							</div>
						</div>

						<div class="flex min-w-0 flex-col rounded-[16px] border border-line bg-canvas p-6 sm:p-8 md:row-span-2 md:grid md:grid-rows-subgrid md:gap-0">
							<div>
								<Label>Self-hosted</Label>
								<h3 class="mt-3 text-[20px] font-semibold tracking-[-0.03em] text-balance">
									Run it on your own Cloudflare account
								</h3>
								<p class="mt-2 max-w-[46ch] text-[14px] leading-[1.65] text-muted">
									The Deploy button copies the code to your GitHub and sets it up in your Cloudflare account. Your copy
									runs separately from ours.
								</p>
								<p class={`mt-4 mb-8 ${TAG}`}>Workers · Durable Objects · D1 · R2</p>
							</div>
							<div class="mt-auto flex flex-wrap content-start gap-2 border-t border-line pt-6">
								<Action analytics="deploy_clicked" class={`${BUTTON.outline} ${BUTTON.md}`} href={DEPLOY} location="cta">
									Deploy to Cloudflare <Icon name="external" />
								</Action>
								<Action
									analytics="self_hosting_guide_clicked"
									class={`${BUTTON.ghost} ${BUTTON.md}`}
									href={SELF_HOSTING}
									location="cta"
								>
									Self-hosting guide <Icon name="arrow-right" />
								</Action>
							</div>
						</div>
					</div>
				</section>
			</main>

			<Footer class="border-t border-line font-mono text-faint" link="text-muted transition-colors hover:text-ink" width="max-w-[1280px]" />
		</div>
	);
}