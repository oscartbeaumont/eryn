import type { JSX } from "@solidjs/web";

import { CONSOLE, FEATURES, REPOSITORY, STEPS, SUMMARY } from "../content";
import { BrandIcon, Icon } from "../icons";
import type { IconName } from "../icons";
import { Action, Brand, BUTTON, Footer, SkipLink } from "../parts";

/**
 * 1 · Console. The landing page as the console's own front door: the same
 * header, panels, rows and badges, with a faithful console screen as the hero.
 */

type Tone = "outline" | "success" | "brand" | "info" | "warning";

const BADGE: Record<Tone, string> = {
	outline: "border-line bg-panel text-muted",
	success: "border-transparent bg-[rgba(79,191,143,0.1)] text-success",
	brand: "border-transparent bg-brand-bg text-brand",
	info: "border-transparent bg-[rgba(122,162,247,0.1)] text-info",
	warning: "border-transparent bg-[rgba(224,160,74,0.1)] text-warning",
};

function Badge(props: { tone?: Tone; dot?: boolean; children: JSX.Element }) {
	return (
		<span
			class={`inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-[4px] border px-1.5 text-[11px] font-medium leading-none ${BADGE[props.tone ?? "outline"]}`}
		>
			{props.dot ? <span class="size-[5px] rounded-full bg-current" /> : null}
			{props.children}
		</span>
	);
}

function Mark(props: { icon?: IconName; brand?: "discord" | "imessage" | "mcp"; tone?: string; class?: string }) {
	return (
		<span
			class={`grid size-[30px] flex-none place-items-center rounded-lg border ${props.tone ?? "border-line bg-raised text-muted"} ${props.class ?? ""}`}
		>
			{props.brand ? (
				<BrandIcon class="size-[15px]" name={props.brand} />
			) : (
				<Icon class="size-[15px]" name={props.icon ?? "sparkles"} />
			)}
		</span>
	);
}

const DISCORD_TONE = "border-[rgba(147,166,255,0.2)] bg-[rgba(147,166,255,0.08)] text-discord";
const IMESSAGE_TONE = "border-[rgba(79,191,143,0.2)] bg-[rgba(79,191,143,0.1)] text-success";
const BRAND_TONE = "border-[rgba(179,164,245,0.2)] bg-brand-bg text-brand";

function Panel(props: { title: string; description?: string; action?: JSX.Element; children: JSX.Element; class?: string }) {
	return (
		<section
			class={`overflow-hidden rounded-[10px] border border-line bg-panel shadow-[0_1px_2px_rgba(0,0,0,0.4),0_0_0_1px_rgba(255,255,255,0.02)] ${props.class ?? ""}`}
		>
			<div class="flex items-start justify-between gap-3.5 border-b border-line p-4">
				<div>
					<div class="text-[12px] font-semibold leading-tight">{props.title}</div>
					{props.description ? (
						<div class="mt-1 text-[12px] leading-normal text-muted">{props.description}</div>
					) : null}
				</div>
				{props.action}
			</div>
			{props.children}
		</section>
	);
}

function Row(props: { mark: JSX.Element; title: JSX.Element; sub: JSX.Element; end?: JSX.Element }) {
	return (
		<div class="flex min-h-12 items-center gap-3 border-line px-4 py-[11px] [&+&]:border-t">
			{props.mark}
			<div class="min-w-0 flex-1">
				<div class="flex items-center gap-[7px] truncate text-[12px] font-medium">{props.title}</div>
				<div class="mt-0.5 truncate text-[11px] text-muted">{props.sub}</div>
			</div>
			{props.end}
		</div>
	);
}

function ConsoleScreen() {
	const tabs = ["Overview", "Connections", "Access", "Inference", "MCP", "Automations", "Configuration"];

	return (
		<div aria-hidden="true" class="min-w-[920px] bg-page text-[13px] text-ink">
			<div class="flex h-[52px] items-center gap-[22px] border-b border-line bg-shell px-7">
				<div class="flex items-center gap-[9px]">
					<span class="size-7 rounded-lg bg-[url(/brand/icon-64.png)] bg-cover shadow-[0_0_0_1px_rgba(255,255,255,0.08)]" />
					<span class="text-[15px] font-semibold tracking-[-0.035em]">eryn</span>
				</div>
				<div class="flex items-center gap-0.5 text-[12px] font-medium text-muted">
					<span class="flex h-[30px] items-center gap-1.5 rounded-[7px] bg-[#1d1d21] px-2.5 text-ink shadow-[inset_0_0_0_1px_rgba(255,255,255,0.035)]">
						<Icon class="size-3.5" name="servers" /> Servers
					</span>
					<span class="flex h-[30px] items-center gap-1.5 px-2.5">
						<Icon class="size-3.5" name="users" /> Account
					</span>
				</div>
				<div class="ml-auto flex items-center gap-2">
					<span class="grid size-[26px] place-items-center rounded-full border border-line-strong bg-raised text-[10px] font-semibold text-muted">
						AK
					</span>
				</div>
			</div>

			<div class="border-b border-line px-7 pt-[18px]">
				<div class="flex items-center gap-3">
					<span class="grid size-[34px] place-items-center rounded-[9px] border border-line-strong bg-raised text-[12px] font-semibold text-muted">
						HQ
					</span>
					<div>
						<div class="text-[15px] font-semibold tracking-[-0.02em]">Household</div>
						<div class="mt-0.5 text-[10.5px] text-faint">Discord · 2 iMessage numbers · 4 members</div>
					</div>
				</div>
				<div class="pt-3.5 pb-3.5">
					<div class="inline-flex h-8 items-center gap-px rounded-lg border border-line bg-panel p-0.5">
						{tabs.map((tab, index) => (
							<span
								class={`flex h-[26px] items-center rounded-md px-2.5 text-[12px] font-medium ${index === 0 ? "bg-raised text-ink shadow-[0_1px_2px_rgba(0,0,0,0.4)]" : "text-muted"}`}
							>
								{tab}
							</span>
						))}
					</div>
				</div>
			</div>

			<div class="flex flex-col gap-4 px-7 pt-7 pb-10">
				<div class="flex items-end justify-between border-b border-line pb-5">
					<div>
						<div class="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-faint">Server</div>
						<div class="mt-[7px] text-[20px] font-semibold tracking-[-0.025em]">Overview</div>
						<div class="mt-1.5 text-[12.5px] text-muted">
							One agent, its workspace, and every conversation it can reach.
						</div>
					</div>
					<span class="rounded-[4px] border border-line bg-raised px-[5px] py-px font-mono text-[10.5px] text-muted">
						anthropic/claude-opus-5-5
					</span>
				</div>

				<div class="grid grid-cols-4 gap-px overflow-hidden rounded-[10px] border border-line bg-line">
					{[
						["Conversations", "7", "Across every surface"],
						["Connections", "3", "Discord, iMessage, MCP"],
						["MCP servers", "5", "4 in the agent"],
						["Automations", "2", "2 active"],
					].map(([label, value, hint]) => (
						<div class="bg-panel px-4 py-[13px]">
							<div class="text-[10px] font-semibold uppercase tracking-[0.09em] text-faint">{label}</div>
							<div class="mt-[5px] text-[18px] font-semibold tracking-[-0.025em] tabular-nums">{value}</div>
							<div class="mt-0.5 text-[11px] text-muted">{hint}</div>
						</div>
					))}
				</div>

				<div class="grid grid-cols-[1.75fr_1fr] items-start gap-4">
					<Panel
						action={
							<span class="flex items-center gap-1 text-[11.5px] font-medium text-muted">
								Manage <Icon class="size-[13px]" name="arrow-right" />
							</span>
						}
						description="Where the agent can be reached."
						title="Conversations"
					>
						<Row
							end={<Badge dot tone="success">Watching</Badge>}
							mark={<Mark brand="discord" tone={DISCORD_TONE} />}
							sub="Household · Discord channel"
							title="#general"
						/>
						<Row
							end={<Badge dot tone="success">Watching</Badge>}
							mark={<Mark brand="discord" tone={DISCORD_TONE} />}
							sub="Thread in #trips · started by the agent"
							title="Lisbon in May"
						/>
						<Row
							end={<Badge tone="info">Personal</Badge>}
							mark={<Mark brand="imessage" tone={IMESSAGE_TONE} />}
							sub="iMessage · only answers its owner"
							title="+1 (415) 555‑0142"
						/>
						<Row
							end={<Badge dot tone="warning">Asking</Badge>}
							mark={<Mark brand="imessage" tone={IMESSAGE_TONE} />}
							sub="Waiting for approval: calendar_create_event"
							title="Family"
						/>
					</Panel>
					<Panel description="Inference, tools, and the model behind this server." title="Agent">
						<Row
							mark={<Mark icon="sparkles" tone={BRAND_TONE} />}
							sub="claude-opus-5-5"
							title="Model"
						/>
						<Row mark={<Mark icon="key" />} sub="1 provider connected" title="Inference" />
						<Row mark={<Mark brand="mcp" tone={BRAND_TONE} />} sub="5 available · 4 in the agent" title="MCP servers" />
						<Row mark={<Mark icon="terminal" />} sub="studio-mac · online" title="Machines" />
					</Panel>
				</div>
			</div>
		</div>
	);
}

export function ConsoleVariant() {
	return (
		<div class="min-h-screen bg-page text-ink">
			<SkipLink target="main-1" />
			<header class="sticky top-0 z-40 border-b border-line bg-shell/90 backdrop-blur-md">
				<div class="mx-auto flex h-[52px] w-full max-w-[1200px] items-center gap-[22px] px-5 sm:px-7">
					<Brand />
					<nav aria-label="Primary" class="hidden items-center gap-0.5 text-[12px] font-medium text-muted md:flex">
						<a class="flex h-[30px] items-center rounded-[7px] px-2.5 transition-colors hover:bg-panel hover:text-ink" href="#v1-features">
							Features
						</a>
						<a class="flex h-[30px] items-center rounded-[7px] px-2.5 transition-colors hover:bg-panel hover:text-ink" href="#v1-setup">
							Setup
						</a>
						<a class="flex h-[30px] items-center rounded-[7px] px-2.5 transition-colors hover:bg-panel hover:text-ink" href={REPOSITORY} rel="noreferrer">
							GitHub
						</a>
					</nav>
					<div class="ml-auto flex items-center gap-2">
						<Action analytics="app_clicked" class={`${BUTTON.ghost} ${BUTTON.sm}`} href={CONSOLE} location="v1-nav">
							Sign in
						</Action>
						<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.sm}`} href={CONSOLE} location="v1-nav">
							Open console
						</Action>
					</div>
				</div>
			</header>

			<main id="main-1">
				<section class="console-glow">
					<div class="mx-auto w-full max-w-[1200px] px-5 pt-20 pb-14 sm:px-7 lg:pt-28">
						<div class="flex flex-wrap items-center gap-1.5">
							<Badge tone="brand" dot>OpenCode agent</Badge>
							<Badge>
								<BrandIcon class="size-3 text-discord" name="discord" /> Discord
							</Badge>
							<Badge>
								<BrandIcon class="size-3 text-success" name="imessage" /> iMessage
							</Badge>
						</div>
						<h1 class="mt-5 max-w-[17ch] text-[clamp(2.5rem,6vw,4.25rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-balance">
							Your personal agent, in the chats you already use.
						</h1>
						<p class="mt-5 max-w-[60ch] text-[15px] leading-[1.65] text-muted">{SUMMARY}</p>
						<div class="mt-8 flex flex-wrap items-center gap-2">
							<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.md}`} href={CONSOLE} location="v1-hero">
								Open the console <Icon name="arrow-right" />
							</Action>
							<Action analytics="repository_clicked" class={`${BUTTON.outline} ${BUTTON.md}`} href={REPOSITORY} location="v1-hero">
								<Icon name="github" /> GitHub
							</Action>
						</div>
					</div>

					<div class="mx-auto w-full max-w-[1200px] px-5 sm:px-7">
						<div
							aria-label="The Eryn console showing a server overview"
							class="mock-fade overflow-hidden rounded-t-[14px] border border-b-0 border-line-strong shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)]"
							role="img"
						>
							<div class="flex h-8 items-center gap-1.5 border-b border-line bg-canvas px-3">
								<span class="size-2.5 rounded-full bg-line-strong" />
								<span class="size-2.5 rounded-full bg-line-strong" />
								<span class="size-2.5 rounded-full bg-line-strong" />
								<span class="mx-auto font-mono text-[10.5px] text-faint">eryn.otbeaumont.me/console</span>
							</div>
							<div class="max-h-[720px] overflow-hidden">
								<ConsoleScreen />
							</div>
						</div>
					</div>
				</section>

				<section class="border-t border-line bg-canvas" id="v1-features">
					<div class="mx-auto w-full max-w-[1200px] px-5 py-20 sm:px-7">
						<div class="flex flex-col gap-2 border-b border-line pb-5">
							<div class="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-faint">Features</div>
							<h2 class="text-[clamp(1.5rem,3vw,2rem)] font-semibold tracking-[-0.035em]">
								Everything an agent needs, in one place.
							</h2>
						</div>
						<div class="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
							{FEATURES.map((feature) => (
								<article class="flex items-start gap-[11px] rounded-[11px] border border-line bg-panel p-[15px] shadow-[0_1px_2px_rgba(0,0,0,0.4)] transition-colors hover:border-line-strong hover:bg-raised">
									<Mark class="size-[34px] rounded-[9px]" icon={feature.icon} />
									<div class="min-w-0">
										<div class="flex items-center gap-2">
											<h3 class="text-[13px] font-semibold">{feature.title}</h3>
										</div>
										<p class="mt-1 text-[12px] leading-[1.55] text-muted">{feature.body}</p>
										<div class="mt-2.5">
											<Badge>{feature.area}</Badge>
										</div>
									</div>
								</article>
							))}
						</div>
					</div>
				</section>

				<section class="border-t border-line bg-page" id="v1-setup">
					<div class="mx-auto grid w-full max-w-[1200px] items-start gap-10 px-5 py-20 sm:px-7 lg:grid-cols-[1fr_1.4fr]">
						<div class="lg:sticky lg:top-24">
							<div class="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-faint">Setup</div>
							<h2 class="mt-2 text-[clamp(1.5rem,3vw,2rem)] font-semibold tracking-[-0.035em]">
								Four steps, all in the browser.
							</h2>
							<p class="mt-3 max-w-[44ch] text-[13.5px] leading-[1.65] text-muted">
								This is the same checklist the console shows on a new server. Optional
								extras — personal MCP servers, paired machines, plugins — come after.
							</p>
						</div>
						<Panel action={<Badge>0/{STEPS.length}</Badge>} description="What a new server needs." title="Setup">
							{STEPS.map((step, index) => (
								<div class="flex min-h-[54px] items-center gap-[11px] border-line px-4 py-3 [&+&]:border-t">
									<span class="grid size-[21px] flex-none place-items-center rounded-full border border-line-strong text-[10px] font-semibold text-faint">
										{index + 1}
									</span>
									<div class="min-w-0 flex-1">
										<div class="text-[12.5px] font-medium">{step.title}</div>
										<div class="mt-0.5 text-[11.5px] leading-[1.45] text-muted">{step.body}</div>
									</div>
								</div>
							))}
						</Panel>
					</div>
				</section>

				<section class="border-t border-line bg-canvas">
					<div class="mx-auto w-full max-w-[1200px] px-5 py-20 sm:px-7">
						<div class="flex flex-col items-start justify-between gap-6 rounded-[14px] border border-line bg-panel p-7 shadow-[0_1px_2px_rgba(0,0,0,0.4)] sm:p-9 md:flex-row md:items-center">
							<div>
								<h2 class="text-[22px] font-semibold tracking-[-0.03em]">Bring your own agent.</h2>
								<p class="mt-1.5 max-w-[56ch] text-[13px] leading-[1.6] text-muted">
									Sign in with an email code. No password, no card — just your inference key.
								</p>
							</div>
							<div class="flex flex-wrap gap-2">
								<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.md}`} href={CONSOLE} location="v1-cta">
									Open the console
								</Action>
								<Action analytics="deploy_clicked" class={`${BUTTON.outline} ${BUTTON.md}`} href={`${REPOSITORY}#readme`} location="v1-cta">
									Self-host it
								</Action>
							</div>
						</div>
					</div>
				</section>
			</main>

			<Footer class="border-t border-line bg-canvas text-faint" link="text-muted transition-colors hover:text-ink" />
		</div>
	);
}