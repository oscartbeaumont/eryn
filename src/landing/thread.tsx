import type { JSX } from "@solidjs/web";

import { BRAND } from "../public";
import { CONSOLE, DEPLOY, REPOSITORY, STEPS, TAGLINE } from "./content";
import { BrandIcon, Icon } from "./icons";
import type { IconName } from "./icons";
import { Action, Brand, BUTTON, Footer, SkipLink } from "./parts";

/**
 * Thread. The page makes one argument, and each fact has one home:
 *
 * - Hero: the promise, and the agent card, which owns the structure (Discord
 *   and iMessage, OpenCode, your model, tools and rules) and where it runs.
 * - How it works: one Discord request, annotated. It owns identity, tool
 *   calls, rules and the approval answers.
 * - Away from the desk: an iMessage exchange that shows only what the thread
 *   could not: paired machines, personal tools and the workspace.
 * - Setting up: the console checklist, as things to do.
 * - Start: actions only. Hosting is explained once, in the agent card.
 *
 * Notes lead in plain language with the technical name second. One violet
 * accent, used for the marks and the agent node.
 */

interface Note {
	readonly mark: string;
	/** What is happening, in plain language. */
	readonly plain: string;
	/** The name of the part doing it, for technical readers. */
	readonly part: string;
	readonly body: string;
}

/** The hero's one-line promise. The agent card beside it carries the specifics. */
const LEDE = "Ask it the way you'd ask a teammate. It looks things up, does the work, and replies where you asked.";

const NOTES = {
	gateway: {
		mark: "1",
		plain: "It knows who's asking",
		part: "gateway",
		body: "Anyone can mention @eryn. maya's Discord role decides what the agent may do on maya's behalf.",
	},
	server: {
		mark: "2",
		plain: "It works in the open",
		part: "server · MCP",
		body: "OpenCode reads the commits and issues through GitHub and Linear, then answers with what it found.",
	},
	rules: {
		mark: "3",
		plain: "It checks your rules",
		part: "opencode · permission rules",
		body: "Reading commits is allowed. Your rules say posting to another channel needs a yes, so the agent stops and asks.",
	},
	approval: {
		mark: "4",
		plain: "Only the person who asked can answer",
		part: "approval",
		body: "Allow once lets it through this time. Always stops the question for the rest of the session. Block stops it, and the agent is told no.",
	},
	machines: {
		mark: "5",
		plain: "Your own computer can help",
		part: "machines",
		body: "Pair a computer running OpenCode with Eryn's plugin and the agent can hand it work. It only takes work from servers you allow, and you can revoke its access at any time.",
	},
	personal: {
		mark: "6",
		plain: "Some tools are just yours",
		part: "personal MCP",
		body: "Shared tools, like GitHub in #eng, work for everyone. Personal ones sign in as whoever is talking, so this is maya's own calendar.",
	},
	workspace: {
		mark: "7",
		plain: "It remembers",
		part: "workspace",
		body: "Each conversation has its own OpenCode project. Files, notes and skills stay there between chats, so tomorrow's note is waiting tomorrow.",
	},
} as const satisfies Record<string, Note>;

const THREAD_NOTES: readonly Note[] = [NOTES.gateway, NOTES.server, NOTES.rules, NOTES.approval];
const PHONE_NOTES: readonly Note[] = [NOTES.machines, NOTES.personal, NOTES.workspace];

/** What the agent is built from, under the agent node in the hero card. */
const PARTS: readonly { icon: IconName; title: string; body: string; part: string }[] = [
	{ icon: "key", title: "Your model", body: "Any provider, on your bill", part: "bring your own key" },
	{ icon: "plug", title: "Your tools", body: "The services you connect", part: "MCP · plugins" },
	{ icon: "shield", title: "Your rules", body: "You decide what needs a yes", part: "permission rules" },
];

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

			<Row note={NOTES.rules}>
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

/** The iMessage exchange. Each reply carries the mark of the note beside it. */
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
					<p class={sent}>is the build on my desktop done?</p>
					<div class="flex items-end gap-1.5">
						<p class={received}>Yes, finished on studio-mac 4 min ago. All tests passed.</p>
						<Mark class="mb-1">{NOTES.machines.mark}</Mark>
					</div>
					<p class={`mt-2 ${sent}`}>anything on my calendar tomorrow?</p>
					<div class="flex items-end gap-1.5">
						<p class={received}>Standup at 10, design review at 2.</p>
						<Mark class="mb-1">{NOTES.personal.mark}</Mark>
					</div>
					<p class={`mt-2 ${sent}`}>nice. add "ship it" to tomorrow's notes</p>
					<div class="flex items-end gap-1.5">
						<p class={received}>Added to notes/tomorrow.md ✓</p>
						<Mark class="mb-1">{NOTES.workspace.mark}</Mark>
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
							<h1 class="mt-6 max-w-[16ch] text-[clamp(2.5rem,6vw,4.75rem)] font-semibold leading-[1] tracking-[-0.05em] text-balance">
								Message your agent. <span class="text-brand">It does the work.</span>
							</h1>
							<p class="mt-6 max-w-[46ch] text-[15px] leading-[1.7] text-muted">{LEDE}</p>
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
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="how-it-works">
					<SectionHead label="How it works" title="One request, start to finish.">
						maya asks for a deploy summary in Discord. Each number marks what Eryn does behind that message.
					</SectionHead>
					<figure class="mx-auto mt-12 w-full max-w-[1000px]">
						<figcaption class="sr-only">
							A Discord conversation in #eng, annotated with what the agent does at each step.
						</figcaption>
						<AnnotatedThread />
						<ol class="mt-10 grid gap-5 border-t border-line pt-6 sm:grid-cols-2 lg:hidden">
							{THREAD_NOTES.map((note) => (
								<li>
									<Annotation note={note} />
								</li>
							))}
						</ol>
					</figure>
				</section>

				<section class="border-y border-line bg-page" id="capabilities">
					<div class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8">
						<SectionHead label="Away from the desk" title="That evening, from a phone.">
							maya texts eryn directly. This time the agent reaches past the chat: to a computer at home, to accounts that
							are only maya's, and to notes it kept.
						</SectionHead>
						<figure class="mt-12 grid gap-10 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-center lg:gap-16">
							<div class="flex justify-center lg:justify-start">
								<PhoneWindow />
							</div>
							<figcaption class="min-w-0">
								<span class="sr-only">An iMessage conversation with eryn, annotated with what the agent does.</span>
								<ol class="divide-y divide-line border-y border-line">
									{PHONE_NOTES.map((note) => (
										<li class="py-6">
											<Annotation note={note} />
										</li>
									))}
								</ol>
							</figcaption>
						</figure>
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="setup">
					<SectionHead label="Setting up" title="Four steps to the first reply.">
						The same checklist you'll see in the console once you sign in.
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
					<div class="mx-auto flex w-full max-w-[720px] flex-col items-center px-5 py-24 text-center sm:px-8">
						<h2 class="text-[clamp(1.75rem,4vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.04em] text-balance">
							Say hello to eryn.
						</h2>
						<div
							aria-hidden="true"
							class="mt-8 flex h-12 w-full items-center gap-3 rounded-[12px] border border-line-strong bg-panel px-4 text-left text-[13.5px] text-faint"
						>
							<Icon class="size-4 flex-none" name="plus" />
							<span class="min-w-0 flex-1 truncate">
								<span class="text-discord">@eryn</span> hello, what can you do?
							</span>
							<span class="hidden font-mono text-[11px] uppercase tracking-[0.12em] sm:inline">↵ send</span>
						</div>
						<div class="mt-6 flex flex-wrap justify-center gap-2">
							<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.md}`} href={CONSOLE} location="cta">
								Start a server <Icon name="arrow-right" />
							</Action>
							<Action analytics="deploy_clicked" class={`${BUTTON.outline} ${BUTTON.md}`} href={DEPLOY} location="cta">
								Deploy to Cloudflare <Icon name="external" />
							</Action>
						</div>
					</div>
				</section>
			</main>

			<Footer class="border-t border-line font-mono text-faint" link="text-muted transition-colors hover:text-ink" width="max-w-[1280px]" />
		</div>
	);
}
