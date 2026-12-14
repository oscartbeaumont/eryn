import type { JSX } from "@solidjs/web";

import { BRAND } from "../../public";
import { CONSOLE, DEPLOY, FEATURES, REPOSITORY, STEPS, SUMMARY, TAGLINE } from "../content";
import { BrandIcon, Icon } from "../icons";
import { Action, Brand, BUTTON, Footer, SkipLink } from "../parts";

/**
 * 8 · Margin. Chat and Blueprint merged into one annotated artifact: a
 * conversation set on the drafting grid, with numbered margin notes that
 * explain the machinery at the exact point it fires. Every section keeps the
 * grammar: what you see on the left, what runs underneath on the right.
 * Below `lg` the margin folds into inline notes under each anchor.
 */

/** The copy for one area; every area used below exists in FEATURES. */
function feature(area: string) {
	const entry = FEATURES.find((candidate) => candidate.area === area);
	if (entry === undefined) throw new Error(`Unknown feature area: ${area}`);
	return entry;
}

const LAYERS = `server config permissions
  → the speaker's role
    → the conversation's rules
      → session grants        # last match wins`;

const ROUTES = `eryn ─▶ Hub ─┬─▶ github   shared
             └─▶ linear   personal`;

const PAIR = `"options": { "pair": "WDJB-MJHT" }`;

/** The transcript column, the 4rem gutter the leaders cross, and the 18rem margin. */
const SHEET = "grid gap-x-16 lg:grid-cols-[minmax(0,1fr)_18rem]";

function Label(props: { children: JSX.Element; class?: string }) {
	return (
		<span class={`font-mono text-[11px] uppercase tracking-[0.14em] ${props.class ?? "text-faint"}`}>{props.children}</span>
	);
}

/** The continuous margin rule the leaders land on. Desktop only. */
function MarginRule() {
	return <span aria-hidden="true" class="pointer-events-none absolute inset-y-0 right-[18rem] hidden w-px bg-line lg:block" />;
}

/** A dashed leader from the transcript edge across the gutter to a note. */
function Leader(props: { top?: string }) {
	return (
		<span
			aria-hidden="true"
			class={`absolute right-full hidden w-16 border-t border-dashed border-[rgba(179,164,245,0.45)] lg:block ${props.top ?? "top-[1.4rem]"}`}
		>
			<span class="absolute -top-[4.5px] -left-1 size-2 rounded-full border border-brand bg-panel" />
			<span class="absolute -top-[3.5px] -right-[3.5px] size-1.5 rotate-45 bg-brand" />
		</span>
	);
}

/** A redline around the part of the conversation a note explains. */
function Mark(props: { n: string; children: JSX.Element; class?: string }) {
	return (
		<div
			class={`relative w-fit max-w-full rounded-[10px] outline-1 outline-offset-[5px] outline-dashed outline-[rgba(179,164,245,0.45)] ${props.class ?? ""}`}
		>
			{props.children}
			<span class="absolute -top-[14px] -right-[14px] grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand px-1 font-mono text-[10px] font-semibold text-accent-ink">
				{props.n}
			</span>
		</div>
	);
}

interface NoteProps {
	n: string;
	tag: string;
	title: string;
	body: string;
	code?: string;
	/** Leader offset, so it meets the anchor rather than the row top. */
	top?: string;
}

/** A margin note. Inline and boxed on phones, free-standing in the margin on desktop. */
function Note(props: NoteProps) {
	return (
		<aside
			aria-label={`Note ${props.n}: ${props.title}`}
			class="relative mx-5 mb-5 min-w-0 rounded-[10px] border border-dashed border-[rgba(179,164,245,0.35)] bg-canvas/70 p-3.5 sm:mx-6 lg:m-0 lg:rounded-none lg:border-0 lg:bg-transparent lg:py-3.5 lg:pr-0 lg:pl-5"
		>
			<Leader top={props.top} />
			<div class="flex items-baseline gap-2.5">
				<span class="font-mono text-[11px] font-semibold text-brand">{props.n}</span>
				<Label>{props.tag}</Label>
			</div>
			<h3 class="mt-1.5 text-[14.5px] font-semibold leading-[1.3] tracking-[-0.015em]">{props.title}</h3>
			<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">{props.body}</p>
			{props.code ? (
				<pre class="mt-3 overflow-x-auto rounded-md border border-line bg-canvas p-3 font-mono text-[11.5px] leading-[1.65] text-[#cfcfc8]">
					{props.code}
				</pre>
			) : null}
		</aside>
	);
}

/** One line of the transcript and, optionally, its margin note. */
function Row(props: { children: JSX.Element; note?: NoteProps; class?: string }) {
	return (
		<div class={`${SHEET} items-start`}>
			<div aria-hidden="true" class={`min-w-0 px-5 py-3.5 sm:px-6 ${props.class ?? ""}`}>
				{props.children}
			</div>
			{props.note ? <Note {...props.note} /> : null}
		</div>
	);
}

function Avatar(props: { children: JSX.Element; class?: string }) {
	return (
		<span class={`grid size-8 flex-none place-items-center overflow-hidden rounded-full text-[12px] font-semibold ${props.class ?? ""}`}>
			{props.children}
		</span>
	);
}

function ErynAvatar() {
	return (
		<Avatar>
			<img alt="" class="size-full object-cover" height="32" src={BRAND.icon} width="32" />
		</Avatar>
	);
}

function ToolChip(props: { children: JSX.Element; icon?: "check" | "terminal" }) {
	return (
		<span class="inline-flex h-6 max-w-full items-center gap-1.5 truncate rounded-md border border-line bg-canvas px-2 font-mono text-[11px] text-muted">
			<Icon class="size-3 flex-none text-success" name={props.icon ?? "check"} />
			{props.children}
		</span>
	);
}

function Speaker(props: { name: string; app?: boolean; time: string }) {
	return (
		<div class="flex items-center gap-1.5 text-[13px]">
			<span class="font-semibold">{props.name}</span>
			{props.app ? (
				<span class="rounded bg-[#5865f2] px-1 text-[9.5px] font-semibold leading-[15px] text-white">APP</span>
			) : null}
			<span class="ml-1 text-[11px] text-faint">{props.time}</span>
		</div>
	);
}

function Transcript() {
	return (
		<figure
			aria-label="An annotated conversation. In Discord, someone asks eryn what changed in last night's deploy; eryn calls GitHub and Linear tools and asks for approval before posting. The same agent continues in iMessage, checks a build on a paired computer, and writes to a notes file. Numbered margin notes explain each step."
			class="relative"
		>
			<figcaption class={`${SHEET} mb-4`}>
				<Label>Fig. 1 — One conversation, annotated</Label>
				<Label class="hidden text-faint lg:block lg:pl-5">Margin · what runs underneath</Label>
			</figcaption>

			<div class="relative text-left">
				<span
					aria-hidden="true"
					class="absolute inset-y-0 right-0 left-0 rounded-[18px] border border-line-strong bg-panel shadow-[0_40px_100px_-30px_rgba(0,0,0,0.9)] lg:right-[22rem]"
				/>
				<MarginRule />

				<div class="relative text-[13.5px] leading-[1.55]">
					<Row class="flex h-12 items-center gap-2 border-b border-line py-0">
						<BrandIcon class="size-4 text-discord" name="discord" />
						<span class="text-[13px] font-semibold">
							<span class="text-faint">#</span> eng
						</span>
						<span class="ml-2 hidden text-[12px] text-faint sm:inline">Launch week</span>
						<span class="ml-auto font-mono text-[10.5px] text-faint">discord</span>
					</Row>

					<Row
						class="pt-5"
						note={{
							n: "01",
							tag: "Gateway",
							title: "A message arrives",
							body: "Discord reaches the Gateway; iMessage reaches a SendBlue webhook. Both feed the same Server, which runs OpenCode in a workspace of its own.",
							top: "top-[2.6rem]",
						}}
					>
						<div class="flex gap-3">
							<Avatar class="bg-[#3b3566] text-brand">MJ</Avatar>
							<div class="min-w-0">
								<Speaker name="maya" time="Today 9:14" />
								<Mark class="mt-1" n="01">
									<p class="text-[#d9d9d2]">
										<span class="rounded bg-[rgba(147,166,255,0.15)] px-1 text-discord">@eryn</span> what changed in
										last night's deploy? Post a summary in #announcements.
									</p>
								</Mark>
							</div>
						</div>
					</Row>

					<Row
						note={{
							n: "02",
							tag: "Hub → MCP",
							title: "Hub routes the tool call to MCP",
							body: feature("MCP").body,
							code: ROUTES,
							top: "top-[3.2rem]",
						}}
					>
						<div class="flex gap-3">
							<ErynAvatar />
							<div class="min-w-0 flex-1">
								<Speaker app name="eryn" time="Today 9:14" />
								<Mark class="mt-2.5" n="02">
									<div class="flex flex-wrap gap-1.5">
										<ToolChip>github_list_commits</ToolChip>
										<ToolChip>linear_search_issues</ToolChip>
									</div>
								</Mark>
								<p class="mt-3 text-[#d9d9d2]">
									14 commits, 3 issues closed. Biggest change: the new billing page. Draft is ready.
								</p>
							</div>
						</div>
					</Row>

					<Row
						class="pb-5"
						note={{
							n: "03",
							tag: "Access",
							title: "Permission rule — last match wins",
							body: feature("Access").body,
							code: LAYERS,
							top: "top-[1.9rem]",
						}}
					>
						<div class="sm:pl-11">
							<Mark class="w-full" n="03">
								<div class="rounded-xl border border-line bg-canvas p-3.5">
									<div class="flex items-center gap-2 text-[12.5px] font-semibold">
										<Icon class="size-4 text-warning" name="shield" />
										Post in #announcements?
									</div>
									<p class="mt-1 text-[12px] text-muted">This acts outside the current conversation.</p>
									<div class="mt-3 flex flex-wrap gap-2">
										<span class="rounded-md bg-[#248046] px-3 py-1.5 text-[12px] font-medium text-white">Allow once</span>
										<span class="rounded-md bg-raised px-3 py-1.5 text-[12px] font-medium">Always</span>
										<span class="rounded-md bg-raised px-3 py-1.5 text-[12px] font-medium text-[#f08b83]">Block</span>
									</div>
								</div>
							</Mark>
						</div>
					</Row>

					<Row
						class="border-y border-line bg-canvas/40 py-5"
						note={{
							n: "04",
							tag: "Connections",
							title: feature("Connections").title,
							body: feature("Connections").body,
							top: "top-[2.1rem]",
						}}
					>
						<div class="flex items-center gap-3">
							<span class="h-px flex-1 bg-line" />
							<Mark n="04">
								<span class="inline-flex items-center gap-2 rounded-full border border-line bg-panel py-1 pr-3 pl-1.5 text-[12px] whitespace-nowrap text-muted">
									<span class="grid size-5 place-items-center rounded-full bg-[#34c759] text-white">
										<BrandIcon class="size-3" name="imessage" />
									</span>
									Later, in iMessage
								</span>
							</Mark>
							<span class="h-px flex-1 bg-line" />
						</div>
					</Row>

					<Row
						class="pt-5"
						note={{
							n: "05",
							tag: "Machines",
							title: "Machines runs it on your computer",
							body: feature("Machines").body,
							code: PAIR,
							top: "top-[4.6rem]",
						}}
					>
						<div class="flex flex-col gap-1.5">
							<p class="ml-auto max-w-[82%] rounded-[18px] rounded-br-[5px] bg-[#0a84ff] px-3 py-2 text-white">
								is the build on my desktop done?
							</p>
							<Mark class="mt-2" n="05">
								<div class="flex flex-col items-start gap-1.5">
									<ToolChip icon="terminal">studio-mac · npm test</ToolChip>
									<p class="rounded-[18px] rounded-bl-[5px] bg-raised px-3 py-2">
										Yes — finished on studio-mac 4 min ago. All tests passed.
									</p>
								</div>
							</Mark>
						</div>
					</Row>

					<Row
						class="pb-6"
						note={{
							n: "06",
							tag: "Workspace",
							title: feature("Workspace").title,
							body: feature("Workspace").body,
							top: "top-[4.2rem]",
						}}
					>
						<div class="flex flex-col gap-1.5">
							<p class="ml-auto max-w-[82%] rounded-[18px] rounded-br-[5px] bg-[#0a84ff] px-3 py-2 text-white">
								nice. add "ship it" to tomorrow's notes
							</p>
							<Mark class="mt-2" n="06">
								<p class="rounded-[18px] rounded-bl-[5px] bg-raised px-3 py-2">
									Added to <span class="font-mono text-[12.5px]">notes/tomorrow.md</span> ✓
								</p>
							</Mark>
							<span class="mt-2 text-center text-[10px] text-faint">iMessage</span>
						</div>
					</Row>
				</div>
			</div>
		</figure>
	);
}

function SectionHead(props: { index: string; title: string; children?: JSX.Element }) {
	return (
		<div class={SHEET}>
			<div>
				<Label>§{props.index}</Label>
				<h2 class="mt-4 max-w-[22ch] text-[clamp(1.75rem,3.5vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.045em] text-balance">
					{props.title}
				</h2>
			</div>
			{props.children ? (
				<p class="mt-4 max-w-[54ch] border-l border-dashed border-[rgba(179,164,245,0.35)] pl-3 text-[13.5px] leading-[1.6] text-muted lg:mt-9 lg:border-0 lg:pl-5">
					{props.children}
				</p>
			) : null}
		</div>
	);
}

export function AnnotatedVariant() {
	return (
		<div class="min-h-screen overflow-x-clip bg-[#0e0e0d] text-ink">
			<SkipLink target="main-8" />
			<header class="sticky top-0 z-40 border-b border-line bg-[#0e0e0d]/90 backdrop-blur-md">
				<div class="mx-auto flex h-14 w-full max-w-[1280px] items-center gap-6 px-5 sm:px-8">
					<Brand />
					<nav aria-label="Primary" class="hidden items-center gap-5 font-mono text-[12px] text-faint md:flex">
						<a class="transition-colors hover:text-ink" href="#v8-transcript">
							/transcript
						</a>
						<a class="transition-colors hover:text-ink" href="#v8-capabilities">
							/capabilities
						</a>
						<a class="transition-colors hover:text-ink" href="#v8-setup">
							/setup
						</a>
					</nav>
					<div class="ml-auto flex items-center gap-4">
						<a
							class="hidden font-mono text-[12px] text-faint transition-colors hover:text-ink sm:inline"
							data-analytics="repository_clicked"
							data-location="v8-nav"
							href={REPOSITORY}
							rel="noreferrer"
						>
							github ↗
						</a>
						<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.sm}`} href={CONSOLE} location="v8-nav">
							Get started
						</Action>
					</div>
				</div>
			</header>

			<main id="main-8">
				<section class="relative isolate border-b border-line" id="v8-transcript">
					<div aria-hidden="true" class="bp-grid bp-fade absolute inset-0 -z-10" />
					<div aria-hidden="true" class="chat-glow absolute inset-x-0 top-0 -z-10 h-[40rem]" />

					<div class="mx-auto w-full max-w-[1280px] px-5 pt-16 pb-24 sm:px-8 lg:pt-24">
						<div class={`${SHEET} items-end`}>
							<div class="min-w-0">
								<Label>Eryn · annotated transcript · rev. 2026.12</Label>
								<h1 class="mt-6 max-w-[16ch] text-[clamp(2.5rem,6vw,4.75rem)] font-semibold leading-[0.98] tracking-[-0.05em] text-balance">
									Message your agent.{" "}
									<span class="font-serif font-normal italic tracking-[-0.03em] text-brand">Read the margins.</span>
								</h1>
								<p class="mt-6 max-w-[58ch] text-[15.5px] leading-[1.7] text-muted">{SUMMARY}</p>
								<div class="mt-8 flex flex-wrap gap-2.5">
									<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.lg}`} href={CONSOLE} location="v8-hero">
										Start a server <Icon name="arrow-right" />
									</Action>
									<Action analytics="deploy_clicked" class={`${BUTTON.outline} ${BUTTON.lg}`} href={DEPLOY} location="v8-hero">
										Deploy to Cloudflare <Icon name="external" />
									</Action>
									<Action
										analytics="repository_clicked"
										class={`${BUTTON.ghost} ${BUTTON.lg}`}
										href={REPOSITORY}
										location="v8-hero"
									>
										<Icon name="github" /> Source
									</Action>
								</div>
							</div>

							<aside
								aria-label="How to read this page"
								class="mt-12 min-w-0 border-t border-line pt-5 lg:mt-0 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5"
							>
								<Label>How to read this page</Label>
								<p class="mt-3 font-serif text-[17px] italic leading-[1.4] text-ink">{TAGLINE}.</p>
								<dl class="mt-5 grid gap-3 text-[12.5px] leading-[1.5]">
									<div class="grid grid-cols-[4.5rem_1fr] gap-3">
										<dt class="font-mono text-[11px] uppercase tracking-[0.12em] text-faint">Left</dt>
										<dd class="text-muted">What you see in the chat.</dd>
									</div>
									<div class="grid grid-cols-[4.5rem_1fr] gap-3">
										<dt class="font-mono text-[11px] uppercase tracking-[0.12em] text-faint">Margin</dt>
										<dd class="text-muted">What runs underneath, at the moment it runs.</dd>
									</div>
									<div class="grid grid-cols-[4.5rem_1fr] items-center gap-3">
										<dt class="font-mono text-[11px] uppercase tracking-[0.12em] text-faint">Marks</dt>
										<dd class="flex items-center gap-2 text-muted">
											<span
												aria-hidden="true"
												class="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand px-1 font-mono text-[10px] font-semibold text-accent-ink"
											>
												01
											</span>
											match the numbered notes.
										</dd>
									</div>
								</dl>
							</aside>
						</div>

						<div class="mt-16 lg:mt-20">
							<Transcript />
						</div>
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="v8-capabilities">
					<SectionHead index="02 · Capabilities" title="Ask in plain language. The margin says what answers.">
						Everything below is configured in the console and stored per server.
					</SectionHead>

					<ol class="relative mt-12 border-b border-line">
						<MarginRule />
						{FEATURES.map((entry, index) => (
							<li class={`${SHEET} border-t border-line`}>
								<div class="flex min-w-0 items-start gap-4 py-6">
									<span class="w-7 flex-none pt-2 font-mono text-[12px] text-faint">{`2.${index + 1}`}</span>
									<span class="grid size-9 flex-none place-items-center rounded-xl border border-[rgba(179,164,245,0.2)] bg-brand-bg text-brand">
										<Icon class="size-[17px]" name={entry.icon} />
									</span>
									<div class="min-w-0">
										<h3 class="pt-1.5 text-[16px] font-semibold tracking-[-0.02em]">{entry.title}</h3>
										<p class="mt-3 w-fit max-w-full rounded-[14px] rounded-bl-[4px] bg-raised px-3 py-1.5 text-[12.5px] text-ink">
											<span class="sr-only">You might say: </span>
											{entry.example}
										</p>
									</div>
								</div>
								<div class="relative mb-6 ml-11 min-w-0 border-l border-dashed border-[rgba(179,164,245,0.35)] pl-3 lg:m-0 lg:border-0 lg:py-6 lg:pl-5">
									<Leader top="top-[2.45rem]" />
									<Label>{entry.area}</Label>
									<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">{entry.body}</p>
								</div>
							</li>
						))}
					</ol>
				</section>

				<section class="relative isolate border-y border-line bg-[#111110]" id="v8-setup">
					<div class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8">
						<div class={`${SHEET} relative`}>
							<MarginRule />
							<div class="min-w-0">
								<Label>§03 · Setup</Label>
								<h2 class="mt-4 text-[clamp(1.75rem,3.5vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.045em]">
									Up and talking in minutes.
								</h2>
								<ol class="mt-10 border-b border-line">
									{STEPS.map((step, index) => (
										<li class="grid grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-3 border-t border-line py-5">
											<span class="grid size-8 place-items-center rounded-full border border-line-strong bg-panel font-mono text-[12px] font-semibold text-brand">
												{index + 1}
											</span>
											<div>
												<span class="font-mono text-[11px] text-faint">{`step_${index + 1}`}</span>
												<h3 class="mt-1 text-[15px] font-semibold">{step.title}</h3>
												<p class="mt-1 max-w-[52ch] text-[13px] leading-[1.6] text-muted">{step.body}</p>
											</div>
										</li>
									))}
								</ol>
							</div>

							<aside
								aria-label="Where to run it"
								class="mt-12 flex min-w-0 flex-col gap-3 self-start lg:sticky lg:top-24 lg:mt-[4.5rem] lg:pl-5"
							>
								<Label>Margin · pick a home</Label>
								<a
									class="group flex flex-col rounded-[10px] border border-line bg-panel p-5 transition-colors hover:border-line-strong hover:bg-raised"
									data-analytics="app_clicked"
									data-location="v8-setup"
									href={CONSOLE}
								>
									<Label>Hosted</Label>
									<span class="mt-3 text-[17px] font-semibold tracking-[-0.025em]">Use eryn.otbeaumont.me</span>
									<span class="mt-1.5 text-[13px] leading-[1.55] text-muted">
										Sign in with an email code. Bring an inference key.
									</span>
									<span class="mt-4 font-mono text-[12px] text-ink">
										open console <span class="inline-block transition-transform group-hover:translate-x-1">→</span>
									</span>
								</a>
								<a
									class="group flex flex-col rounded-[10px] border border-line p-5 transition-colors hover:border-line-strong hover:bg-panel"
									data-analytics="deploy_clicked"
									data-location="v8-setup"
									href={DEPLOY}
									rel="noreferrer"
								>
									<Label>Self-hosted</Label>
									<span class="mt-3 text-[17px] font-semibold tracking-[-0.025em]">Run it on your account</span>
									<span class="mt-1.5 text-[13px] leading-[1.55] text-muted">
										One Worker, five Durable Objects, one R2 bucket.
									</span>
									<span class="mt-4 font-mono text-[12px] text-ink">
										deploy to cloudflare <span class="inline-block transition-transform group-hover:translate-x-1">↗</span>
									</span>
								</a>
							</aside>
						</div>
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="v8-start">
					<div class="chat-cta relative overflow-hidden rounded-[18px] border border-line">
						<div class={`${SHEET} relative px-6 py-14 sm:px-10 lg:py-20`}>
							<div class="min-w-0">
								<Label>§04 · First message</Label>
								<h2 class="mt-4 text-[clamp(2rem,4.5vw,3.25rem)] font-semibold leading-[1] tracking-[-0.045em]">
									Say hello to <span class="font-serif font-normal italic text-brand">eryn.</span>
								</h2>
								<div
									aria-hidden="true"
									class="mt-8 flex h-12 max-w-[34rem] items-center gap-3 rounded-full border border-line-strong bg-canvas pr-1.5 pl-4 text-[13.5px]"
								>
									<span class="min-w-0 flex-1 truncate">
										<span class="rounded bg-[rgba(147,166,255,0.15)] px-1 text-discord">@eryn</span>{" "}
										<span class="text-muted">hello — what can you do?</span>
										<span class="ml-0.5 inline-block h-4 w-px translate-y-[3px] bg-ink" />
									</span>
									<span class="grid size-9 flex-none place-items-center rounded-full bg-accent text-accent-ink">
										<Icon class="size-4" name="arrow-right" />
									</span>
								</div>
								<Action
									analytics="app_clicked"
									class={`${BUTTON.primary} ${BUTTON.lg} mt-8`}
									href={CONSOLE}
									location="v8-cta"
								>
									Start a server <Icon name="arrow-right" />
								</Action>
							</div>

							<aside
								aria-label="Note 07: Create, connect, send"
								class="relative mt-10 min-w-0 border-t border-line pt-5 lg:mt-[6.6rem] lg:border-t-0 lg:pt-0 lg:pl-5"
							>
								<span aria-hidden="true" class="absolute inset-y-0 left-0 hidden w-px bg-line lg:block" />
								<Leader top="top-[0.55rem]" />
								<div class="flex items-baseline gap-2.5">
									<span class="font-mono text-[11px] font-semibold text-brand">07</span>
									<Label>Next</Label>
								</div>
								<h3 class="mt-1.5 text-[14.5px] font-semibold tracking-[-0.015em]">Create, connect, send</h3>
								<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">
									Create a server, connect a chat, and send your first message.
								</p>
								<Action
									analytics="repository_clicked"
									class="mt-4 inline-flex font-mono text-[12px] text-ink transition-colors hover:text-brand"
									href={REPOSITORY}
									location="v8-cta"
								>
									read the source ↗
								</Action>
							</aside>
						</div>
					</div>
				</section>
			</main>

			<Footer class="border-t border-line text-faint" link="text-muted transition-colors hover:text-ink" width="max-w-[1280px]" />
		</div>
	);
}