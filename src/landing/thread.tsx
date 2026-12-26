import type { JSX } from "@solidjs/web";

import { BRAND } from "../public";
import { CONSOLE, REPOSITORY } from "./content";
import { DeployButton } from "./deploy";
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
 * - What your agent can do: one annotated iMessage evening. It owns looking things
 *   up, connected apps, rules and approvals, memory and paired computers.
 * - Start: hosted or self-hosted. It owns where it runs, the Cloudflare parts
 *   and the self-hosting guide.
 *
 * Plain language leads; technical names appear only as small mono tags. The
 * `brand` token is the only accent.
 */

const LEDE =
	"Connect Eryn to the tools and services you already use. Send it a message, and let it get to work.";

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
		plain: "Finds answers",
		part: "the web",
		body: "When Eryn doesn't know something, it searches the web instead of guessing.",
	},
	apps: {
		mark: "2",
		plain: "Works with your apps",
		part: "connected apps · MCP",
		body: "Connect apps like your calendar, and Eryn signs in as whoever is asking, so it sees your calendar and not someone else's.",
	},
	rules: {
		mark: "3",
		plain: "Asks before acting",
		part: "your rules",
		body: "You decide who can talk to Eryn and what needs approval, and it asks in the chat, where only the person who asked can answer.",
	},
	memory: {
		mark: "4",
		plain: "Remembers your work",
		part: "workspace",
		body: "Eryn keeps notes and files for each conversation, so your list is still there next week.",
	},
	computer: {
		mark: "5",
		plain: "Uses your computer",
		part: "paired computer",
		body: "Pair a computer and Eryn can run tasks on it, with access that's optional and yours to revoke at any time.",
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
const TAG = "font-mono text-[0.625rem] uppercase tracking-[0.12em] text-faint";

/** A mono section label. The colour is its own prop: a second `text-*` class would not reliably win. */
function Label(props: { children: JSX.Element; class?: string; tone?: string }) {
	return (
		<span class={`font-mono text-[0.6875rem] uppercase tracking-[0.14em] ${props.tone ?? "text-faint"} ${props.class ?? ""}`}>
			{props.children}
		</span>
	);
}

/** A numbered callout mark. */
function Mark(props: { children: string; class?: string }) {
	return (
		<span
			class={`inline-grid size-[1.125rem] flex-none place-items-center rounded-full border border-brand/60 bg-canvas font-mono text-[0.625rem] text-brand ${props.class ?? ""}`}
		>
			<span class="mark-glyph">{props.children}</span>
		</span>
	);
}

function SectionHead(props: { label: string; title: string; children?: JSX.Element }) {
	return (
		<div class="grid gap-4 border-b border-line pb-8 md:grid-cols-[12rem_minmax(0,1fr)] md:items-baseline" data-reveal>
			<Label class="rv">{props.label}</Label>
			<div class="rv min-w-0" style={delay(0.08)}>
				<h2 class="text-[clamp(1.75rem,3.4vw,2.5rem)] font-semibold leading-[1.1] tracking-[-0.035em] text-balance">
					{props.title}
				</h2>
				{props.children ? <p class="mt-3 max-w-[60ch] text-[0.9375rem] leading-[1.65] text-muted">{props.children}</p> : null}
			</div>
		</div>
	);
}

/**
 * One note beside the phone, with its mark centred against the whole note so
 * the note can be centred on its reply. Below xl the name and its tag share a
 * line above the body, which keeps each note short enough to fit between its
 * neighbours; at xl the name sits in its own column so the body keeps a
 * readable line length.
 */
function Annotation(props: { note: Note }) {
	return (
		<div class="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-x-3 xl:grid-cols-[auto_13rem_minmax(0,1fr)] xl:gap-x-6">
			<Mark class="row-span-2 self-center xl:row-span-1">{props.note.mark}</Mark>
			<div class="flex min-w-0 flex-wrap items-baseline gap-x-2.5 xl:block">
				<p class="text-[0.875rem] font-semibold leading-[1.375rem] tracking-[-0.01em] text-ink">{props.note.plain}</p>
				<p class={`xl:mt-0.5 ${TAG}`}>{props.note.part}</p>
			</div>
			<p class="col-start-2 mt-1.5 max-w-[60ch] text-[0.875rem] leading-[1.375rem] text-pretty text-muted lg:max-w-[68ch] xl:col-start-3 xl:mt-0 xl:max-w-[60ch]">
				{props.note.body}
			</p>
		</div>
	);
}

/** An inline style setting an element's motion delay, in seconds. */
function delay(seconds: number): string {
	return `--d:${seconds.toFixed(2)}s`;
}

/** A mono note sized for the diagram's narrow chips. Not uppercased, and it wraps rather than clips at 360px. */
const NOTE = "font-mono text-[0.625rem] leading-[0.875rem] tracking-[0.02em] text-faint";

/** The glow the hero loop fades in over a chip or the agent card. Dark until animated. */
const LIT = "flow-lit pointer-events-none absolute -inset-px rounded-[inherit] border";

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

/**
 * One connection or tool. `pulse` is which of the loop's four pulses lights
 * it: connection n starts pulse n, and that pulse ends at the next tool round,
 * so each message crosses from one column to the other on its way through.
 */
function EndpointChip(props: { endpoint: Endpoint; side: "in" | "out"; pulse: number; enter: number }) {
	return (
		<li
			class="enter-pop relative flex min-w-0 items-center gap-2 rounded-[10px] border border-line bg-canvas px-2.5 py-2.5 sm:gap-2.5 sm:px-3"
			style={`${delay(props.enter)};--n:${props.pulse}`}
		>
			<span class={`${LIT} flow-${props.side} border-brand/60 bg-brand/[0.08] shadow-[0_0_24px_-6px_var(--color-brand)]`} />
			<span class="relative grid size-4 flex-none place-items-center">{props.endpoint.icon()}</span>
			<span class="relative min-w-0">
				<span class="block text-[0.8125rem] font-semibold leading-[1.125rem] tracking-[-0.01em] text-ink">
					{props.endpoint.name}
				</span>
				{props.endpoint.note ? <span class={`block text-pretty ${NOTE}`}>{props.endpoint.note}</span> : null}
			</span>
		</li>
	);
}

/** A group heading inside the diagram: `Connections` or `Tools`. */
function FlowHead(props: { children: string; enter: number }) {
	return (
		<div class="enter-fade mb-2.5" style={delay(props.enter)}>
			<Label tone="text-brand">{props.children}</Label>
		</div>
	);
}

/**
 * A message travelling along a line. The wrapper covers the line's box and
 * the loop translates it by percentages of that box, so the dot follows the
 * line at any width while only `transform` moves.
 */
function Dot(props: { path: string }) {
	return (
		<span class={`flow-dot ${props.path} pointer-events-none absolute inset-0`}>
			<span class="absolute -top-[3px] -left-[3px] size-[6px] rounded-full bg-brand shadow-[0_0_10px_2px_var(--color-brand)]" />
		</span>
	);
}

/**
 * The vertical stem between a group and the agent, with a short note on the
 * side saying what travels along it. The arrowhead points down.
 */
function Stem(props: { children: string; path: string; enter: number }) {
	return (
		<div class="relative flex flex-col items-center">
			<span class="enter-draw relative h-5 w-px bg-linear-to-b from-line-strong to-brand/70" style={delay(props.enter)}>
				<Dot path={props.path} />
			</span>
			<span class="enter-fade -mt-[7px]" style={delay(props.enter + 0.1)}>
				<Icon class="size-3 text-brand" name="chevron-down" />
			</span>
			<span
				class={`enter-fade absolute top-1/2 left-[calc(50%+14px)] max-w-[calc(50%-14px)] -translate-y-1/2 ${NOTE}`}
				style={delay(props.enter + 0.1)}
			>
				{props.children}
			</span>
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
 *
 * On load it builds itself top to bottom; then it loops, carrying one message
 * at a time from a connection, through the agent, out to a tool. It stops off
 * screen, and the loop only runs when reduced motion is not requested.
 */
function FlowDiagram() {
	return (
		<figure class="flow enter relative w-full min-w-0 max-w-[32rem] lg:ml-auto lg:max-w-[30rem]" data-flow style={delay(0.15)}>
			<figcaption class="sr-only">
				How Eryn works: messages arrive from Discord, iMessage (through SendBlue), other apps through webhooks, and
				other agents through MCP. Each one starts an agent that can use your apps through MCP, OpenCode plugins, a
				computer you've paired, and its own files.
			</figcaption>
			<div
				aria-hidden="true"
				class="rounded-[18px] border border-line-strong bg-panel p-4 shadow-[0_40px_80px_-40px_rgba(0,0,0,0.9)] sm:p-5"
			>
				<FlowHead enter={0.3}>Connections</FlowHead>
				<ul class="grid grid-cols-2 gap-2">
					{WAYS_IN.map((endpoint, index) => (
						<EndpointChip endpoint={endpoint} enter={0.38 + index * 0.06} pulse={index} side="in" />
					))}
					<li
						class="enter-pop col-span-2 flex min-w-0 items-center gap-2 rounded-[10px] border border-dashed border-line-strong px-2.5 py-2 sm:gap-2.5 sm:px-3"
						style={delay(0.62)}
					>
						<Icon class="size-4 flex-none text-faint" name="plus" />
						<span class="min-w-0 text-[0.78125rem] leading-[1.4] text-muted">And more</span>
					</li>
				</ul>

				{/* The funnel: its ends sit over the centres of the two columns (25% less half the 8px gap, less half the 1px line). */}
				<div
					class="enter-draw relative mx-[calc(25%-2.5px)] h-3 rounded-b-[10px] border-x border-b border-line-strong"
					style={delay(0.72)}
				>
					<Dot path="flow-funnel-left" />
					<Dot path="flow-funnel-right" />
				</div>
				<Stem enter={0.82} path="flow-stem-in">
					starts an agent
				</Stem>

				<div
					class="enter-pop relative mt-1 rounded-[14px] border border-brand/50 bg-brand/[0.07] p-4 shadow-[0_0_40px_-12px_var(--color-brand)]"
					style={delay(0.95)}
				>
					<span class={`${LIT} enter-flare border-brand shadow-[inset_0_0_32px_-8px_var(--color-brand)]`} style={delay(1.1)} />
					<span class={`${LIT} flow-agent border-brand/90 bg-brand/[0.06] shadow-[inset_0_0_28px_-10px_var(--color-brand)]`} />
					<div class="relative flex items-center gap-3">
						<img alt="" class="size-9 flex-none rounded-[10px] object-cover" height="36" src={BRAND.icon} width="36" />
						<div class="min-w-0 flex-1">
							<p class="flex min-w-0 items-baseline gap-2 text-[0.9375rem] font-semibold tracking-[-0.02em]">
								Eryn
								<span class={`${TAG} min-w-0 truncate font-normal`}>OpenCode agent</span>
							</p>
							<p class="mt-0.5 text-[0.78125rem] leading-[1.45] text-muted">
								Does the work, then replies in the conversation.
							</p>
						</div>
						<span class="relative flex size-2 flex-none max-[380px]:hidden">
							<span class="flow-ping absolute inset-0 rounded-full bg-brand/60" />
							<span class="relative size-2 rounded-full bg-brand" />
						</span>
					</div>
					{/* While it works, a bar sweeps along the card's bottom edge. */}
					<span class="pointer-events-none absolute inset-x-6 bottom-0 h-px overflow-hidden">
						<span class="flow-sweep block h-full w-full bg-linear-to-r from-transparent via-brand to-transparent" />
					</span>
				</div>

				<div class="mt-1">
					<Stem enter={1.2} path="flow-stem-out">
						can use
					</Stem>
				</div>
				{/* The fan: the mirror of the funnel, with an arrowhead into each column. */}
				<div
					class="enter-draw relative mx-[calc(25%-2.5px)] h-3 rounded-t-[10px] border-x border-t border-line-strong"
					style={delay(1.3)}
				>
					<Dot path="flow-fan-left" />
					<Dot path="flow-fan-right" />
				</div>
				<div class="enter-fade -mt-1 mb-1 grid grid-cols-2 justify-items-center gap-2" style={delay(1.38)}>
					<Icon class="size-3 text-line-strong" name="chevron-down" />
					<Icon class="size-3 text-line-strong" name="chevron-down" />
				</div>

				<FlowHead enter={1.4}>Tools</FlowHead>
				<ul class="grid grid-cols-2 gap-2">
					{WAYS_OUT.map((endpoint, index) => (
						<EndpointChip endpoint={endpoint} enter={1.45 + index * 0.06} pulse={(index + 3) % 4} side="out" />
					))}
				</ul>
			</div>
			<button aria-label="Pause animation" class="flow-pause" data-flow-toggle type="button">
				<Icon class="flow-pause-icon size-3.5" name="pause" />
				<Icon class="flow-play-icon size-3.5" name="play" />
			</button>
		</figure>
	);
}
/**
 * One setup step: what to do in words, then what it looks like. At lg the
 * cards share two subgrid rows, so the dividers line up across all three and
 * each visual gets the same height to sit centred in.
 */
function StepCard(props: { step: number; title: string; body: string; children: JSX.Element }) {
	return (
		<li
			class="rv flex min-w-0 flex-col overflow-hidden rounded-[16px] border border-line-strong bg-panel lg:row-span-2 lg:grid lg:grid-rows-subgrid lg:gap-0"
			data-reveal
			style={delay((props.step - 1) * 0.1)}
		>
			<div class="p-5 sm:p-6">
				<Label>{`Step ${props.step}`}</Label>
				<h3 class="mt-3 text-[1.125rem] font-semibold tracking-[-0.025em]">{props.title}</h3>
				<p class="mt-2 max-w-[48ch] text-[0.84375rem] leading-[1.65] text-muted">{props.body}</p>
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
			body="Connect with Discord, iMessage, a webhook and have Eryn meet you where you already are"
			step={1}
			title="Add Connection"
		>
			<ul aria-label="Chat apps" class="grid gap-2" role="list">
				<li class={`rv-pop ${row}`} style={delay(0.3)}>
					<span class={tile}>
						<BrandIcon class="size-4 text-discord" name="discord" />
					</span>
					<div class="min-w-0">
						<p class="text-[0.84375rem] font-semibold">Discord</p>
						<p class="text-[0.75rem] text-muted">Mention @Eryn in a channel</p>
					</div>
					<span
						aria-hidden="true"
						class="rv-pop ml-auto inline-flex flex-none items-center gap-1 text-[0.75rem] text-success"
						style={delay(0.75)}
					>
						<Icon class="size-3.5" name="check" />
						Added
					</span>
				</li>
				<li class={`rv-pop ${row}`} style={delay(0.38)}>
					<span class={tile}>
						<BrandIcon class="size-4 text-success" name="imessage" />
					</span>
					<div class="min-w-0">
						<p class="text-[0.84375rem] font-semibold">iMessage</p>
						<p class="text-[0.75rem] text-muted">Text it like anyone else</p>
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
			title="Connect with AI model"
		>
			<ul aria-label="AI providers" class="flex flex-wrap gap-1.5" role="list">
				{PROVIDERS.map((provider, index) => (
					<li
						class={`rv-pop inline-flex min-h-8 items-center gap-2 whitespace-nowrap rounded-full border bg-panel px-3 py-1 text-[0.78125rem] ${
							index === 0 ? "border-brand/60" : "border-line"
						}`}
						style={delay(0.35 + index * 0.05)}
					>
						{index === 0 ? <Icon class="size-3 text-brand" name="check" /> : null}
						{provider.name}
						<span class={TAG}>{provider.how}</span>
					</li>
				))}
				<li
					class="rv-pop inline-flex min-h-8 items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3 py-1 text-[0.78125rem] text-muted"
					style={delay(0.35 + PROVIDERS.length * 0.05)}
				>
					<Icon class="size-3 flex-none" name="plus" />
					Any provider OpenCode supports
				</li>
			</ul>
			<div
				aria-hidden="true"
				class="rv mt-3 flex min-h-10 items-center gap-3 rounded-[10px] border border-line bg-panel px-3.5 py-1.5 text-[0.78125rem]"
				style={delay(0.7)}
			>
				<span class={TAG}>Model</span>
				<span class="min-w-0 flex-1 truncate text-ink">Your pick</span>
				<Icon class="size-3.5 flex-none text-faint" name="chevron-down" />
			</div>
		</StepCard>
	);
}

function HelloStep() {
	const sent = "ml-auto max-w-[80%] rounded-[16px] rounded-br-[5px] bg-imessage px-3 py-2 text-white";
	const received = "max-w-[84%] rounded-[16px] rounded-bl-[5px] bg-raised px-3 py-2";

	return (
		<StepCard body="Send Eryn a message and it will get to work" step={3} title="Say hello">
			<p class="sr-only">Example: you say @Eryn hello, and Eryn replies that it's set up and asks what to start with.</p>
			<div aria-hidden="true" class="mx-auto flex w-full max-w-[22rem] flex-col gap-1.5 text-[0.8125rem] leading-[1.4] sm:max-w-[28rem] lg:max-w-[22rem]">
				<span class="rv mb-1 text-center text-[0.625rem] text-faint" style={delay(0.3)}>
					Today 9:02 AM
				</span>
				<p class={`rv-pop origin-bottom-right ${sent}`} style={delay(0.5)}>
					@Eryn hello
				</p>
				<div class="relative flex items-end gap-2">
					<img
						alt=""
						class="rv-pop size-6 flex-none rounded-full"
						height="24"
						src={BRAND.icon}
						style={delay(0.65)}
						width="24"
					/>
					<Typing class="left-8" d={1.55} />
					<p class={`rv-pop origin-bottom-left ${received}`} style={delay(1.55)}>
						Hey! I'm all set up. What should we start with?
					</p>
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
function Reply(props: { mark: string; d: number; children: JSX.Element }) {
	return (
		<div class="grid grid-cols-[minmax(0,1fr)_1.125rem] items-center gap-x-1.5">
			<div class="relative flex min-w-0 items-end">
				<Typing d={props.d} />
				<div class="rv-pop flex min-w-0 flex-1 origin-bottom-left items-center" style={delay(props.d)}>
					{props.children}
					<span class="ml-1 h-0 min-w-2 flex-1 border-t border-dashed border-brand/35" />
				</div>
			</div>
			<span aria-hidden="true" class="relative grid" style={delay(props.d + 0.15)}>
				<span class="rv-ring absolute inset-0 rounded-full border border-brand" />
				<Mark class="rv-pop">{props.mark}</Mark>
			</span>
		</div>
	);
}

/**
 * The three dots that hold a reply's place before it lands at `d`. It sits
 * over the reply, so it takes no room of its own, and without motion it never
 * shows.
 */
function Typing(props: { d: number; class?: string }) {
	return (
		<span
			aria-hidden="true"
			class={`typing pointer-events-none absolute bottom-0 left-0 inline-flex h-[34px] items-center gap-[3px] rounded-[16px] rounded-bl-[5px] bg-raised px-3 ${props.class ?? ""}`}
			style={delay(props.d)}
		>
			{[0, 1, 2].map((index) => (
				<span class="size-[5px] rounded-full bg-muted" style={`--i:${index * 0.12}s`} />
			))}
		</span>
	);
}

/**
 * When each text in the evening lands once the phone scrolls in: the sent
 * message, a beat of typing, then the reply. The notes beside the phone use
 * the same times at lg, so each one appears with its reply.
 */
function sentAt(index: number): number {
	return 0.5 + index * 1.05;
}

function replyAt(index: number): number {
	return sentAt(index) + 1.05;
}

/**
 * The figure's rows at lg: 1 is the phone's header, 2 the timestamp, then a
 * sent row and a reply row for each text (3 and 4 for the first), and 13 the
 * phone's bottom padding. Each note sits in its reply's row, and a divider in
 * each sent row after the first, between two notes. Written out in full so
 * Tailwind sees the class names.
 */
const NOTE_ROWS = ["lg:row-start-4", "lg:row-start-6", "lg:row-start-8", "lg:row-start-10", "lg:row-start-12"];
const DIVIDER_ROWS = ["lg:row-start-5", "lg:row-start-7", "lg:row-start-9", "lg:row-start-11"];

/** The evening of texts. Each reply carries the mark of its note in the rail. */
function PhoneWindow() {
	// Sent bubbles stop at the rail (18px mark + 6px gap), so the rail is its own lane.
	// At lg the thread is a subgrid with no gaps: the sent bubbles carry the
	// spacing, so each reply's row holds only the reply and its centre is the mark's.
	const sent = "mr-6 ml-auto max-w-[84%] lg:mb-1.5 origin-bottom-right rounded-[18px] rounded-br-[5px] bg-imessage px-3 py-2 text-pretty text-white";
	const received = "max-w-[88%] rounded-[18px] rounded-bl-[5px] bg-raised px-3 py-2 text-pretty";

	return (
		<div class="rv w-full max-w-[300px] overflow-hidden rounded-[30px] border border-line-strong bg-[#0d0d0c] p-2 shadow-[0_40px_100px_-30px_rgba(0,0,0,0.95)] lg:row-span-full lg:grid lg:grid-rows-subgrid">
			<div class="rounded-[24px] bg-panel lg:row-span-full lg:grid lg:grid-rows-subgrid">
				<div class="flex flex-col items-center gap-1 border-b border-line pt-5 pb-3">
					<img alt="" class="size-10 rounded-full" height="40" src={BRAND.icon} width="40" />
					<span class="text-[0.6875rem] text-muted">Eryn</span>
				</div>
				<div class="flex flex-col gap-1.5 p-3.5 text-[0.8125rem] leading-[1.4] lg:row-[2/-1] lg:grid lg:grid-rows-subgrid lg:gap-0">
					<span class="rv mb-1 text-center text-[0.625rem] text-faint lg:mb-2.5" style={delay(0.25)}>
						iMessage · Today 6:42 PM
					</span>
					<p class={`rv-pop ${sent}`} style={delay(sentAt(0))}>
						<span class="sr-only">You: </span>when does the farmers market open saturday?
					</p>
					<Reply d={replyAt(0)} mark={NOTES.lookup.mark}>
						<p class={received}>
							<span class="sr-only">Eryn: </span>8am at the plaza, until 1pm.
						</p>
					</Reply>

					<p class={`rv-pop mt-2 lg:mt-3.5 ${sent}`} style={delay(sentAt(1))}>
						<span class="sr-only">You: </span>am I free then?
					</p>
					<Reply d={replyAt(1)} mark={NOTES.apps.mark}>
						<p class={received}>
							<span class="sr-only">Eryn: </span>Until brunch with Sam at 11.
						</p>
					</Reply>

					<p class={`rv-pop mt-2 lg:mt-3.5 ${sent}`} style={delay(sentAt(2))}>
						<span class="sr-only">You: </span>email Sam I'll be 15 min late
					</p>
					<Reply d={replyAt(2)} mark={NOTES.rules.mark}>
						<div class="min-w-0 rounded-[16px] rounded-bl-[5px] border border-line bg-canvas p-2.5">
							<p class="flex items-center gap-1.5 text-[0.78125rem] font-semibold">
								<span class="sr-only">Eryn: </span>
								<Icon class="size-3.5 flex-none text-warning" name="shield" />
								Send an email to Sam?
							</p>
							<div class="mt-2 flex flex-wrap gap-1.5 text-[0.71875rem] font-medium">
								<span class="rounded-md bg-success/20 px-2 py-1 whitespace-nowrap text-success">Allow once</span>
								<span class="rounded-md bg-raised px-2 py-1">Always</span>
								<span class="rounded-md bg-raised px-2 py-1 text-[#f08b83]">Block</span>
							</div>
						</div>
					</Reply>

					<p class={`rv-pop mt-2 lg:mt-3.5 ${sent}`} style={delay(sentAt(3))}>
						<span class="sr-only">You: </span>add tomatoes to the shopping list
					</p>
					<Reply d={replyAt(3)} mark={NOTES.memory.mark}>
						<p class={received}>
							<span class="sr-only">Eryn: </span>Added. That's 6 things on the list.
						</p>
					</Reply>

					<p class={`rv-pop mt-2 lg:mt-3.5 ${sent}`} style={delay(sentAt(4))}>
						<span class="sr-only">You: </span>did the video on my desktop finish exporting?
					</p>
					<Reply d={replyAt(4)} mark={NOTES.computer.mark}>
						<p class={received}>
							<span class="sr-only">Eryn: </span>Yes, 4 minutes ago. It's in your Movies folder.
						</p>
					</Reply>
				</div>
			</div>
		</div>
	);
}

export function ThreadLanding() {
	return (
		<div class="page-shell bg-canvas text-ink">
			<SkipLink target="main" />
			<header class="site-header sticky top-0 z-40 border-b border-line bg-canvas/90 backdrop-blur-md">
				<div class="mx-auto flex min-h-14 w-full max-w-[1280px] items-center justify-between gap-6 px-5 sm:px-8">
					<Brand />
					<nav aria-label="Primary" class="flex items-center">
						<Action analytics="landing_app_clicked" class={`${BUTTON.outline} ${BUTTON.sm}`} href={CONSOLE} location="nav">
							Sign in
						</Action>
					</nav>
				</div>
			</header>

			<div class="border-b border-line bg-panel" role="note">
				<p class="mx-auto w-full max-w-[1280px] px-5 py-3 text-[0.875rem] leading-[1.6] text-muted sm:px-8">
					<strong class="font-semibold text-ink">Eryn is deprecated.</strong> The hosted service no longer accepts new
					accounts, and its Discord bot is offline. Existing accounts can still sign in, and the source stays on{" "}
					<a class="text-ink underline underline-offset-2" href={REPOSITORY}>
						GitHub
					</a>
					.
				</p>
			</div>

			<main id="main" tabindex="-1">
				<section class="relative isolate border-b border-line" id="hero">
					<div aria-hidden="true" class="bp-grid bp-fade enter-fade absolute inset-0 -z-10" />
					<div class="mx-auto grid w-full max-w-[1280px] gap-14 px-5 pt-16 pb-20 sm:px-8 sm:pt-20 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-16 lg:pt-24 lg:pb-28">
						<div class="min-w-0">
							<h1 class="enter max-w-[15ch] text-[clamp(2.5rem,6vw,5rem)] font-semibold leading-[1] tracking-[-0.05em] text-balance">
								Your own AI agent, <span class="text-brand">where you are</span>
							</h1>
							<p class="enter mt-6 max-w-[42ch] text-[1rem] leading-[1.65] text-muted" style={delay(0.1)}>
								{LEDE}
							</p>
							<div class="enter mt-9 flex flex-wrap gap-2" style={delay(0.2)}>
								<Action
									analytics="landing_repository_clicked"
									class={`${BUTTON.primary} ${BUTTON.md}`}
									href={REPOSITORY}
									location="hero"
								>
									<Icon name="github" /> View source
								</Action>
								<Action analytics="landing_app_clicked" class={`${BUTTON.outline} ${BUTTON.md}`} href={CONSOLE} location="hero">
									Sign in
								</Action>
							</div>
						</div>

						<FlowDiagram />
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-20 sm:px-8 lg:py-28" id="setup">
					<SectionHead label="Setup" title="Get your agent up and running.">
						Log in with your email and link your existing tools and subscriptions
					</SectionHead>
					<ol class="mt-10 grid gap-4 lg:grid-cols-3 lg:grid-rows-[auto_auto]" role="list">
						<ConnectorStep />
						<InferenceStep />
						<HelloStep />
					</ol>
				</section>

				<section class="border-y border-line bg-page" id="capabilities">
					<div class="mx-auto w-full max-w-[1280px] px-5 py-20 sm:px-8 lg:py-28">
						<SectionHead label="What your agent can do" title="It gets things done.">
							From looking things up to managing your apps and getting work done on your computer, Eryn can do a lot
							from a simple conversation.
						</SectionHead>
						{/*
						 * At lg the phone and the notes share the figure's rows: the
						 * phone's header, the timestamp, then a row for each text, then
						 * the phone's bottom padding. The phone's thread and the notes
						 * are subgrids of those rows, so each note sits in the row of
						 * the reply it marks. A note takes no height there; it is centred
						 * on the row, so its mark is level with the reply's.
						 */}
						<figure
							class="evening mt-10 grid gap-10 lg:grid-cols-[300px_minmax(0,1fr)] lg:grid-rows-[repeat(13,auto)] lg:gap-x-16 lg:gap-y-0"
							data-reveal
						>
							<div class="flex items-start justify-center lg:row-span-full lg:grid lg:grid-rows-subgrid lg:justify-start">
								<PhoneWindow />
							</div>
							<figcaption class="mx-auto w-full min-w-0 max-w-[36rem] lg:row-span-full lg:mx-0 lg:grid lg:max-w-none lg:grid-rows-subgrid">
								<span class="sr-only">
									An iMessage conversation with Eryn. Each numbered note explains what Eryn did in that reply.
								</span>
								<ol
									class="notes max-lg:divide-y max-lg:divide-line max-lg:border-y max-lg:border-line lg:col-start-1 lg:row-span-full lg:grid lg:grid-rows-subgrid"
									data-reveal
									role="list"
								>
									{EVENING_NOTES.map((note, index) => (
										<li class={`flex items-center py-5 lg:relative lg:h-0 lg:self-center lg:py-0 ${NOTE_ROWS[index]}`}>
											<div
												class="rv-note w-full lg:absolute lg:inset-x-0 lg:top-0 lg:-translate-y-1/2"
												style={`${delay(index * 0.08)};--dl:${replyAt(index).toFixed(2)}s`}
											>
												<Annotation note={note} />
											</div>
										</li>
									))}
								</ol>
								{DIVIDER_ROWS.map((row) => (
									<span aria-hidden="true" class={`hidden h-px self-center bg-line lg:col-start-1 lg:block ${row}`} />
								))}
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
						<div
							class="rv flex min-w-0 flex-col rounded-[16px] border border-line-strong bg-panel p-6 sm:p-8 md:row-span-2 md:grid md:grid-rows-subgrid md:gap-0"
							data-reveal
						>
							<div>
								<Label>Hosted</Label>
								<h3 class="mt-3 text-[1.25rem] font-semibold tracking-[-0.03em] text-balance">Closed to new accounts</h3>
								<p class="mt-2 mb-8 max-w-[46ch] text-[0.875rem] leading-[1.65] text-muted">
									The hosted service is deprecated. If you already have an account, you can still sign in with your email.
								</p>
							</div>
							<div class="mt-auto flex flex-wrap content-start gap-2 border-t border-line pt-6">
								<Action analytics="landing_app_clicked" class={`${BUTTON.outline} ${BUTTON.md}`} href={CONSOLE} location="cta">
									Sign in
								</Action>
							</div>
						</div>

						<div
							class="rv flex min-w-0 flex-col rounded-[16px] border border-line bg-canvas p-6 sm:p-8 md:row-span-2 md:grid md:grid-rows-subgrid md:gap-0"
							data-reveal
							style={delay(0.1)}
						>
							<div>
								<Label>Self-hosted</Label>
								<h3 class="mt-3 text-[1.25rem] font-semibold tracking-[-0.03em] text-balance">
									Run it on your own Cloudflare account
								</h3>
								<p class="mt-2 max-w-[46ch] text-[0.875rem] leading-[1.65] text-muted">
									A guided deploy into your own Cloudflare account. Your data, your keys, and no one else in the
									middle.
								</p>
							</div>
							<div class="mt-auto flex flex-wrap content-start gap-2 border-t border-line pt-6">
								<DeployButton class={`${BUTTON.outline} ${BUTTON.md}`} location="cta">
									Deploy to Cloudflare <Icon name="external" />
								</DeployButton>
							</div>
						</div>
					</div>
				</section>
			</main>

			<Footer class="border-t border-line font-mono text-faint" link="text-muted transition-colors hover:text-ink" width="max-w-[1280px]" />
		</div>
	);
}