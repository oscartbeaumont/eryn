import type { JSX } from "@solidjs/web";

import { BRAND } from "../../public";
import { CONSOLE, FEATURES, REPOSITORY, STEPS, SUMMARY } from "../content";
import { BrandIcon, Icon } from "../icons";
import { Action, Brand, BUTTON, Footer, SkipLink } from "../parts";

/**
 * 3 · Chat. Leads with the product as people meet it: a conversation. The
 * hero is a Discord thread and an iMessage chat, including the in-chat
 * approval every surface shares. Softer radii, a violet glow, same tokens.
 */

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

function ToolChip(props: { children: JSX.Element }) {
	return (
		<span class="inline-flex h-6 items-center gap-1.5 rounded-md border border-line bg-canvas px-2 font-mono text-[11px] text-muted">
			<Icon class="size-3 text-success" name="check" />
			{props.children}
		</span>
	);
}

function DiscordWindow() {
	return (
		<div class="overflow-hidden rounded-[18px] border border-line-strong bg-panel shadow-[0_40px_100px_-30px_rgba(0,0,0,0.9)]">
			<div class="flex h-12 items-center gap-2 border-b border-line px-4">
				<BrandIcon class="size-4 text-discord" name="discord" />
				<span class="text-[13px] font-semibold">
					<span class="text-faint">#</span> eng
				</span>
				<span class="ml-2 hidden text-[12px] text-faint sm:inline">Launch week</span>
			</div>
			<div class="flex flex-col gap-5 p-5 text-[13.5px] leading-[1.55]">
				<div class="flex gap-3">
					<Avatar class="bg-[#3b3566] text-brand">MJ</Avatar>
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
				<div class="flex gap-3">
					<ErynAvatar />
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-1.5 text-[13px]">
							<span class="font-semibold">eryn</span>
							<span class="rounded bg-[#5865f2] px-1 text-[9.5px] font-semibold leading-[15px] text-white">APP</span>
							<span class="ml-1 text-[11px] text-faint">Today 9:14</span>
						</div>
						<div class="mt-1.5 flex flex-wrap gap-1.5">
							<ToolChip>github_list_commits</ToolChip>
							<ToolChip>linear_search_issues</ToolChip>
						</div>
						<p class="mt-2 text-[#d9d9d2]">
							14 commits, 3 issues closed. Biggest change: the new billing page. Draft is ready.
						</p>
						<div class="mt-3 rounded-xl border border-line bg-canvas p-3.5">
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
					</div>
				</div>
			</div>
		</div>
	);
}

function MessagesWindow() {
	return (
		<div class="w-[300px] overflow-hidden rounded-[30px] border border-line-strong bg-[#0d0d0c] p-2 shadow-[0_40px_100px_-30px_rgba(0,0,0,0.95)]">
			<div class="rounded-[24px] bg-panel">
				<div class="flex flex-col items-center gap-1 border-b border-line pt-5 pb-3">
					<img alt="" class="size-10 rounded-full" height="40" src={BRAND.icon} width="40" />
					<span class="text-[11px] text-muted">eryn</span>
				</div>
				<div class="flex flex-col gap-1.5 p-3.5 text-[13px] leading-[1.4]">
					<p class="ml-auto max-w-[78%] rounded-[18px] rounded-br-[5px] bg-[#0a84ff] px-3 py-2 text-white">
						is the build on my desktop done?
					</p>
					<p class="max-w-[82%] rounded-[18px] rounded-bl-[5px] bg-raised px-3 py-2">
						Yes — finished on studio-mac 4 min ago. All tests passed.
					</p>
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

export function ChatVariant() {
	return (
		<div class="min-h-screen bg-canvas text-ink">
			<SkipLink target="main-3" />
			<header class="sticky top-3 z-40 px-4">
				<div class="mx-auto mt-3 flex h-12 w-full max-w-[880px] items-center gap-4 rounded-full border border-line bg-shell/85 pr-1.5 pl-3 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.6)] backdrop-blur-md">
					<Brand />
					<nav aria-label="Primary" class="mx-auto hidden items-center gap-6 text-[13px] text-muted sm:flex">
						<a class="transition-colors hover:text-ink" href="#v3-features">
							Features
						</a>
						<a class="transition-colors hover:text-ink" href="#v3-setup">
							Setup
						</a>
						<a class="transition-colors hover:text-ink" href={REPOSITORY} rel="noreferrer">
							GitHub
						</a>
					</nav>
					<Action
						analytics="app_clicked"
						class={`${BUTTON.primary} ml-auto h-9 rounded-full px-4 text-[13px] sm:ml-0`}
						href={CONSOLE}
						location="v3-nav"
					>
						Get started
					</Action>
				</div>
			</header>

			<main id="main-3">
				<section class="chat-glow -mt-[60px] pt-[60px]">
					<div class="mx-auto flex w-full max-w-[1200px] flex-col items-center px-5 pt-20 text-center sm:px-8 lg:pt-28">
						<span class="inline-flex items-center gap-2 rounded-full border border-line bg-panel py-1 pr-3 pl-1.5 text-[12px] text-muted">
							<span class="flex -space-x-1">
								<span class="grid size-5 place-items-center rounded-full bg-[#5865f2] text-white">
									<BrandIcon class="size-3" name="discord" />
								</span>
								<span class="grid size-5 place-items-center rounded-full bg-[#34c759] text-white">
									<BrandIcon class="size-3" name="imessage" />
								</span>
							</span>
							Works in Discord and iMessage
						</span>
						<h1 class="mt-6 max-w-[14ch] text-[clamp(2.75rem,7vw,5.5rem)] font-semibold leading-[0.98] tracking-[-0.05em] text-balance">
							Message your agent. <span class="text-brand">It does the work.</span>
						</h1>
						<p class="mt-6 max-w-[58ch] text-[16px] leading-[1.65] text-muted">{SUMMARY}</p>
						<div class="mt-8 flex flex-wrap justify-center gap-2.5">
							<Action
								analytics="app_clicked"
								class={`${BUTTON.primary} ${BUTTON.lg} rounded-full`}
								href={CONSOLE}
								location="v3-hero"
							>
								Start a server <Icon name="arrow-right" />
							</Action>
							<Action
								analytics="repository_clicked"
								class={`${BUTTON.outline} ${BUTTON.lg} rounded-full`}
								href={REPOSITORY}
								location="v3-hero"
							>
								<Icon name="github" /> View source
							</Action>
						</div>
					</div>

					<div aria-hidden="true" class="mx-auto mt-20 flex w-full max-w-[1040px] items-end justify-center gap-6 px-5 pb-24 text-left sm:px-8">
						<div class="min-w-0 max-w-[620px] flex-1">
							<DiscordWindow />
						</div>
						<div class="mb-[-40px] hidden flex-none md:block">
							<MessagesWindow />
						</div>
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1200px] px-5 py-24 sm:px-8" id="v3-features">
					<h2 class="mx-auto max-w-[20ch] text-center text-[clamp(2rem,4vw,3rem)] font-semibold leading-[1.05] tracking-[-0.045em] text-balance">
						Ask in plain language. It knows where everything is.
					</h2>
					<div class="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
						{FEATURES.map((feature) => (
							<article class="flex flex-col rounded-[18px] border border-line bg-panel p-6 transition-colors hover:border-line-strong">
								<span class="grid size-10 place-items-center rounded-xl border border-[rgba(179,164,245,0.2)] bg-brand-bg text-brand">
									<Icon class="size-[18px]" name={feature.icon} />
								</span>
								<h3 class="mt-5 text-[16px] font-semibold tracking-[-0.02em]">{feature.title}</h3>
								<p class="mt-2 flex-1 text-[13.5px] leading-[1.6] text-muted">{feature.body}</p>
								<p class="mt-5 self-start rounded-[14px] rounded-bl-[4px] bg-raised px-3 py-1.5 text-[12.5px] text-ink">
									{feature.example}
								</p>
							</article>
						))}
					</div>
				</section>

				<section class="border-y border-line bg-page" id="v3-setup">
					<div class="mx-auto w-full max-w-[1200px] px-5 py-24 sm:px-8">
						<h2 class="text-center text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold tracking-[-0.04em]">
							Up and talking in minutes.
						</h2>
						<ol class="relative mt-14 grid gap-8 md:grid-cols-4">
							<span aria-hidden="true" class="absolute top-4 right-[12.5%] left-[12.5%] hidden h-px bg-line-strong md:block" />
							{STEPS.map((step, index) => (
								<li class="relative flex flex-col items-center text-center">
									<span class="grid size-8 place-items-center rounded-full border border-line-strong bg-panel text-[12px] font-semibold text-brand">
										{index + 1}
									</span>
									<h3 class="mt-4 text-[15px] font-semibold">{step.title}</h3>
									<p class="mt-1.5 max-w-[28ch] text-[13px] leading-[1.6] text-muted">{step.body}</p>
								</li>
							))}
						</ol>
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1200px] px-5 py-24 sm:px-8">
					<div class="relative overflow-hidden rounded-[28px] border border-line chat-cta px-6 py-20 text-center">
						<h2 class="text-[clamp(2rem,4vw,3rem)] font-semibold tracking-[-0.045em]">Say hello to eryn.</h2>
						<p class="mx-auto mt-3 max-w-[48ch] text-[15px] leading-[1.6] text-muted">
							Create a server, connect a chat, and send your first message.
						</p>
						<Action
							analytics="app_clicked"
							class={`${BUTTON.primary} ${BUTTON.lg} mt-8 rounded-full`}
							href={CONSOLE}
							location="v3-cta"
						>
							Start a server <Icon name="arrow-right" />
						</Action>
					</div>
				</section>
			</main>

			<Footer class="border-t border-line text-faint" link="text-muted transition-colors hover:text-ink" />
		</div>
	);
}