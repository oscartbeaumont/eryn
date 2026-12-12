import type { JSX } from "@solidjs/web";

import { CONSOLE, DEPLOY, FEATURES, REPOSITORY, STEPS } from "../content";
import { Icon } from "../icons";
import { Action, BUTTON, Footer, SkipLink } from "../parts";

/**
 * 4 · Blueprint. For the people who want to know how it works: a spec sheet,
 * the architecture, the permission layers and the machine config, set on a
 * drafting grid. Monospace labels, sans headings, the console's hairlines.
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

function Label(props: { children: JSX.Element }) {
	return <span class="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">{props.children}</span>;
}

function SectionHead(props: { index: string; title: string; children?: JSX.Element }) {
	return (
		<div class="grid gap-4 border-b border-line pb-6 md:grid-cols-[12rem_1fr]">
			<Label>§{props.index}</Label>
			<div>
				<h2 class="text-[clamp(1.5rem,3vw,2.25rem)] font-semibold leading-[1.1] tracking-[-0.035em]">{props.title}</h2>
				{props.children ? <p class="mt-3 max-w-[62ch] text-[14px] leading-[1.65] text-muted">{props.children}</p> : null}
			</div>
		</div>
	);
}

function Code(props: { title: string; children: string }) {
	return (
		<figure class="overflow-hidden rounded-[10px] border border-line bg-canvas">
			<figcaption class="flex h-9 items-center justify-between border-b border-line px-3.5">
				<Label>{props.title}</Label>
				<span class="flex gap-1">
					<span class="size-1.5 rounded-full bg-line-strong" />
					<span class="size-1.5 rounded-full bg-line-strong" />
				</span>
			</figcaption>
			<pre class="overflow-x-auto p-4 font-mono text-[12px] leading-[1.7] text-muted">{props.children}</pre>
		</figure>
	);
}

export function BlueprintVariant() {
	return (
		<div class="min-h-screen bg-[#0e0e0d] text-ink">
			<SkipLink target="main-4" />
			<header class="sticky top-0 z-40 border-b border-line bg-[#0e0e0d]/90 backdrop-blur-md">
				<div class="mx-auto flex h-12 w-full max-w-[1280px] items-center gap-6 px-5 font-mono text-[12px] sm:px-8">
					<a class="flex items-center gap-2 text-ink" href="/">
						<span class="grid size-5 place-items-center border border-line-strong text-[10px]">E</span>
						eryn
					</a>
					<nav aria-label="Primary" class="hidden items-center gap-5 text-faint md:flex">
						<a class="transition-colors hover:text-ink" href="#v4-spec">
							/spec
						</a>
						<a class="transition-colors hover:text-ink" href="#v4-capabilities">
							/capabilities
						</a>
						<a class="transition-colors hover:text-ink" href="#v4-access">
							/access
						</a>
						<a class="transition-colors hover:text-ink" href="#v4-setup">
							/setup
						</a>
					</nav>
					<div class="ml-auto flex items-center gap-4">
						<a class="hidden text-faint transition-colors hover:text-ink sm:inline" href={REPOSITORY} rel="noreferrer">
							github ↗
						</a>
						<Action
							analytics="app_clicked"
							class="inline-flex h-8 items-center border border-ink bg-ink px-3 text-[#0e0e0d] transition-colors hover:bg-transparent hover:text-ink"
							href={CONSOLE}
							location="v4-nav"
						>
							$ open console
						</Action>
					</div>
				</div>
			</header>

			<main id="main-4">
				<section class="relative isolate border-b border-line" id="v4-spec">
					<div aria-hidden="true" class="bp-grid bp-fade absolute inset-0 -z-10" />
					<div class="mx-auto grid w-full max-w-[1280px] gap-14 px-5 pt-20 pb-20 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:pt-28">
						<div>
							<Label>Eryn · personal agent · rev. 2026.12</Label>
							<h1 class="mt-6 text-[clamp(2.5rem,5.5vw,4.5rem)] font-semibold leading-[1] tracking-[-0.05em] text-balance">
								A hosted OpenCode agent, wired to your messages.
							</h1>
							<p class="mt-6 max-w-[54ch] text-[15px] leading-[1.7] text-muted">
								Discord and iMessage in. Your inference, your MCP servers, and your own machines out.
								Five Durable Objects in between, each with one job.
							</p>
							<div class="mt-9 flex flex-wrap gap-2">
								<Action analytics="app_clicked" class={`${BUTTON.primary} ${BUTTON.md}`} href={CONSOLE} location="v4-hero">
									Use the hosted console
								</Action>
								<Action analytics="deploy_clicked" class={`${BUTTON.outline} ${BUTTON.md}`} href={DEPLOY} location="v4-hero">
									Deploy to Cloudflare <Icon name="external" />
								</Action>
							</div>
						</div>

						<dl class="self-end border border-line bg-[#0e0e0d]/80 font-mono text-[12px]">
							{SPEC.map(([key, value]) => (
								<div class="grid grid-cols-[8.5rem_1fr] border-b border-line last:border-b-0">
									<dt class="border-r border-line px-4 py-3 uppercase tracking-[0.1em] text-faint">{key}</dt>
									<dd class="px-4 py-3 text-ink">{value}</dd>
								</div>
							))}
						</dl>
					</div>

					<div class="mx-auto w-full max-w-[1280px] px-5 pb-20 sm:px-8">
						<figure class="border border-line bg-[#0e0e0d]/80">
							<figcaption class="flex items-center justify-between border-b border-line px-4 py-2.5">
								<Label>Fig. 1 — Message path</Label>
								<Label>one worker · five objects</Label>
							</figcaption>
							<pre aria-label="Discord reaches the Gateway and iMessage reaches a webhook; both feed the Server, which uses the Hub for policy and events and Machines for your computers." class="overflow-x-auto p-6 font-mono text-[12.5px] leading-[1.75] text-[#cfcfc8] sm:p-8" role="img">
								{DIAGRAM}
							</pre>
						</figure>
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="v4-capabilities">
					<SectionHead index="01" title="Capabilities">
						Everything below is configured in the console and stored per server.
					</SectionHead>
					<div class="divide-y divide-line border-b border-line">
						{FEATURES.map((feature, index) => (
							<div class="grid gap-x-6 gap-y-2 py-6 md:grid-cols-[12rem_minmax(0,1fr)_minmax(0,1.3fr)_7rem] md:items-baseline">
								<span class="font-mono text-[12px] text-faint">{`1.${index + 1}`}</span>
								<h3 class="text-[16px] font-semibold tracking-[-0.015em]">{feature.title}</h3>
								<p class="text-[13.5px] leading-[1.6] text-muted">{feature.body}</p>
								<span class="font-mono text-[11px] uppercase tracking-[0.12em] text-faint md:text-right">
									{feature.area}
								</span>
							</div>
						))}
					</div>
				</section>

				<section class="border-y border-line bg-[#111110]" id="v4-access">
					<div class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8">
						<SectionHead index="02" title="Access and machines">
							Roles are OpenCode permission rules, evaluated by OpenCode itself. A machine is any
							computer running OpenCode with Eryn's plugin; it only takes work from servers you allow.
						</SectionHead>
						<div class="mt-10 grid gap-4 lg:grid-cols-2">
							<Code title="permission layers">{LAYERS}</Code>
							<Code title="~/.config/opencode/opencode.jsonc">{MACHINE}</Code>
						</div>
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1280px] px-5 py-24 sm:px-8" id="v4-setup">
					<SectionHead index="03" title="Setup" />
					<ol class="grid border-b border-line md:grid-cols-4">
						{STEPS.map((step, index) => (
							<li class="border-line py-7 md:border-l md:px-6 md:first:border-l-0 md:first:pl-0">
								<span class="font-mono text-[12px] text-faint">{`step_${index + 1}`}</span>
								<h3 class="mt-3 text-[15px] font-semibold">{step.title}</h3>
								<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">{step.body}</p>
							</li>
						))}
					</ol>

					<div class="mt-16 grid gap-4 md:grid-cols-2">
						<a
							class="group flex flex-col border border-line p-7 transition-colors hover:border-line-strong hover:bg-panel"
							data-analytics="app_clicked"
							data-location="v4-cta"
							href={CONSOLE}
						>
							<Label>Hosted</Label>
							<span class="mt-4 text-[22px] font-semibold tracking-[-0.03em]">Use eryn.otbeaumont.me</span>
							<span class="mt-2 text-[13.5px] text-muted">Sign in with an email code. Bring an inference key.</span>
							<span class="mt-6 font-mono text-[12px] text-ink">
								open console <span class="inline-block transition-transform group-hover:translate-x-1">→</span>
							</span>
						</a>
						<a
							class="group flex flex-col border border-line p-7 transition-colors hover:border-line-strong hover:bg-panel"
							data-analytics="deploy_clicked"
							data-location="v4-cta"
							href={DEPLOY}
							rel="noreferrer"
						>
							<Label>Self-hosted</Label>
							<span class="mt-4 text-[22px] font-semibold tracking-[-0.03em]">Run it on your account</span>
							<span class="mt-2 text-[13.5px] text-muted">One Worker, five Durable Objects, one R2 bucket.</span>
							<span class="mt-6 font-mono text-[12px] text-ink">
								deploy to cloudflare <span class="inline-block transition-transform group-hover:translate-x-1">↗</span>
							</span>
						</a>
					</div>
				</section>
			</main>

			<Footer class="border-t border-line font-mono text-faint" link="text-muted transition-colors hover:text-ink" width="max-w-[1280px]" />
		</div>
	);
}