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
 *   visual is an empty conversation, waiting for its first message.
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
		body: "You decide who may talk to it and what needs your OK. Anything your rules say to ask about waits for a yes, and only the person who asked can give it.",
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
		body: "Pair your own computer and it can run things there. It's opt-in, and you can revoke its access at any time.",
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
		<div class="grid gap-4 border-b border-line pb-6 md:grid-cols-[12rem_minmax(0,1fr)]">
			<Label class="md:pt-2">{props.label}</Label>
			<div class="min-w-0">
				<h2 class="text-[clamp(1.5rem,3vw,2.25rem)] font-semibold leading-[1.1] tracking-[-0.035em] text-balance">
					{props.title}
				</h2>
				{props.children ? <p class="mt-3 max-w-[62ch] text-[14px] leading-[1.7] text-muted">{props.children}</p> : null}
			</div>
		</div>
	);
}

function Annotation(props: { note: Note }) {
	return (
		<div class="flex items-start gap-3">
			<Mark class="mt-px">{props.note.mark}</Mark>
			<div class="min-w-0">
				<p class="text-[13.5px] font-semibold leading-[18px] tracking-[-0.01em] text-ink">{props.note.plain}</p>
				<p class="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">{props.note.part}</p>
				<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">{props.note.body}</p>
			</div>
		</div>
	);
}

/**
 * The hero object: a brand-new conversation with eryn, nothing sent yet. The
 * setup section below is how you get here; step 3 fills it in.
 */
function EmptyChat() {
	return (
		<div
			aria-hidden="true"
			class="w-full min-w-0 overflow-hidden rounded-[18px] border border-line-strong bg-panel shadow-[0_40px_80px_-40px_rgba(0,0,0,0.9)] lg:ml-auto lg:max-w-[28rem]"
		>
			<div class="flex items-center gap-2.5 border-b border-line px-5 py-3.5">
				<img alt="" class="size-6 flex-none rounded-md object-cover" height="24" src={BRAND.icon} width="24" />
				<span class="text-[13.5px] font-semibold tracking-[-0.02em]">eryn</span>
				<span class="ml-auto inline-flex items-center gap-1.5">
					<span class="size-1.5 rounded-full bg-success" />
					<Label>online</Label>
				</span>
			</div>

			<div class="flex flex-col items-center px-6 pt-14 pb-12 text-center">
				<img
					alt=""
					class="size-16 rounded-[18px] object-cover shadow-[0_0_0_1px_rgba(255,255,255,0.08)]"
					height="64"
					src={BRAND.icon}
					width="64"
				/>
				<p class="mt-4 text-[17px] font-semibold tracking-[-0.025em]">eryn</p>
				<p class="mt-1 text-[12.5px] text-muted">Your agent</p>
				<p class="mt-8 max-w-[26ch] text-[12.5px] leading-[1.6] text-faint">
					This is the start of your conversation. Say hello.
				</p>
			</div>

			<div class="border-t border-line p-3">
				<div class="flex h-11 items-center gap-3 rounded-[12px] border border-line-strong bg-canvas pr-1.5 pl-4 text-[13.5px]">
					<span class="min-w-0 flex-1 truncate text-ink">
						hey eryn
						<span class="ml-px inline-block h-[15px] w-px translate-y-[3px] bg-brand" />
					</span>
					<span class="grid size-8 flex-none place-items-center rounded-[9px] bg-brand text-canvas">
						<Icon class="size-3.5" name="arrow-right" />
					</span>
				</div>
			</div>
		</div>
	);
}

/** One setup step: what to do in words, then what it looks like. */
function StepCard(props: { step: number; title: string; body: string; children: JSX.Element }) {
	return (
		<li class="flex min-w-0 flex-col rounded-[16px] border border-line-strong bg-panel">
			<div class="px-5 pt-5 pb-5 sm:px-6">
				<span class="inline-flex items-center gap-2">
					<span
						aria-hidden="true"
						class="grid size-6 place-items-center rounded-full border border-brand/60 font-mono text-[11px] text-brand"
					>
						{props.step}
					</span>
					<Label>{`Step ${props.step}`}</Label>
				</span>
				<h3 class="mt-4 text-[18px] font-semibold tracking-[-0.025em]">{props.title}</h3>
				<p class="mt-2 text-[13.5px] leading-[1.65] text-muted">{props.body}</p>
			</div>
			<div class="mt-auto border-t border-line bg-canvas/40 px-5 py-5 sm:px-6">{props.children}</div>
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
					<span class="ml-auto flex-none font-mono text-[10px] uppercase tracking-[0.12em] text-faint">via SendBlue</span>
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
						<span class="font-mono text-[10px] uppercase tracking-[0.1em] text-faint">{provider.how}</span>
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
				<Label>Model</Label>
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
					<div class="mx-auto grid w-full max-w-[1280px] gap-12 px-5 pt-20 pb-20 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:pt-28 lg:pb-24">
						<div class="min-w-0">
							<Label>{TAGLINE}</Label>
							<h1 class="mt-6 max-w-[15ch] text-[clamp(2.5rem,6vw,4.75rem)] font-semibold leading-[1] tracking-[-0.05em] text-balance">
								Your own AI agent, <span class="text-brand">a message away.</span>
							</h1>
							<p class="mt-6 max-w-[44ch] text-[15px] leading-[1.7] text-muted">{LEDE}</p>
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
							<p class="mt-5 font-mono text-[11px] uppercase tracking-[0.12em] text-faint">
								Built on OpenCode · source on GitHub
							</p>
						</div>

						<EmptyChat />
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="setup">
					<SectionHead label="Setting up" title="Three steps to your first reply.">
						Sign in with your email; the console has a checklist for the rest.
					</SectionHead>
					<ol class="mt-10 grid gap-4 lg:grid-cols-3">
						<ConnectorStep />
						<InferenceStep />
						<HelloStep />
					</ol>
				</section>

				<section class="border-y border-line bg-page" id="capabilities">
					<div class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8">
						<SectionHead label="Once it's running" title="Then just ask.">
							One evening of texts with eryn. Each number marks something it did.
						</SectionHead>
						<figure class="mt-12 grid gap-10 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-center lg:gap-16">
							<div class="flex justify-center lg:justify-start">
								<PhoneWindow />
							</div>
							<figcaption class="min-w-0">
								<span class="sr-only">
									An iMessage conversation with eryn, annotated with what the agent does at each reply.
								</span>
								<ol class="divide-y divide-line border-y border-line">
									{EVENING_NOTES.map((note) => (
										<li class="py-5">
											<Annotation note={note} />
										</li>
									))}
								</ol>
							</figcaption>
						</figure>
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="start">
					<SectionHead label="Where it runs" title="We host it, or you do." />
					<div class="mt-10 grid gap-4 md:grid-cols-2">
						<div class="flex min-w-0 flex-col rounded-[16px] border border-line-strong bg-panel p-6 sm:p-8">
							<Label>Hosted</Label>
							<h3 class="mt-4 text-[20px] font-semibold tracking-[-0.03em]">We run it for you</h3>
							<p class="mt-2 max-w-[46ch] text-[13.5px] leading-[1.65] text-muted">
								Nothing to install or keep running. Sign in and you're on step one.
							</p>
							<div class="mt-8 flex flex-wrap gap-2 md:mt-auto md:pt-8">
								<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.md}`} href={CONSOLE} location="cta">
									Get started <Icon name="arrow-right" />
								</Action>
							</div>
						</div>

						<div class="flex min-w-0 flex-col rounded-[16px] border border-line bg-canvas p-6 sm:p-8">
							<Label>Self-hosted</Label>
							<h3 class="mt-4 text-[20px] font-semibold tracking-[-0.03em] text-balance">
								Deploy to your own Cloudflare account
							</h3>
							<p class="mt-2 max-w-[46ch] text-[13.5px] leading-[1.65] text-muted">
								The Deploy button copies the code to your GitHub and sets everything up on your Cloudflare account.
								Your copy shares nothing with ours except the code.
							</p>
							<p class="mt-4 font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">
								Workers · Durable Objects · D1 · R2
							</p>
							<div class="mt-8 flex flex-wrap gap-2 md:mt-auto md:pt-8">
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