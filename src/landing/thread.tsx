import type { JSX } from "@solidjs/web";

import { BRAND } from "../public";
import { CONSOLE, DEPLOY, REPOSITORY, TAGLINE } from "./content";
import { BrandIcon, Icon } from "./icons";
import { Action, Brand, BUTTON, Footer, SkipLink } from "./parts";

/**
 * Thread, rebuilt around setup. The page follows one person from an empty
 * chat to an agent that does things, and each fact has one home:
 *
 * - Hero: the promise, and that it is open source and built on OpenCode. The
 *   visual is the payoff: a group chat handed to eryn that comes back as a
 *   plan, in a chat it was added to weeks ago.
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

const LEDE = "Set it up once in a chat app you already use. After that, you just send it a message.";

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
		body: "When a question needs something it doesn't know, it looks it up instead of guessing.",
	},
	apps: {
		mark: "2",
		plain: "It uses your apps",
		part: "connected apps · MCP",
		body: "Connect the apps you rely on, like your calendar. Some sign in as you, so it sees your calendar and no one else's.",
	},
	rules: {
		mark: "3",
		plain: "It asks before it acts",
		part: "your rules",
		body: "You decide who can talk to it and what needs your OK. Those requests wait for a yes, and only the person who asked can give it.",
	},
	memory: {
		mark: "4",
		plain: "It remembers",
		part: "workspace",
		body: "Each conversation keeps its own notes and files, so the list is still there next week.",
	},
	computer: {
		mark: "5",
		plain: "It can use your computer",
		part: "paired computer",
		body: "Pair your own computer and it can run things there. It's opt-in, and you can revoke access at any time.",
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

function Label(props: { children: JSX.Element; class?: string }) {
	return (
		<span class={`font-mono text-[11px] uppercase tracking-[0.14em] text-faint ${props.class ?? ""}`}>{props.children}</span>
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
 * One note beside the phone. Below xl it stacks; at xl the name sits in its
 * own column so the body keeps a readable line length.
 */
function Annotation(props: { note: Note }) {
	return (
		<div class="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-x-3 xl:grid-cols-[auto_13rem_minmax(0,1fr)] xl:gap-x-6">
			<Mark class="mt-0.5">{props.note.mark}</Mark>
			<div class="min-w-0">
				<p class="text-[14px] font-semibold leading-[22px] tracking-[-0.01em] text-ink">{props.note.plain}</p>
				<p class={`mt-0.5 ${TAG}`}>{props.note.part}</p>
			</div>
			<p class="col-start-2 mt-2 max-w-[52ch] text-[14px] leading-[22px] text-muted xl:col-start-3 xl:mt-0">
				{props.note.body}
			</p>
		</div>
	);
}

/** Someone in the hero's group chat. eryn's own avatar is its brand mark. */
function Person(props: { initial: string; name: string; children: JSX.Element }) {
	return (
		<div class="flex items-start gap-2.5">
			<span class="grid size-7 flex-none place-items-center rounded-full bg-raised text-[11px] font-semibold text-muted">
				{props.initial}
			</span>
			<div class="min-w-0">
				<p class="text-[12px] font-semibold leading-[16px] tracking-[-0.01em] text-muted">{props.name}</p>
				<p class="mt-0.5 text-[13px] leading-[1.45] text-ink">{props.children}</p>
			</div>
		</div>
	);
}

/** What eryn did between being asked and answering, done in order. */
const TRAIL: readonly string[] = [
	"Read 42 messages in this chat",
	"Compared flights for all three of you",
	"Found a place to stay that fits everyone",
];

/**
 * The hero object: a group chat where a long back-and-forth gets handed to
 * eryn and comes back as a plan. It shows the payoff, the work it did on the
 * way, and a header that says eryn joined weeks ago, so it reads as set up
 * once rather than set up now. The setup section below shows how.
 */
function PlanLanding() {
	return (
		<div class="w-full min-w-0 max-w-[32rem] lg:ml-auto lg:max-w-[30rem]">
			<p class="sr-only">
				Example: in a group chat planning a weekend away, Maya and Jonah can't agree on flights, so you ask eryn to turn
				the conversation into a plan. eryn reads the chat, compares flights, finds somewhere to stay, and replies with
				the plan as a file.
			</p>
			<div
				aria-hidden="true"
				class="overflow-hidden rounded-[18px] border border-line-strong bg-panel shadow-[0_40px_80px_-40px_rgba(0,0,0,0.9)]"
			>
				<div class="flex items-center gap-3 border-b border-line px-4 py-3 sm:px-5">
					<div class="min-w-0 flex-1">
						<p class="truncate text-[13.5px] font-semibold tracking-[-0.02em]">Weekend away</p>
						<p class="truncate text-[11.5px] text-faint">You, Maya, Jonah and eryn</p>
					</div>
					<span class="flex-none text-[11.5px] text-faint max-sm:hidden">eryn added 6 weeks ago</span>
				</div>

				<div class="flex flex-col gap-4 px-4 pt-5 pb-4 sm:px-5">
					<Person initial="M" name="Maya">
						so are we flying friday or saturday??
					</Person>
					<Person initial="J" name="Jonah">
						no idea, it's somewhere in the last 40 messages
					</Person>
					<Person initial="Y" name="You">
						<span class="text-brand">@eryn</span> can you turn this chat into an actual plan?
					</Person>

					<div class="flex items-start gap-2.5">
						<img alt="" class="size-7 flex-none rounded-full object-cover" height="28" src={BRAND.icon} width="28" />
						<div class="min-w-0 flex-1">
							<p class="flex items-center gap-2 text-[12px] font-semibold leading-[16px] tracking-[-0.01em]">
								eryn
								<span class={`${TAG} font-normal`}>agent</span>
							</p>

							<ol class="mt-2 grid gap-1.5 border-l border-line pl-3 text-[12px] leading-[1.45] text-muted">
								{TRAIL.map((step) => (
									<li class="flex items-start gap-2">
										<Icon class="mt-px size-3.5 flex-none text-faint" name="check" />
										<span class="min-w-0">{step}</span>
									</li>
								))}
							</ol>

							<p class="mt-3 text-[13px] leading-[1.45] text-ink">
								Here's the plan. Friday works for everyone, and it's the cheapest day to fly.
							</p>

							<div class="mt-2.5 rounded-[12px] border border-brand/45 bg-canvas p-3">
								<div class="flex items-center gap-2.5">
									<span class="grid size-8 flex-none place-items-center rounded-[9px] border border-brand/30 bg-brand/10 text-brand">
										<Icon class="size-4" name="file" />
									</span>
									<div class="min-w-0 flex-1">
										<p class="truncate text-[13px] font-semibold tracking-[-0.01em]">weekend-plan.md</p>
										<p class="truncate text-[11.5px] text-faint">Flights, where to stay, 3 days</p>
									</div>
								</div>
								<ul class="mt-3 grid gap-1 border-t border-line pt-3 text-[12px] leading-[1.45] text-muted">
									<li class="flex gap-3">
										<span class={`w-8 flex-none pt-px ${TAG}`}>Fri</span>
										<span class="min-w-0">Evening flight out, check in by 10</span>
									</li>
									<li class="flex gap-3">
										<span class={`w-8 flex-none pt-px ${TAG}`}>Sat</span>
										<span class="min-w-0">Old town, then the dinner Maya found</span>
									</li>
									<li class="flex gap-3">
										<span class={`w-8 flex-none pt-px ${TAG}`}>Sun</span>
										<span class="min-w-0">Late checkout, home by 8</span>
									</li>
								</ul>
							</div>
						</div>
					</div>
				</div>

				<div class="flex items-center gap-2 border-t border-line px-4 py-2.5 text-[11.5px] text-faint sm:px-5">
					<span class="inline-flex gap-0.5">
						<span class="size-1 rounded-full bg-faint motion-safe:animate-pulse" />
						<span class="size-1 rounded-full bg-faint motion-safe:animate-pulse [animation-delay:150ms]" />
						<span class="size-1 rounded-full bg-faint motion-safe:animate-pulse [animation-delay:300ms]" />
					</span>
					Maya is typing
				</div>
			</div>
		</div>
	);
}

/** One setup step: what to do in words, then what it looks like. */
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
			body="Put eryn where you already talk. Add it to a Discord server, or give it an iMessage number to text. Use one or both: it's the same agent in each."
			step={1}
			title="Add a connector"
		>
			<ul aria-label="Connectors" class="grid gap-2">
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
						<p class="text-[12px] text-muted">Text it like a person</p>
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
			body="Choose the AI that does the thinking, and the model it uses. It's your own account, so it's your usage and your bill."
			step={2}
			title="Connect inference"
		>
			<ul aria-label="Inference providers" class="flex flex-wrap gap-1.5">
				{PROVIDERS.map((provider, index) => (
					<li
						class={`inline-flex h-8 items-center gap-2 rounded-full border bg-panel px-3 text-[12.5px] ${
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
		<StepCard body="Send it a message. It replies right there, in the same chat." step={3} title="Say hello">
			<p class="sr-only">Example: you say hey, and eryn replies that it is set up and asks what to start with.</p>
			<div aria-hidden="true" class="flex flex-col gap-1.5 text-[13px] leading-[1.4]">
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

/** The evening of texts. Each reply carries the mark of its note. */
function PhoneWindow() {
	const sent = "ml-auto max-w-[78%] rounded-[18px] rounded-br-[5px] bg-[#0a84ff] px-3 py-2 text-white";
	const received = "max-w-[82%] rounded-[18px] rounded-bl-[5px] bg-raised px-3 py-2";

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
					<div class="flex items-end gap-1.5">
						<p class={received}>8am at the plaza, until 1pm.</p>
						<Mark class="mb-1">{NOTES.lookup.mark}</Mark>
					</div>

					<p class={`mt-2 ${sent}`}>am I free then?</p>
					<div class="flex items-end gap-1.5">
						<p class={received}>Until brunch with Sam at 11.</p>
						<Mark class="mb-1">{NOTES.apps.mark}</Mark>
					</div>

					<p class={`mt-2 ${sent}`}>email Sam I'll be 15 min late</p>
					<div class="flex items-end gap-1.5">
						<div class="max-w-[86%] rounded-[16px] rounded-bl-[5px] border border-line bg-canvas p-3">
							<p class="flex items-center gap-1.5 text-[12.5px] font-semibold">
								<Icon class="size-3.5 flex-none text-warning" name="shield" />
								Send an email to Sam?
							</p>
							<div class="mt-2.5 flex flex-wrap gap-1.5 text-[11.5px] font-medium">
								<span class="rounded-md bg-success/20 px-2 py-1 text-success">Allow once</span>
								<span class="rounded-md bg-raised px-2 py-1">Always</span>
								<span class="rounded-md bg-raised px-2 py-1 text-[#f08b83]">Block</span>
							</div>
						</div>
						<Mark class="mb-1">{NOTES.rules.mark}</Mark>
					</div>

					<p class={`mt-2 ${sent}`}>add tomatoes to the shopping list</p>
					<div class="flex items-end gap-1.5">
						<p class={received}>Added. That's 6 things on it.</p>
						<Mark class="mb-1">{NOTES.memory.mark}</Mark>
					</div>

					<p class={`mt-2 ${sent}`}>did the video on my desktop finish exporting?</p>
					<div class="flex items-end gap-1.5">
						<p class={received}>Yes, 4 minutes ago. It's in your Movies folder.</p>
						<Mark class="mb-1">{NOTES.computer.mark}</Mark>
					</div>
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
							<Label>{TAGLINE}</Label>
							<h1 class="mt-6 max-w-[15ch] text-[clamp(2.5rem,6vw,5rem)] font-semibold leading-[1] tracking-[-0.05em] text-balance">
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
							<div class="mt-12 max-w-[30rem] border-t border-line pt-5">
								<Label>Built on OpenCode · source on GitHub</Label>
							</div>
						</div>

						<PlanLanding />
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-20 sm:px-8 lg:py-28" id="setup">
					<SectionHead label="Setting up" title="Three steps to your first reply.">
						Sign in with your email; the console has a checklist for the rest.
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
							One evening of texts with eryn. Each number marks something it did.
						</SectionHead>
						<figure class="mt-12 grid gap-10 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-16">
							<div class="flex justify-center lg:justify-start">
								<PhoneWindow />
							</div>
							{/*
							 * At lg the notes stretch to the phone's height and split it into
							 * five equal rows, starting below the phone's header, so each note
							 * sits roughly level with the reply it marks.
							 */}
							<figcaption class="mx-auto w-full min-w-0 max-w-[36rem] lg:mx-0 lg:flex lg:max-w-none lg:flex-col lg:pt-36">
								<span class="sr-only">
									An iMessage conversation with eryn, annotated with what the agent does at each reply.
								</span>
								<ol class="divide-y divide-line border-y border-line lg:grid lg:flex-1 lg:grid-rows-5">
									{EVENING_NOTES.map((note) => (
										<li class="flex items-center py-5">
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
					<div class="mt-10 grid gap-4 md:grid-cols-2">
						<div class="flex min-w-0 flex-col rounded-[16px] border border-line-strong bg-panel p-6 sm:p-8">
							<Label>Hosted</Label>
							<h3 class="mt-3 text-[20px] font-semibold tracking-[-0.03em]">We run it for you</h3>
							<p class="mt-2 mb-8 max-w-[46ch] text-[14px] leading-[1.65] text-muted">
								Nothing to install or keep running. Sign in with your email and you're on step one.
							</p>
							<div class="mt-auto flex flex-wrap gap-2 border-t border-line pt-6">
								<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.md}`} href={CONSOLE} location="cta">
									Get started <Icon name="arrow-right" />
								</Action>
							</div>
						</div>

						<div class="flex min-w-0 flex-col rounded-[16px] border border-line bg-canvas p-6 sm:p-8">
							<Label>Self-hosted</Label>
							<h3 class="mt-3 text-[20px] font-semibold tracking-[-0.03em] text-balance">
								Run it on your own Cloudflare account
							</h3>
							<p class="mt-2 max-w-[46ch] text-[14px] leading-[1.65] text-muted">
								The Deploy button copies the code to your GitHub and sets it up on your Cloudflare account. Your copy
								shares nothing with ours but the code.
							</p>
							<p class={`mt-4 mb-8 ${TAG}`}>Workers · Durable Objects · D1 · R2</p>
							<div class="mt-auto flex flex-wrap gap-2 border-t border-line pt-6">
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