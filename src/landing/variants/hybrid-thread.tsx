import type { JSX } from "@solidjs/web";

import { BRAND } from "../../public";
import { CONSOLE, DEPLOY, FEATURES, REPOSITORY, STEPS, SUMMARY } from "../content";
import { BrandIcon, Icon } from "../icons";
import { Action, Brand, BUTTON, Footer, SkipLink } from "../parts";

/**
 * 6 · Thread. Chat's conversation as the hero, set inside Blueprint's
 * document: numbered sections, monospace labels and hairlines. The chat is
 * treated as a figure, with numbered marks and leader lines pointing at
 * what runs underneath each message. One violet accent, used for the marks.
 */

interface Note {
	readonly mark: string;
	readonly part: string;
	readonly body: string;
}

const NOTES = {
	gateway: {
		mark: "1",
		part: "Gateway",
		body: "The mention arrives over Discord's gateway. The speaker's role decides what the agent may do.",
	},
	server: {
		mark: "2",
		part: "Server",
		body: "OpenCode runs in this conversation's own project and calls the MCP tools you linked.",
	},
	hub: {
		mark: "3",
		part: "Hub",
		body: "Holds the server's policy and events. Posting elsewhere acts outside this conversation.",
	},
	approval: {
		mark: "4",
		part: "Approval",
		body: "When a tool needs approval, the agent asks right in the chat. Allow once, Always, or Block.",
	},
	machines: {
		mark: "5",
		part: "Machines",
		body: "A paired computer running OpenCode with Eryn's plugin. It only takes work from servers you allow.",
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

const SPEC = [
	["Agent", "OpenCode, embedded"],
	["Surfaces", "Discord · iMessage"],
	["Runtime", "Cloudflare Durable Objects"],
	["Inference", "Bring your own key"],
	["Tools", "MCP servers · npm plugins"],
	["Access", "OpenCode permission rules"],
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

function SectionHead(props: { index: string; title: string; children?: JSX.Element }) {
	return (
		<div class="grid gap-4 border-b border-line pb-6 md:grid-cols-[12rem_1fr]">
			<Label>§{props.index}</Label>
			<div>
				<h2 class="text-[clamp(1.5rem,3vw,2.25rem)] font-semibold leading-[1.1] tracking-[-0.035em] text-balance">
					{props.title}
				</h2>
				{props.children ? <p class="mt-3 max-w-[62ch] text-[14px] leading-[1.65] text-muted">{props.children}</p> : null}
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
				<p class="font-mono text-[11px] uppercase leading-[18px] tracking-[0.14em] text-ink">{props.note.part}</p>
				<p class="mt-1 text-[12.5px] leading-[1.55] text-muted">{props.note.body}</p>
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

export function ThreadVariant() {
	return (
		<div class="min-h-screen overflow-x-clip bg-canvas text-ink">
			<SkipLink target="main-6" />
			<header class="sticky top-0 z-40 border-b border-line bg-canvas/90 backdrop-blur-md">
				<div class="mx-auto flex h-14 w-full max-w-[1280px] items-center gap-6 px-5 sm:px-8">
					<Brand />
					<nav aria-label="Primary" class="hidden items-center gap-5 font-mono text-[12px] text-faint md:flex">
						<a class="transition-colors hover:text-ink" href="#v6-thread">
							§00 thread
						</a>
						<a class="transition-colors hover:text-ink" href="#v6-path">
							§01 path
						</a>
						<a class="transition-colors hover:text-ink" href="#v6-features">
							§02 capabilities
						</a>
						<a class="transition-colors hover:text-ink" href="#v6-setup">
							§03 setup
						</a>
					</nav>
					<div class="ml-auto flex items-center gap-4">
						<a
							class="hidden font-mono text-[12px] text-faint transition-colors hover:text-ink sm:inline"
							href={REPOSITORY}
							rel="noreferrer"
						>
							github ↗
						</a>
						<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.sm}`} href={CONSOLE} location="v6-nav">
							Get started
						</Action>
					</div>
				</div>
			</header>

			<main id="main-6">
				<section class="relative isolate border-b border-line" id="v6-thread">
					<div aria-hidden="true" class="bp-grid bp-fade absolute inset-0 -z-10" />
					<div class="mx-auto grid w-full max-w-[1280px] gap-12 px-5 pt-20 pb-16 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:items-end lg:pt-28">
						<div>
							<Label>Eryn · personal agent · a documented conversation</Label>
							<h1 class="mt-6 max-w-[16ch] text-[clamp(2.5rem,6vw,4.75rem)] font-semibold leading-[1] tracking-[-0.05em] text-balance">
								Message your agent. <span class="text-brand">It does the work.</span>
							</h1>
							<p class="mt-6 max-w-[56ch] text-[15px] leading-[1.7] text-muted">{SUMMARY}</p>
							<div class="mt-9 flex flex-wrap gap-2">
								<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.md}`} href={CONSOLE} location="v6-hero">
									Start a server <Icon name="arrow-right" />
								</Action>
								<Action
									analytics="repository_clicked"
									class={`${BUTTON.outline} ${BUTTON.md}`}
									href={REPOSITORY}
									location="v6-hero"
								>
									<Icon name="github" /> View source
								</Action>
							</div>
						</div>

						<dl class="border border-line bg-canvas/80 font-mono text-[12px]">
							{SPEC.map(([key, value]) => (
								<div class="grid grid-cols-[6.5rem_1fr] border-b border-line last:border-b-0 sm:grid-cols-[8.5rem_1fr]">
									<dt class="border-r border-line px-3 py-3 uppercase tracking-[0.1em] text-faint sm:px-4">{key}</dt>
									<dd class="min-w-0 px-3 py-3 text-ink sm:px-4">{value}</dd>
								</div>
							))}
						</dl>
					</div>

					<div class="mx-auto w-full max-w-[1280px] px-5 pb-24 sm:px-8">
						<figure class="border border-line bg-canvas/80">
							<figcaption class="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
								<Label>Fig. 1 — A conversation, annotated</Label>
								<Label class="hidden sm:inline">discord · #eng · 9:14</Label>
							</figcaption>
							<div class="mx-auto w-full max-w-[1000px] px-4 py-10 sm:px-8 lg:py-14">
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

				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="v6-path">
					<SectionHead index="01" title="Under the thread">
						Every message takes the same path, whichever app it was sent from. The marks match Fig. 1.
					</SectionHead>
					<div class="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
						<figure class="min-w-0 border border-line">
							<figcaption class="flex items-center justify-between border-b border-line px-4 py-2.5">
								<Label>Fig. 2 — Message path</Label>
								<Label class="hidden sm:inline">one worker · five objects</Label>
							</figcaption>
							<pre
								aria-label="Discord reaches the Gateway and iMessage reaches a webhook; both feed the Server, which uses the Hub for policy and events and Machines for your computers."
								class="overflow-x-auto p-6 font-mono text-[12.5px] leading-[1.75] text-[#cfcfc8] sm:p-8"
								role="img"
							>
								{DIAGRAM}
							</pre>
							<ul class="flex flex-wrap gap-x-6 gap-y-3 border-t border-line px-4 py-3.5 font-mono text-[11px] uppercase tracking-[0.12em] text-muted">
								{[NOTES.gateway, NOTES.server, NOTES.hub, NOTES.machines].map((note) => (
									<li class="flex items-center gap-2">
										<Mark>{note.mark}</Mark>
										{note.part}
									</li>
								))}
							</ul>
						</figure>

						<figure class="flex flex-col items-center gap-6 lg:items-start">
							<MessagesWindow />
							<figcaption class="w-full max-w-[300px] border-t border-line pt-4">
								<Label>Fig. 3 — Same agent, in iMessage</Label>
								<div class="mt-4">
									<Annotation note={NOTES.machines} />
								</div>
							</figcaption>
						</figure>
					</div>
				</section>

				<section class="border-y border-line bg-page" id="v6-features">
					<div class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8">
						<SectionHead index="02" title="Ask in plain language. It knows where everything is.">
							Everything below is configured in the console and stored per server.
						</SectionHead>
						<div class="divide-y divide-line border-b border-line">
							{FEATURES.map((feature, index) => (
								<div class="grid gap-x-6 gap-y-3 py-7 md:grid-cols-[12rem_minmax(0,1fr)_minmax(0,17rem)] md:items-start">
									<div class="flex items-center gap-3 md:flex-col md:items-start md:gap-2">
										<span class="font-mono text-[12px] text-faint">{`2.${index + 1}`}</span>
										<span class="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-faint">
											<Icon class="size-3.5" name={feature.icon} />
											{feature.area}
										</span>
									</div>
									<div>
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

				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="v6-setup">
					<SectionHead index="03" title="Up and talking in minutes.">
						The same four steps as the console's setup checklist.
					</SectionHead>
					<ol class="grid border-b border-line sm:grid-cols-2 md:grid-cols-4">
						{STEPS.map((step, index) => (
							<li class="border-line py-7 sm:pr-6 md:border-l md:pl-6 md:first:border-l-0 md:first:pl-0">
								<span class="font-mono text-[12px] text-faint">{`3.${index + 1} · step_${index + 1}`}</span>
								<h3 class="mt-3 text-[15px] font-semibold">{step.title}</h3>
								<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">{step.body}</p>
							</li>
						))}
					</ol>
				</section>

				<section class="border-t border-line" id="v6-start">
					<div class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8">
						<SectionHead index="04" title="Say hello to eryn.">
							Create a server, connect a chat, and send your first message.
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
								location="v6-cta"
							>
								<Label>Hosted</Label>
								<span class="mt-4 text-[22px] font-semibold tracking-[-0.03em]">Use eryn.otbeaumont.me</span>
								<span class="mt-2 text-[13.5px] text-muted">Sign in with an email code. Bring an inference key.</span>
								<span class="mt-6 font-mono text-[12px] text-ink">
									start a server <span class="inline-block transition-transform group-hover:translate-x-1">→</span>
								</span>
							</Action>
							<Action
								analytics="deploy_clicked"
								class="group flex flex-col border border-line p-7 transition-colors hover:border-line-strong hover:bg-panel"
								href={DEPLOY}
								location="v6-cta"
							>
								<Label>Self-hosted</Label>
								<span class="mt-4 text-[22px] font-semibold tracking-[-0.03em]">Run it on your account</span>
								<span class="mt-2 text-[13.5px] text-muted">One Worker, five Durable Objects, one R2 bucket.</span>
								<span class="mt-6 font-mono text-[12px] text-ink">
									deploy to cloudflare <span class="inline-block transition-transform group-hover:translate-x-1">↗</span>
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