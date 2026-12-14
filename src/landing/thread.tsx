import type { JSX } from "@solidjs/web";

import { BRAND } from "../public";
import { CONSOLE, DEPLOY, FEATURES, REPOSITORY, STEPS, SUMMARY, TAGLINE } from "./content";
import { BrandIcon, Icon } from "./icons";
import type { IconName } from "./icons";
import { Action, Brand, BUTTON, Footer, SkipLink } from "./parts";

/**
 * Thread. One Discord conversation is the hero, set inside a quiet document
 * of hairlines and monospace labels. Numbered marks and leader lines point at
 * what happens behind each message, each note leading in plain language with
 * the technical name second. One violet accent, used for the marks and the
 * agent card.
 */

interface Note {
	readonly mark: string;
	/** What is happening, in plain language. */
	readonly plain: string;
	/** The name of the part doing it, for technical readers. */
	readonly part: string;
	readonly body: string;
}

const NOTES = {
	gateway: {
		mark: "1",
		plain: "Discord and iMessage arrive here",
		part: "gateway",
		body: "Someone mentions @eryn. Who they are, and the role they hold, decides what the agent may do for them.",
	},
	server: {
		mark: "2",
		plain: "The agent gets to work",
		part: "server · MCP",
		body: "OpenCode runs in this conversation's own project and uses the tools you connected, here GitHub and Linear.",
	},
	hub: {
		mark: "3",
		plain: "Your rules are checked",
		part: "hub",
		body: "Server-wide rules live here. Posting in another channel acts outside this conversation, so it needs a yes first.",
	},
	approval: {
		mark: "4",
		plain: "It asks before acting",
		part: "approval",
		body: "When a step needs permission, the agent asks right in the chat: Allow once, Always, or Block.",
	},
	machines: {
		mark: "5",
		plain: "Your own computer can help",
		part: "machines",
		body: "A computer you paired, running OpenCode with Eryn's plugin. It only takes work from servers you allow.",
	},
} as const satisfies Record<string, Note>;

const FIGURE_NOTES: readonly Note[] = [NOTES.gateway, NOTES.server, NOTES.hub, NOTES.approval];

const pad = (text: string, width: number) => text.padEnd(width, " ");

const DIAGRAM = [
	" Discord  ──────▶ Gateway ───┐",
	`${pad("", 29)}├──▶ Server ─── OpenCode, files, models`,
	" iMessage ──────▶ Webhook ───┘      │",
	`${pad("", 36)}├──▶ Hub ────── policy, events, MCP`,
	`${pad(" Browser  ──────▶ Control", 36)}│`,
	`${pad("", 36)}└──▶ Machines ─▶ your computers`,
].join("\n");

/** What the agent is built from, under the agent node in the hero card. */
const PARTS: readonly { icon: IconName; title: string; body: string; part: string }[] = [
	{ icon: "key", title: "Your model", body: "Your provider, your key", part: "bring your own" },
	{ icon: "plug", title: "Your tools", body: "The services you connect", part: "MCP · plugins" },
	{ icon: "shield", title: "Your rules", body: "Roles you choose decide access", part: "permission rules" },
];

const ANSWERS = [
	{
		label: "Allow once",
		class: "bg-[#248046] text-white",
		body: "Go ahead this time. The next time it comes up, the agent asks again.",
	},
	{
		label: "Always",
		class: "bg-raised text-ink",
		body: "Always in this session. The agent stops asking for the rest of the session.",
	},
	{
		label: "Block",
		class: "bg-raised text-[#f08b83]",
		body: "Denied. The action doesn't happen, and the agent is told no.",
	},
] as const;

function Label(props: { children: JSX.Element; class?: string }) {
	return (
		<span class={`font-mono text-[11px] uppercase tracking-[0.14em] text-faint ${props.class ?? ""}`}>{props.children}</span>
	);
}

/** A numbered callout mark, the only place the brand colour appears. */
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

/** One annotation in the margin: a leader line, its mark, and the note. */
function Annotation(props: { note: Note; leader?: boolean }) {
	return (
		<div class="flex items-start gap-3">
			{props.leader ? (
				<span aria-hidden="true" class="mt-[9px] flex w-10 flex-none items-center">
					<span class="size-1 flex-none rounded-full bg-brand/70" />
					<span class="h-px flex-1 bg-line-strong" />
				</span>
			) : null}
			<Mark>{props.note.mark}</Mark>
			<div class="min-w-0">
				<p class="text-[13px] font-semibold leading-[18px] tracking-[-0.01em] text-ink">{props.note.plain}</p>
				<p class="mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">{props.note.part}</p>
				<p class="mt-1.5 text-[12.5px] leading-[1.55] text-muted">{props.note.body}</p>
			</div>
		</div>
	);
}

/**
 * One horizontal slice of the Discord window plus its margin note. The
 * window is drawn across grid rows so each note's leader lines up with the
 * message it describes.
 */
function Row(props: { note?: Note; first?: boolean; last?: boolean; children: JSX.Element }) {
	return (
		<>
			<div
				aria-hidden="true"
				class={`relative min-w-0 border-x border-line-strong bg-panel ${
					props.first ? "rounded-t-[16px] border-t" : ""
				} ${props.last ? "rounded-b-[16px] border-b pb-5 shadow-[0_40px_80px_-40px_rgba(0,0,0,0.9)]" : ""}`}
			>
				{props.children}
				{props.note ? <Mark class="absolute top-5 right-3">{props.note.mark}</Mark> : null}
			</div>
			<div class="hidden pt-5 lg:block">{props.note ? <Annotation leader note={props.note} /> : null}</div>
		</>
	);
}

function ToolChip(props: { children: JSX.Element }) {
	return (
		<span class="inline-flex h-6 items-center gap-1.5 rounded-md border border-line bg-canvas px-2 font-mono text-[11px] text-muted">
			<Icon class="size-3 text-success" name="check" />
			{props.children}
		</span>
	);
}

/**
 * The hero object: the agent drawn as a small hairline diagram. Chat apps sit
 * on top, the agent in the middle, and what it is built from underneath,
 * joined by short rules. Where it runs closes the card.
 */
function AgentCard() {
	return (
		<div
			aria-label="How Eryn fits together"
			class="w-full min-w-0 rounded-[18px] border border-line-strong bg-panel shadow-[0_40px_80px_-40px_rgba(0,0,0,0.9)] lg:ml-auto lg:max-w-[30rem]"
			role="group"
		>
			<div class="flex items-center gap-2.5 border-b border-line px-5 py-3.5">
				<img alt="" class="size-6 flex-none rounded-md object-cover" height="24" src={BRAND.icon} width="24" />
				<span class="text-[13.5px] font-semibold tracking-[-0.02em]">eryn</span>
				<span aria-hidden="true" class="ml-auto inline-flex items-center gap-1.5">
					<span class="size-1.5 rounded-full bg-success" />
					<Label>online</Label>
				</span>
			</div>

			<div class="px-5 pt-7 pb-6 sm:px-7">
				<ul aria-label="Reach it from" class="grid grid-cols-2">
					<li class="flex justify-center">
						<span class="inline-flex h-8 items-center gap-2 rounded-full border border-line bg-canvas px-3.5 text-[12.5px]">
							<BrandIcon class="size-3.5 text-discord" name="discord" />
							Discord
						</span>
					</li>
					<li class="flex justify-center">
						<span class="inline-flex h-8 items-center gap-2 rounded-full border border-line bg-canvas px-3.5 text-[12.5px]">
							<BrandIcon class="size-3.5 text-success" name="imessage" />
							iMessage
						</span>
					</li>
				</ul>

				<div aria-hidden="true" class="relative mx-auto h-6 w-1/2">
					<span class="absolute inset-x-0 top-0 h-3 rounded-b-[6px] border-x border-b border-line-strong" />
					<span class="absolute top-3 left-1/2 h-3 w-px bg-line-strong" />
				</div>

				<div class="flex items-center gap-3 rounded-[12px] border border-brand/40 bg-canvas px-4 py-3.5 shadow-[0_0_0_4px_rgba(179,164,245,0.05)]">
					<span
						aria-hidden="true"
						class="grid size-9 flex-none place-items-center rounded-[10px] border border-line bg-raised text-brand"
					>
						<Icon class="size-4" name="terminal" />
					</span>
					<div class="min-w-0">
						<p class="text-[14.5px] font-semibold tracking-[-0.015em]">OpenCode, built in</p>
						<p class="mt-0.5 text-[12.5px] leading-[1.45] text-muted">The same agent answers in both.</p>
					</div>
					<Label class="ml-auto hidden flex-none sm:inline">the agent</Label>
				</div>

				<div aria-hidden="true" class="relative hidden h-6 sm:block">
					<span class="absolute top-0 left-1/2 h-6 w-px bg-line-strong" />
					<span class="absolute inset-x-[16.6667%] top-3 h-3 rounded-t-[6px] border-x border-t border-line-strong" />
				</div>

				<ul class="mt-5 grid divide-y divide-line sm:mt-0 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
					{PARTS.map((part) => (
						<li class="flex items-start gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-col sm:items-center sm:gap-2.5 sm:px-3 sm:py-0 sm:text-center">
							<span
								aria-hidden="true"
								class="grid size-8 flex-none place-items-center rounded-full border border-line bg-canvas text-muted"
							>
								<Icon class="size-3.5" name={part.icon} />
							</span>
							<div class="min-w-0">
								<p class="text-[13px] font-semibold tracking-[-0.01em]">{part.title}</p>
								<p class="mt-0.5 text-[12.5px] leading-[1.45] text-muted">{part.body}</p>
								<p class="mt-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-faint">{part.part}</p>
							</div>
						</li>
					))}
				</ul>
			</div>

			<div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-line px-5 py-3.5">
				<Icon class="size-3.5 flex-none text-faint" name="globe" />
				<p class="min-w-0 text-[12.5px] text-muted">
					Runs <span class="text-ink">hosted, or on your own Cloudflare</span>
				</p>
				<span class="ml-auto hidden font-mono text-[10px] uppercase tracking-[0.12em] text-faint sm:inline">
					Durable Objects
				</span>
			</div>
		</div>
	);
}

function AnnotatedThread() {
	return (
		<div class="grid lg:grid-cols-[minmax(0,1fr)_19rem]">
			<Row first>
				<div class="flex h-12 items-center gap-2 border-b border-line px-4 sm:px-5">
					<BrandIcon class="size-4 text-discord" name="discord" />
					<span class="text-[13px] font-semibold">
						<span class="text-faint">#</span> eng
					</span>
					<span class="ml-2 hidden text-[12px] text-faint sm:inline">Launch week</span>
				</div>
			</Row>

			<Row note={NOTES.gateway}>
				<div class="flex gap-3 px-4 pt-5 pr-10 text-[13.5px] leading-[1.55] sm:px-5 sm:pr-12">
					<span class="grid size-8 flex-none place-items-center rounded-full bg-raised text-[12px] font-semibold text-muted">
						MJ
					</span>
					<div class="min-w-0">
						<div class="text-[13px]">
							<span class="font-semibold">maya</span> <span class="ml-1 text-[11px] text-faint">Today 9:14</span>
						</div>
						<p class="text-[#d9d9d2]">
							<span class="rounded bg-[rgba(147,166,255,0.15)] px-1 text-discord">@eryn</span> what changed in last
							night's deploy? Post a summary in #announcements.
						</p>
					</div>
				</div>
			</Row>

			<Row note={NOTES.server}>
				<div class="flex gap-3 px-4 pt-5 pr-10 sm:px-5 sm:pr-12">
					<img alt="" class="size-8 flex-none rounded-full object-cover" height="32" src={BRAND.icon} width="32" />
					<div class="min-w-0">
						<div class="flex items-center gap-1.5 text-[13px]">
							<span class="font-semibold">eryn</span>
							<span class="rounded bg-[#5865f2] px-1 text-[9.5px] font-semibold leading-[15px] text-white">APP</span>
							<span class="ml-1 text-[11px] text-faint">Today 9:14</span>
						</div>
						<div class="mt-1.5 flex flex-wrap gap-1.5">
							<ToolChip>github_list_commits</ToolChip>
							<ToolChip>linear_search_issues</ToolChip>
						</div>
					</div>
				</div>
			</Row>

			<Row note={NOTES.hub}>
				<p class="pt-5 pr-10 pl-[60px] text-[13.5px] leading-[1.55] text-[#d9d9d2] sm:pr-12 sm:pl-[64px]">
					14 commits, 3 issues closed. Biggest change: the new billing page. Draft is ready.
				</p>
			</Row>

			<Row last note={NOTES.approval}>
				<div class="pt-5 pr-10 pl-[60px] sm:pr-12 sm:pl-[64px]">
					<div class="rounded-xl border border-line bg-canvas p-3.5">
						<div class="flex items-center gap-2 text-[12.5px] font-semibold">
							<Icon class="size-4 flex-none text-warning" name="shield" />
							Post in #announcements?
						</div>
						<p class="mt-1 text-[12px] text-muted">This acts outside the current conversation.</p>
						<div class="mt-3 flex flex-wrap gap-2">
							<span class="rounded-md bg-[#248046] px-3 py-1.5 text-[12px] font-medium text-white">Allow once</span>
							<span class="rounded-md bg-raised px-3 py-1.5 text-[12px] font-medium">Always</span>
							<span class="rounded-md bg-raised px-3 py-1.5 text-[12px] font-medium text-[#f08b83]">Block</span>
						</div>
					</div>
				</div>
			</Row>
		</div>
	);
}

function MessagesWindow() {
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
					<p class="ml-auto max-w-[78%] rounded-[18px] rounded-br-[5px] bg-[#0a84ff] px-3 py-2 text-white">
						is the build on my desktop done?
					</p>
					<div class="flex items-end gap-1.5">
						<p class="max-w-[82%] rounded-[18px] rounded-bl-[5px] bg-raised px-3 py-2">
							Yes — finished on studio-mac 4 min ago. All tests passed.
						</p>
						<Mark class="mb-1">{NOTES.machines.mark}</Mark>
					</div>
					<p class="ml-auto max-w-[78%] rounded-[18px] rounded-br-[5px] bg-[#0a84ff] px-3 py-2 text-white">
						nice. add "ship it" to tomorrow's notes
					</p>
					<p class="max-w-[82%] rounded-[18px] rounded-bl-[5px] bg-raised px-3 py-2">Added to notes/tomorrow.md ✓</p>
					<span class="mt-1 text-center text-[10px] text-faint">iMessage</span>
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
					<div class="mx-auto grid w-full max-w-[1280px] gap-12 px-5 pt-20 pb-16 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:items-end lg:pt-28">
						<div class="min-w-0">
							<Label>{TAGLINE}</Label>
							<h1 class="mt-6 max-w-[16ch] text-[clamp(2.5rem,6vw,4.75rem)] font-semibold leading-[1] tracking-[-0.05em] text-balance">
								Message your agent. <span class="text-brand">It does the work.</span>
							</h1>
							<p class="mt-6 max-w-[56ch] text-[15px] leading-[1.7] text-muted">{SUMMARY}</p>
							<div class="mt-9 flex flex-wrap gap-2">
								<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.md}`} href={CONSOLE} location="hero">
									Start a server <Icon name="arrow-right" />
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

						<AgentCard />
					</div>

					<div class="mx-auto w-full max-w-[1280px] px-5 pb-24 sm:px-8">
						<figure class="border border-line bg-canvas/80">
							<figcaption class="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
								<Label class="text-ink">A conversation, and what happens behind it</Label>
								<Label class="hidden sm:inline">discord · #eng · 9:14</Label>
							</figcaption>
							<div class="mx-auto w-full max-w-[1000px] px-4 py-10 sm:px-8 lg:py-14">
								<p class="mb-8 max-w-[60ch] text-[14px] leading-[1.7] text-muted">
									A teammate asks for a deploy summary in Discord. Follow the numbers: each note says what Eryn is doing
									behind that message, in plain words first, with the name of the part underneath.
								</p>
								<AnnotatedThread />
								<ol class="mt-10 grid gap-5 border-t border-line pt-6 sm:grid-cols-2 lg:hidden">
									{FIGURE_NOTES.map((note) => (
										<li>
											<Annotation note={note} />
										</li>
									))}
								</ol>
							</div>
						</figure>
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="how-it-works">
					<SectionHead label="How it works" title="Every message takes the same route.">
						You don't need any of this to use Eryn, but it helps to see it once. Whichever app you write from, your
						message reaches the same agent, which checks your rules and can hand work to your own computers. The numbers
						match the conversation above.
					</SectionHead>
					<div class="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
						<figure class="min-w-0 border border-line">
							<figcaption class="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
								<Label class="text-ink">The message path</Label>
								<Label class="hidden sm:inline">one worker · five objects</Label>
							</figcaption>
							<pre
								aria-label="Discord reaches the Gateway and iMessage reaches a webhook; both feed the Server, which uses the Hub for policy and events and Machines for your computers. The browser reaches the Control object."
								class="overflow-x-auto p-6 font-mono text-[12.5px] leading-[1.75] text-[#cfcfc8] sm:p-8"
								role="img"
							>
								{DIAGRAM}
							</pre>
							<ul class="grid gap-x-6 gap-y-3 border-t border-line px-4 py-4 sm:grid-cols-2">
								{[NOTES.gateway, NOTES.server, NOTES.hub, NOTES.machines].map((note) => (
									<li class="flex items-start gap-2.5">
										<Mark>{note.mark}</Mark>
										<span class="min-w-0 text-[12.5px] leading-[18px] text-muted">
											{note.plain}
											<span class="ml-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">{note.part}</span>
										</span>
									</li>
								))}
							</ul>
						</figure>

						<figure class="flex flex-col items-center gap-6 lg:items-start">
							<MessagesWindow />
							<figcaption class="w-full max-w-[300px] border-t border-line pt-4">
								<Label class="text-ink">The same agent, in iMessage</Label>
								<p class="mt-2 text-[12.5px] leading-[1.55] text-muted">
									Someone checks on a build from their phone. The agent asks their paired desktop, then saves a note
									for tomorrow.
								</p>
								<div class="mt-4">
									<Annotation note={NOTES.machines} />
								</div>
							</figcaption>
						</figure>
					</div>

					<div class="mt-16 grid gap-8 border-t border-line pt-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
						<div class="min-w-0">
							<div class="flex items-center gap-3">
								<Mark>{NOTES.approval.mark}</Mark>
								<Label class="text-ink">When it asks first</Label>
							</div>
							<p class="mt-4 max-w-[52ch] text-[14px] leading-[1.7] text-muted">
								You decide who may talk to the agent and what it may do for them. Everyone else starts on Blocked. When
								a rule says to ask, the question shows up in the chat, like the card in the conversation above, and
								the person who asked taps a button.
							</p>
							<p class="mt-3 max-w-[52ch] text-[12.5px] leading-[1.6] text-faint">
								Under the hood, roles are OpenCode permission rules, evaluated by OpenCode itself.
							</p>
						</div>
						<figure class="min-w-0 border border-line bg-canvas">
							<figcaption class="border-b border-line px-4 py-2.5">
								<Label>What each answer does</Label>
							</figcaption>
							<dl class="divide-y divide-line text-[13px]">
								{ANSWERS.map((answer) => (
									<div class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-3 px-4 py-3.5">
										<dt>
											<span class={`rounded-md px-2 py-1 text-[11.5px] font-medium ${answer.class}`}>{answer.label}</span>
										</dt>
										<dd class="leading-[1.55] text-muted">{answer.body}</dd>
									</div>
								))}
							</dl>
						</figure>
					</div>

					<blockquote class="mt-16 grid gap-4 border-l-2 border-brand py-1 pl-5 md:grid-cols-[12rem_minmax(0,1fr)] md:border-l-0 md:pl-0">
						<Label class="md:pt-2">Field note</Label>
						<div class="min-w-0 md:border-l-2 md:border-brand md:pl-6">
							<p class="max-w-[40ch] text-[clamp(1.25rem,2.4vw,1.75rem)] font-medium leading-[1.3] tracking-[-0.025em] text-balance">
								“nice. add ‘ship it’ to tomorrow's notes”
							</p>
							<p class="mt-3 max-w-[60ch] text-[13.5px] leading-[1.7] text-muted">
								The best line on this page isn't ours. It's somebody finishing their day from their phone, and an agent
								that remembers it in the morning.
							</p>
						</div>
					</blockquote>
				</section>

				<section class="border-y border-line bg-page" id="capabilities">
					<div class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8">
						<SectionHead label="What it can do" title="Ask in plain language. It knows where everything is.">
							Each of these is a setting in the console, saved separately for each server. On the right is something you
							might say that uses it.
						</SectionHead>
						<div class="divide-y divide-line border-b border-line">
							{FEATURES.map((feature) => (
								<div class="grid gap-x-6 gap-y-3 py-7 md:grid-cols-[12rem_minmax(0,1fr)_minmax(0,17rem)] md:items-start">
									<span class="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-faint md:pt-1">
										<Icon class="size-3.5" name={feature.icon} />
										{feature.area}
									</span>
									<div class="min-w-0">
										<h3 class="text-[16px] font-semibold tracking-[-0.015em]">{feature.title}</h3>
										<p class="mt-1.5 max-w-[56ch] text-[13.5px] leading-[1.6] text-muted">{feature.body}</p>
									</div>
									<div class="flex items-start gap-2 md:justify-end">
										<span aria-hidden="true" class="mt-[13px] hidden h-px w-6 flex-none bg-line-strong md:block" />
										<p class="rounded-[14px] rounded-br-[4px] border border-line bg-raised px-3 py-1.5 text-[12.5px] text-ink">
											<span class="sr-only">For example: </span>
											{feature.example}
										</p>
									</div>
								</div>
							))}
						</div>
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="setup">
					<SectionHead label="Setting up" title="Up and talking in minutes.">
						Four steps, the same checklist you'll see in the console once you sign in.
					</SectionHead>
					<ol class="grid border-b border-line sm:grid-cols-2 md:grid-cols-4">
						{STEPS.map((step, index) => (
							<li class="border-line py-7 sm:pr-6 md:border-l md:pl-6 md:first:border-l-0 md:first:pl-0">
								<span class="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">{`Step ${index + 1}`}</span>
								<h3 class="mt-3 text-[15px] font-semibold">{step.title}</h3>
								<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">{step.body}</p>
							</li>
						))}
					</ol>
				</section>

				<section class="border-t border-line" id="start">
					<div class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8">
						<SectionHead label="Get started" title="Say hello to eryn.">
							Create a server, connect a chat, and send your first message. Let us run it for you, or run your own copy.
						</SectionHead>

						<div
							aria-hidden="true"
							class="mt-10 flex h-12 items-center gap-3 rounded-[12px] border border-line-strong bg-panel px-4 text-[13.5px] text-faint"
						>
							<Icon class="size-4 flex-none" name="plus" />
							<span class="min-w-0 flex-1 truncate">
								<span class="text-discord">@eryn</span> hello — what can you do?
							</span>
							<span class="hidden font-mono text-[11px] uppercase tracking-[0.12em] sm:inline">↵ send</span>
						</div>

						<div class="mt-4 grid gap-4 md:grid-cols-2">
							<Action
								analytics="app_clicked"
								class="group flex flex-col border border-line p-7 transition-colors hover:border-line-strong hover:bg-panel"
								href={CONSOLE}
								location="cta"
							>
								<Label>Hosted</Label>
								<span class="mt-4 text-[22px] font-semibold tracking-[-0.03em]">Use the console</span>
								<span class="mt-2 text-[13.5px] leading-[1.6] text-muted">
									The easiest way in. Sign in with an email code and bring a key for your AI provider.
								</span>
								<span class="mt-6 inline-flex items-center gap-1.5 font-mono text-[12px] text-ink">
									start a server
									<Icon class="size-3.5 transition-transform group-hover:translate-x-1" name="arrow-right" />
								</span>
							</Action>
							<Action
								analytics="deploy_clicked"
								class="group flex flex-col border border-line p-7 transition-colors hover:border-line-strong hover:bg-panel"
								href={DEPLOY}
								location="cta"
							>
								<Label>Self-hosted</Label>
								<span class="mt-4 text-[22px] font-semibold tracking-[-0.03em]">Run it yourself</span>
								<span class="mt-2 text-[13.5px] leading-[1.6] text-muted">
									Deploy your own copy to your Cloudflare account. It's open source.
								</span>
								<span class="mt-1.5 font-mono text-[11px] text-faint">One Worker, five Durable Objects, one R2 bucket.</span>
								<span class="mt-6 inline-flex items-center gap-1.5 font-mono text-[12px] text-ink">
									deploy to cloudflare
									<Icon
										class="size-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
										name="external"
									/>
								</span>
							</Action>
						</div>
					</div>
				</section>
			</main>

			<Footer class="border-t border-line font-mono text-faint" link="text-muted transition-colors hover:text-ink" width="max-w-[1280px]" />
		</div>
	);
}
