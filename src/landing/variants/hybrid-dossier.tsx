import type { JSX } from "@solidjs/web";

import { BRAND } from "../../public";
import { CONSOLE, DEPLOY, FEATURES, REPOSITORY, STEPS, SUMMARY, TAGLINE } from "../content";
import { BrandIcon, Icon } from "../icons";
import { Action, Brand, BUTTON, Footer, SkipLink } from "../parts";

/**
 * 7 · Dossier. Blueprint's skeleton with Chat's proof: a revision block, a
 * spec table, the message path and the permission layers, with the Discord
 * and iMessage conversations filed as numbered exhibits the prose cites.
 */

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
	["Runtime", "Cloudflare Durable Objects"],
	["Surfaces", "Discord · iMessage (SendBlue)"],
	["Inference", "Bring your own key"],
	["Tools", "MCP servers · npm plugins"],
	["Access", "OpenCode permission rules"],
	["Source", "Open, self-hostable"],
] as const;

const REVISION = [
	["Doc", "ERN-07"],
	["Rev", "2026.12"],
	["Status", "In service"],
	["Class", "Open source"],
] as const;

const LAYERS = `server config permissions
  → the speaker's role
    → the conversation's rules
      → session grants        # last match wins`;

const MACHINE = `{
  "plugins": [{
    "package": "https://eryn.otbeaumont.me/machines/plugin.js",
    "options": { "pair": "WDJB-MJHT" }
  }]
}`;

/** What each marker in Exhibit A points at, cited from the prose. */
const NOTES_A = [
	["A.1", "A mention in a shared channel starts the turn."],
	["A.2", "Tool calls run through your linked MCP servers."],
	["A.3", "Acting outside the conversation needs approval, asked in the chat."],
] as const;

const NOTES_B = [
	["B.1", "The same agent, reached over iMessage."],
	["B.2", "Work handed to a paired machine."],
	["B.3", "Workspace files persist between chats."],
] as const;

function Label(props: { children: JSX.Element; class?: string }) {
	return (
		<span class={`font-mono text-[11px] uppercase tracking-[0.14em] text-faint ${props.class ?? ""}`}>{props.children}</span>
	);
}

/** A small numbered tag pinned onto an exhibit, matched by the notes below it. */
function Marker(props: { children: string; class?: string }) {
	return (
		<span
			class={`inline-flex h-[18px] flex-none items-center rounded-[4px] border border-[rgba(179,164,245,0.35)] bg-brand-bg px-1.5 font-mono text-[10px] font-medium tracking-[0.04em] text-brand ${props.class ?? ""}`}
		>
			{props.children}
		</span>
	);
}

/** An inline citation in the prose, styled like the marker it refers to. */
function Cite(props: { children: string }) {
	return (
		<span class="whitespace-nowrap rounded-[3px] border border-[rgba(179,164,245,0.3)] bg-brand-bg px-1 font-mono text-[0.85em] text-brand">
			{props.children}
		</span>
	);
}

function SectionHead(props: { index: string; title: string; children?: JSX.Element }) {
	return (
		<div class="grid gap-4 border-b border-line pb-6 md:grid-cols-[12rem_minmax(0,1fr)]">
			<Label>§{props.index}</Label>
			<div class="min-w-0">
				<h2 class="text-[clamp(1.5rem,3vw,2.25rem)] font-semibold leading-[1.1] tracking-[-0.035em] text-balance">
					{props.title}
				</h2>
				{props.children ? <p class="mt-3 max-w-[64ch] text-[14px] leading-[1.7] text-muted">{props.children}</p> : null}
			</div>
		</div>
	);
}

function Code(props: { title: string; children: string; note?: string }) {
	return (
		<figure class="flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-line bg-canvas">
			<figcaption class="flex h-9 items-center justify-between gap-3 border-b border-line px-3.5">
				<Label class="truncate">{props.title}</Label>
				{props.note ? <Label class="flex-none">{props.note}</Label> : null}
			</figcaption>
			<pre class="flex-1 overflow-x-auto p-4 font-mono text-[12px] leading-[1.7] text-muted">{props.children}</pre>
		</figure>
	);
}

function Avatar(props: { children: JSX.Element; class?: string }) {
	return (
		<span
			class={`grid size-8 flex-none place-items-center overflow-hidden rounded-full text-[12px] font-semibold ${props.class ?? ""}`}
		>
			{props.children}
		</span>
	);
}

function ToolChip(props: { children: JSX.Element }) {
	return (
		<span class="inline-flex h-6 max-w-full items-center gap-1.5 rounded-md border border-line bg-canvas px-2 font-mono text-[11px] text-muted">
			<Icon class="size-3 flex-none text-success" name="check" />
			<span class="truncate">{props.children}</span>
		</span>
	);
}

/** Exhibit A: a Discord thread, ending on the approval card. Decorative. */
function DiscordExhibit() {
	return (
		<div class="overflow-hidden rounded-[14px] border border-line-strong bg-panel shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]">
			<div class="flex h-11 items-center gap-2 border-b border-line px-4">
				<BrandIcon class="size-4 text-discord" name="discord" />
				<span class="text-[13px] font-semibold">
					<span class="text-faint">#</span> eng
				</span>
				<span class="ml-2 hidden text-[12px] text-faint sm:inline">Launch week</span>
			</div>
			<div class="flex flex-col gap-5 p-4 text-[13.5px] leading-[1.55] sm:p-5">
				<div class="flex gap-3">
					<Avatar class="bg-[#3b3566] text-brand">MJ</Avatar>
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-2 text-[13px]">
							<span class="font-semibold">maya</span>
							<span class="text-[11px] text-faint">Today 9:14</span>
							<Marker class="ml-auto">A.1</Marker>
						</div>
						<p class="text-[#d9d9d2]">
							<span class="rounded bg-[rgba(147,166,255,0.15)] px-1 text-discord">@eryn</span> what changed in last
							night's deploy? Post a summary in #announcements.
						</p>
					</div>
				</div>
				<div class="flex gap-3">
					<Avatar>
						<img alt="" class="size-full object-cover" height="32" src={BRAND.icon} width="32" />
					</Avatar>
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-1.5 text-[13px]">
							<span class="font-semibold">eryn</span>
							<span class="rounded bg-[#5865f2] px-1 text-[9.5px] font-semibold leading-[15px] text-white">APP</span>
							<span class="ml-1 text-[11px] text-faint">Today 9:14</span>
							<Marker class="ml-auto">A.2</Marker>
						</div>
						<div class="mt-1.5 flex flex-wrap gap-1.5">
							<ToolChip>github_list_commits</ToolChip>
							<ToolChip>linear_search_issues</ToolChip>
						</div>
						<p class="mt-2 text-[#d9d9d2]">
							14 commits, 3 issues closed. Biggest change: the new billing page. Draft is ready.
						</p>
						<div class="relative mt-3 rounded-xl border border-[rgba(224,160,74,0.35)] bg-canvas p-3.5 shadow-[0_0_0_4px_rgba(224,160,74,0.06)]">
							<Marker class="absolute -top-[10px] right-3">A.3</Marker>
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
				</div>
			</div>
		</div>
	);
}

/** Exhibit B: an iMessage chat. Decorative. */
function MessagesExhibit() {
	return (
		<div class="mx-auto w-full max-w-[300px] overflow-hidden rounded-[30px] border border-line-strong bg-[#0d0d0c] p-2 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.95)]">
			<div class="rounded-[24px] bg-panel">
				<div class="flex flex-col items-center gap-1 border-b border-line pt-5 pb-3">
					<img alt="" class="size-10 rounded-full" height="40" src={BRAND.icon} width="40" />
					<span class="text-[11px] text-muted">eryn</span>
				</div>
				<div class="flex flex-col gap-1.5 p-3.5 text-[13px] leading-[1.4]">
					<div class="flex items-center justify-end gap-2">
						<Marker>B.1</Marker>
						<p class="max-w-[78%] rounded-[18px] rounded-br-[5px] bg-[#0a84ff] px-3 py-2 text-white">
							is the build on my desktop done?
						</p>
					</div>
					<div class="flex items-center gap-2">
						<p class="max-w-[78%] rounded-[18px] rounded-bl-[5px] bg-raised px-3 py-2">
							Yes — finished on studio-mac 4 min ago. All tests passed.
						</p>
						<Marker>B.2</Marker>
					</div>
					<p class="ml-auto max-w-[78%] rounded-[18px] rounded-br-[5px] bg-[#0a84ff] px-3 py-2 text-white">
						nice. add "ship it" to tomorrow's notes
					</p>
					<div class="flex items-center gap-2">
						<p class="max-w-[78%] rounded-[18px] rounded-bl-[5px] bg-raised px-3 py-2">Added to notes/tomorrow.md ✓</p>
						<Marker>B.3</Marker>
					</div>
					<span class="mt-1 text-center text-[10px] text-faint">iMessage</span>
				</div>
			</div>
		</div>
	);
}

/** A framed exhibit: header strip, the decorative mockup, then readable notes. */
function Exhibit(props: {
	id: string;
	letter: string;
	title: string;
	meta: string;
	notes: readonly (readonly [string, string])[];
	class?: string;
	children: JSX.Element;
}) {
	return (
		<figure class={`flex min-w-0 flex-col border border-line bg-[#0e0e0d] ${props.class ?? ""}`} id={props.id}>
			<div class="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
				<Label class="text-ink">Exhibit {props.letter}</Label>
				<Label class="truncate">{props.meta}</Label>
			</div>
			<div aria-hidden="true" class="relative isolate flex flex-1 items-center px-4 py-8 sm:px-8 sm:py-10">
				<div class="bp-grid absolute inset-0 -z-10 opacity-60" />
				<div class="w-full min-w-0">{props.children}</div>
			</div>
			<figcaption class="border-t border-line px-4 py-4 sm:px-5">
				<p class="text-[13px] font-semibold tracking-[-0.01em]">
					Exhibit {props.letter} — {props.title}
				</p>
				<dl class="mt-3 grid gap-2">
					{props.notes.map(([key, note]) => (
						<div class="grid grid-cols-[2.75rem_minmax(0,1fr)] items-baseline gap-2">
							<dt class="font-mono text-[11px] text-brand">{key}</dt>
							<dd class="text-[12.5px] leading-[1.55] text-muted">{note}</dd>
						</div>
					))}
				</dl>
			</figcaption>
		</figure>
	);
}

export function DossierVariant() {
	return (
		<div class="min-h-screen overflow-x-clip bg-[#0f0f0e] text-ink">
			<SkipLink target="main-7" />
			<header class="sticky top-0 z-40 border-b border-line bg-[#0f0f0e]/90 backdrop-blur-md">
				<div class="mx-auto flex h-14 w-full max-w-[1280px] items-center gap-6 px-5 sm:px-8">
					<Brand />
					<nav aria-label="Primary" class="hidden items-center gap-5 font-mono text-[12px] text-faint lg:flex">
						<a class="transition-colors hover:text-ink" href="#v7-spec">
							§0 spec
						</a>
						<a class="transition-colors hover:text-ink" href="#v7-evidence">
							§1 evidence
						</a>
						<a class="transition-colors hover:text-ink" href="#v7-capabilities">
							§2 capabilities
						</a>
						<a class="transition-colors hover:text-ink" href="#v7-access">
							§3 access
						</a>
						<a class="transition-colors hover:text-ink" href="#v7-setup">
							§4 setup
						</a>
					</nav>
					<div class="ml-auto flex items-center gap-2">
						<Action
							analytics="repository_clicked"
							class={`${BUTTON.ghost} ${BUTTON.sm} hidden sm:inline-flex`}
							href={REPOSITORY}
							location="v7-nav"
						>
							<Icon name="github" /> GitHub
						</Action>
						<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.sm}`} href={CONSOLE} location="v7-nav">
							Open console
						</Action>
					</div>
				</div>
			</header>

			<main id="main-7">
				{/* §0 — Title page: revision block, claim, spec table, message path. */}
				<section class="relative isolate border-b border-line" id="v7-spec">
					<div aria-hidden="true" class="bp-grid bp-fade absolute inset-0 -z-10" />
					<div class="mx-auto w-full max-w-[1280px] px-5 pt-14 sm:px-8 lg:pt-20">
						<dl class="flex flex-wrap border border-line bg-[#0f0f0e]/80 font-mono text-[11px] uppercase tracking-[0.12em]">
							{REVISION.map(([key, value]) => (
								<div class="flex min-w-[50%] flex-1 items-center gap-2 border-line px-3.5 py-2.5 max-sm:odd:border-r max-sm:[&:nth-child(-n+2)]:border-b sm:min-w-0 sm:border-r sm:last:border-r-0">
									<dt class="text-faint">{key}</dt>
									<dd class={key === "Status" ? "flex items-center gap-1.5 text-success" : "text-ink"}>
										{key === "Status" ? <span class="size-1.5 rounded-full bg-success" /> : null}
										{value}
									</dd>
								</div>
							))}
						</dl>
					</div>

					<div class="mx-auto grid w-full max-w-[1280px] gap-14 px-5 pt-14 pb-16 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:pt-20">
						<div class="min-w-0">
							<Label>{TAGLINE}</Label>
							<h1 class="mt-5 text-[clamp(2.4rem,5.5vw,4.5rem)] font-semibold leading-[1] tracking-[-0.05em] text-balance">
								A hosted OpenCode agent, <span class="text-brand">filed under your messages.</span>
							</h1>
							<p class="mt-6 max-w-[56ch] text-[15px] leading-[1.7] text-muted">{SUMMARY}</p>
							<p class="mt-4 max-w-[56ch] text-[13.5px] leading-[1.7] text-faint">
								This document describes how it works. The conversations in <Cite>Exhibit A</Cite> and{" "}
								<Cite>Exhibit B</Cite> show how people actually meet it.
							</p>
							<div class="mt-9 flex flex-wrap gap-2">
								<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.md}`} href={CONSOLE} location="v7-hero">
									Use the hosted console <Icon name="arrow-right" />
								</Action>
								<Action analytics="deploy_clicked" class={`${BUTTON.outline} ${BUTTON.md}`} href={DEPLOY} location="v7-hero">
									Deploy to Cloudflare <Icon name="external" />
								</Action>
							</div>
						</div>

						<div class="min-w-0 self-end">
							<div class="flex items-center justify-between border border-b-0 border-line px-4 py-2.5">
								<Label class="text-ink">Table 1 — Specification</Label>
								<Label>7 rows</Label>
							</div>
							<dl class="border border-line bg-[#0f0f0e]/80 font-mono text-[12px]">
								{SPEC.map(([key, value]) => (
									<div class="grid grid-cols-[6.5rem_minmax(0,1fr)] border-b border-line last:border-b-0 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
										<dt class="border-r border-line px-3.5 py-3 uppercase tracking-[0.1em] text-faint sm:px-4">{key}</dt>
										<dd class="px-3.5 py-3 text-ink sm:px-4">{value}</dd>
									</div>
								))}
							</dl>
						</div>
					</div>

					<div class="mx-auto w-full max-w-[1280px] px-5 pb-20 sm:px-8">
						<figure class="border border-line bg-[#0f0f0e]/80">
							<figcaption class="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
								<Label class="text-ink">Fig. 1 — Message path</Label>
								<Label class="hidden sm:inline">one worker · five objects</Label>
							</figcaption>
							<pre
								aria-label="Discord reaches the Gateway and iMessage reaches a webhook; both feed the Server, which uses the Hub for policy and events and Machines for your computers. The browser reaches the Control object."
								class="overflow-x-auto p-6 font-mono text-[12.5px] leading-[1.75] text-[#cfcfc8] sm:p-8"
								role="img"
							>
								{DIAGRAM}
							</pre>
						</figure>
					</div>
				</section>

				{/* §1 — Evidence: the conversations, filed as exhibits. */}
				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="v7-evidence">
					<SectionHead index="01" title="Evidence: the agent, as people meet it">
						Fig. 1 is the plumbing. What people actually see is a chat. In <Cite>Exhibit A</Cite> a teammate asks for a
						deploy summary in Discord; the agent calls tools <Cite>A.2</Cite> and stops to ask before posting elsewhere{" "}
						<Cite>A.3</Cite>. In <Cite>Exhibit B</Cite> the same agent answers over iMessage, checks a paired machine{" "}
						<Cite>B.2</Cite>, and writes to its workspace <Cite>B.3</Cite>.
					</SectionHead>

					<div class="mt-10 grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
						<Exhibit
							id="v7-exhibit-a"
							letter="A"
							meta="Discord · #eng"
							notes={NOTES_A}
							title="A request in a shared channel, with an approval in the thread."
						>
							<div class="mx-auto max-w-[600px]">
								<DiscordExhibit />
							</div>
						</Exhibit>
						<Exhibit
							id="v7-exhibit-b"
							letter="B"
							meta="iMessage · direct"
							notes={NOTES_B}
							title="A quick check-in from a phone."
						>
							<MessagesExhibit />
						</Exhibit>
					</div>

					<blockquote class="mt-12 grid gap-4 border-l-2 border-brand py-1 pl-5 md:grid-cols-[12rem_minmax(0,1fr)] md:border-l-0 md:pl-0">
						<Label class="md:pt-2">Field note</Label>
						<div class="min-w-0 md:border-l-2 md:border-brand md:pl-6">
							<p class="max-w-[40ch] text-[clamp(1.25rem,2.4vw,1.75rem)] font-medium leading-[1.3] tracking-[-0.025em] text-balance">
								“nice. add ‘ship it’ to tomorrow's notes”
							</p>
							<p class="mt-3 max-w-[60ch] text-[13.5px] leading-[1.7] text-muted">
								The best line in this document isn't ours. It's somebody finishing their day from their phone, and an
								agent that remembers it in the morning. <Cite>Exhibit B</Cite>
							</p>
						</div>
					</blockquote>
				</section>

				{/* §2 — Capabilities as a numbered register. */}
				<section class="border-y border-line bg-[#121211]" id="v7-capabilities">
					<div class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8">
						<SectionHead index="02" title="Capabilities">
							Each item is configured in the console and stored per server. The right-hand column is something you might
							say that uses it.
						</SectionHead>
						<div class="divide-y divide-line border-b border-line">
							{FEATURES.map((feature, index) => (
								<div class="grid gap-x-6 gap-y-2 py-6 md:grid-cols-[12rem_minmax(0,1fr)] lg:grid-cols-[12rem_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-baseline">
									<div class="flex items-center gap-3">
										<span class="font-mono text-[12px] text-faint">{`2.${index + 1}`}</span>
										<span class="font-mono text-[11px] uppercase tracking-[0.12em] text-faint">{feature.area}</span>
									</div>
									<h3 class="flex items-center gap-2.5 text-[16px] font-semibold tracking-[-0.015em]">
										<Icon class="size-4 flex-none text-brand" name={feature.icon} />
										{feature.title}
									</h3>
									<p class="text-[13.5px] leading-[1.6] text-muted md:col-start-2 lg:col-start-auto">{feature.body}</p>
									<p class="self-start justify-self-start rounded-[12px] rounded-bl-[3px] border border-line bg-raised px-3 py-1.5 text-[12.5px] text-ink md:col-start-2 lg:col-start-auto">
										{feature.example}
									</p>
								</div>
							))}
						</div>
					</div>
				</section>

				{/* §3 — Access and machines, cross-referenced to the approval card. */}
				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="v7-access">
					<SectionHead index="03" title="Access and machines">
						Roles are OpenCode permission rules, evaluated by OpenCode itself. The layers below are applied in order; the
						last match wins. When a rule says ask, the question arrives in the chat, as in <Cite>A.3</Cite>.
					</SectionHead>

					<div class="mt-10 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
						<Code note="Fig. 2" title="permission layers">
							{LAYERS}
						</Code>

						<figure class="flex min-w-0 flex-col border border-line bg-canvas">
							<figcaption class="flex h-9 items-center justify-between border-b border-line px-3.5">
								<Label>Approval outcomes · ref. A.3</Label>
								<Label>Fig. 3</Label>
							</figcaption>
							<dl class="flex-1 divide-y divide-line text-[13px]">
								<div class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-3 px-4 py-3.5">
									<dt>
										<span class="rounded-md bg-[#248046] px-2 py-1 text-[11.5px] font-medium text-white">Allow once</span>
									</dt>
									<dd class="text-muted">This call goes ahead. The next one asks again.</dd>
								</div>
								<div class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-3 px-4 py-3.5">
									<dt>
										<span class="rounded-md bg-raised px-2 py-1 text-[11.5px] font-medium">Always</span>
									</dt>
									<dd class="text-muted">Recorded as a session grant, the last layer in Fig. 2.</dd>
								</div>
								<div class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-3 px-4 py-3.5">
									<dt>
										<span class="rounded-md bg-raised px-2 py-1 text-[11.5px] font-medium text-[#f08b83]">Block</span>
									</dt>
									<dd class="text-muted">The tool call is refused.</dd>
								</div>
							</dl>
						</figure>
					</div>

					<div class="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-stretch">
						<div class="flex min-w-0 flex-col justify-center border border-line p-6">
							<Label>3.2 · Machines</Label>
							<p class="mt-3 max-w-[52ch] text-[14px] leading-[1.7] text-muted">
								A machine is any computer running OpenCode with Eryn's plugin. Pair it with a code and the agent can hand
								it work, as in <Cite>B.2</Cite>. Opt-in, per server, and revocable at any time.
							</p>
						</div>
						<Code note="Fig. 4" title="~/.config/opencode/opencode.jsonc">
							{MACHINE}
						</Code>
					</div>
				</section>

				{/* §4 — Setup procedure. */}
				<section class="border-y border-line bg-[#121211]" id="v7-setup">
					<div class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8">
						<SectionHead index="04" title="Setup procedure">
							Mirrors the checklist on the console's Overview page.
						</SectionHead>
						<ol class="grid border-b border-line sm:grid-cols-2 lg:grid-cols-4">
							{STEPS.map((step, index) => (
								<li class="border-b border-line py-7 last:border-b-0 sm:border-b-0 sm:px-6 sm:odd:border-r sm:odd:pl-0 lg:border-r lg:first:pl-0 lg:last:border-r-0 sm:[&:nth-child(-n+2)]:border-b lg:[&:nth-child(-n+2)]:border-b-0">
									<span class="font-mono text-[12px] text-faint">{`4.${index + 1}`}</span>
									<h3 class="mt-3 text-[15px] font-semibold">{step.title}</h3>
									<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">{step.body}</p>
								</li>
							))}
						</ol>
					</div>
				</section>

				{/* Sign-off: the closing CTA, set as the last page of the document. */}
				<section class="relative isolate mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8">
					<div class="border border-line bg-panel">
						<div class="flex items-center justify-between gap-3 border-b border-line px-5 py-2.5">
							<Label class="text-ink">§05 · Sign-off</Label>
							<Label>End of document</Label>
						</div>
						<div class="grid gap-10 p-6 sm:p-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-end">
							<div class="min-w-0">
								<h2 class="text-[clamp(2rem,4vw,3rem)] font-semibold leading-[1.05] tracking-[-0.045em] text-balance">
									Read enough? <span class="text-brand">Send it a message.</span>
								</h2>
								<p class="mt-4 max-w-[48ch] text-[14.5px] leading-[1.65] text-muted">
									Create a server, connect a chat, and file your own Exhibit A.
								</p>
							</div>
							<div class="grid gap-3 sm:grid-cols-2">
								<a
									class="group flex flex-col border border-line bg-canvas p-5 transition-colors hover:border-line-strong hover:bg-raised"
									data-analytics="app_clicked"
									data-location="v7-cta"
									href={CONSOLE}
								>
									<Label>Hosted</Label>
									<span class="mt-3 text-[17px] font-semibold tracking-[-0.02em]">Use the console</span>
									<span class="mt-1.5 text-[13px] leading-[1.55] text-muted">Sign in with an email code. Bring an inference key.</span>
									<span class="mt-5 inline-flex items-center gap-1.5 font-mono text-[12px] text-ink">
										open console
										<Icon class="size-3.5 transition-transform group-hover:translate-x-1" name="arrow-right" />
									</span>
								</a>
								<a
									class="group flex flex-col border border-line bg-canvas p-5 transition-colors hover:border-line-strong hover:bg-raised"
									data-analytics="deploy_clicked"
									data-location="v7-cta"
									href={DEPLOY}
									rel="noreferrer"
								>
									<Label>Self-hosted</Label>
									<span class="mt-3 text-[17px] font-semibold tracking-[-0.02em]">Run it yourself</span>
									<span class="mt-1.5 text-[13px] leading-[1.55] text-muted">One Worker, five Durable Objects, one R2 bucket.</span>
									<span class="mt-5 inline-flex items-center gap-1.5 font-mono text-[12px] text-ink">
										deploy to cloudflare
										<Icon class="size-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" name="external" />
									</span>
								</a>
							</div>
						</div>
					</div>
				</section>
			</main>

			<Footer class="border-t border-line font-mono text-faint" link="text-muted transition-colors hover:text-ink" width="max-w-[1280px]" />
		</div>
	);
}