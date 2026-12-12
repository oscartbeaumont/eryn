import { BRAND } from "../../public";
import { CONSOLE, FEATURES, REPOSITORY, STEPS, SUMMARY, TAGLINE } from "../content";
import { Icon } from "../icons";
import { Action, Footer, SkipLink } from "../parts";

/**
 * 2 · Silver. The brand's brushed-silver mark leads: a cinematic full-bleed
 * hero, an oversized wordmark, and editorial numbered rows. The console's
 * neutrals carry through; silver replaces violet as the accent.
 */

const PILL = "inline-flex h-11 items-center justify-center gap-2 rounded-full px-6 text-[14px] font-medium transition-[transform,background-color,border-color] duration-150 active:scale-[0.985] [&_svg]:size-4";

export function SilverVariant() {
	return (
		<div class="min-h-screen bg-[#0b0b0a] text-ink">
			<SkipLink target="main-2" />
			<header class="relative isolate flex h-[100svh] max-h-[1000px] min-h-[680px] flex-col overflow-hidden">
				<img
					alt=""
					class="absolute inset-0 -z-20 h-full w-full object-cover object-center lg:object-[22%_center]"
					height="564"
					src={BRAND.banner}
					width="1600"
				/>
				<div
					aria-hidden="true"
					class="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(11,11,10,0.7)_0%,rgba(11,11,10,0)_22%,rgba(11,11,10,0)_48%,rgba(11,11,10,0.85)_78%,#0b0b0a_100%)]"
				/>

				<div class="mx-auto flex h-20 w-full max-w-[1440px] items-center gap-8 px-6 sm:px-10">
					<a class="text-[17px] font-semibold tracking-[-0.04em]" href="/">
						eryn
					</a>
					<nav aria-label="Primary" class="ml-auto hidden items-center gap-7 text-[13px] text-muted md:flex">
						<a class="transition-colors hover:text-ink" href="#v2-features">
							Features
						</a>
						<a class="transition-colors hover:text-ink" href="#v2-setup">
							Setup
						</a>
						<a class="transition-colors hover:text-ink" href={REPOSITORY} rel="noreferrer">
							GitHub
						</a>
					</nav>
					<Action
						analytics="app_clicked"
						class={`${PILL} ml-auto h-9 border border-white/15 bg-white/5 px-4 text-[13px] backdrop-blur hover:border-white/30 hover:bg-white/10 md:ml-0`}
						href={CONSOLE}
						location="v2-nav"
					>
						Open console
					</Action>
				</div>

				<div class="flex-1" />

				<div class="mx-auto w-full max-w-[1440px] px-6 pb-14 sm:px-10 lg:pb-20">
					<p class="font-mono text-[11px] uppercase tracking-[0.2em] text-faint">{TAGLINE}</p>
					<h1 class="silver-text -ml-[0.04em] mt-3 text-[clamp(6rem,24vw,22rem)] font-semibold leading-[0.78] tracking-[-0.065em]">
						eryn
					</h1>
					<div class="silver-rule mt-10" />
					<div class="mt-8 grid items-end gap-8 lg:grid-cols-[1fr_auto]">
						<p class="max-w-[58ch] text-[17px] leading-[1.6] text-[#cfcfc8] sm:text-[18px]">{SUMMARY}</p>
						<div class="flex flex-wrap gap-3">
							<Action
								analytics="app_clicked"
								class={`${PILL} silver-button text-[#111110] hover:brightness-105`}
								href={CONSOLE}
								location="v2-hero"
							>
								Open the console <Icon name="arrow-right" />
							</Action>
							<Action
								analytics="repository_clicked"
								class={`${PILL} border border-white/15 text-ink hover:border-white/35`}
								href={REPOSITORY}
								location="v2-hero"
							>
								<Icon name="github" /> GitHub
							</Action>
						</div>
					</div>
				</div>
			</header>

			<main id="main-2">
				<section class="mx-auto w-full max-w-[1440px] px-6 py-28 sm:px-10" id="v2-features">
					<p class="font-mono text-[11px] uppercase tracking-[0.2em] text-faint">What it does</p>
					<h2 class="mt-5 max-w-[20ch] text-[clamp(2.25rem,5vw,4.5rem)] font-semibold leading-[1] tracking-[-0.05em]">
						One agent. <span class="silver-text">Every place you talk.</span>
					</h2>

					<ol class="mt-20 border-t border-white/10">
						{FEATURES.map((feature, index) => (
							<li class="group grid gap-x-10 gap-y-3 border-b border-white/10 py-9 md:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1.1fr)] md:items-baseline">
								<span class="font-mono text-[12px] tracking-[0.12em] text-faint">
									{String(index + 1).padStart(2, "0")} — {feature.area}
								</span>
								<h3 class="text-[clamp(1.5rem,2.6vw,2.25rem)] font-semibold leading-[1.1] tracking-[-0.035em] transition-colors group-hover:text-white">
									{feature.title}
								</h3>
								<p class="max-w-[52ch] text-[15px] leading-[1.7] text-muted">{feature.body}</p>
							</li>
						))}
					</ol>
				</section>

				<section class="relative isolate overflow-hidden border-y border-white/10 py-32">
					<img
						alt=""
						aria-hidden="true"
						class="absolute top-1/2 left-1/2 -z-10 w-[min(560px,90vw)] -translate-x-1/2 -translate-y-1/2 opacity-30 mix-blend-screen"
						height="512"
						src={BRAND.mark}
						width="512"
					/>
					<p class="mx-auto max-w-[22ch] px-6 text-center text-[clamp(2rem,5vw,4rem)] font-semibold leading-[1.05] tracking-[-0.05em] text-balance">
						It keeps working <span class="silver-text">between conversations.</span>
					</p>
				</section>

				<section class="mx-auto w-full max-w-[1440px] px-6 py-28 sm:px-10" id="v2-setup">
					<p class="font-mono text-[11px] uppercase tracking-[0.2em] text-faint">Setup</p>
					<h2 class="mt-5 text-[clamp(2rem,4vw,3.5rem)] font-semibold leading-[1.05] tracking-[-0.05em]">
						Ready in four steps.
					</h2>
					<div class="mt-16 grid gap-px overflow-hidden rounded-[14px] border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
						{STEPS.map((step, index) => (
							<div class="bg-[#0f0f0e] p-7">
								<div class="silver-text text-[64px] font-semibold leading-none tracking-[-0.06em]">{index + 1}</div>
								<h3 class="mt-8 text-[17px] font-semibold tracking-[-0.02em]">{step.title}</h3>
								<p class="mt-2 text-[14px] leading-[1.6] text-muted">{step.body}</p>
							</div>
						))}
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1440px] px-6 pb-28 sm:px-10">
					<div class="relative isolate flex flex-col items-center overflow-hidden rounded-[22px] border border-white/10 bg-[radial-gradient(60%_80%_at_50%_0%,rgba(255,255,255,0.08),transparent_70%),#0f0f0e] px-6 py-20 text-center">
						<img alt="" class="size-20 rounded-[20px] shadow-[0_0_0_1px_rgba(255,255,255,0.1),0_20px_60px_-10px_rgba(255,255,255,0.15)]" height="80" src={BRAND.mark} width="80" />
						<h2 class="mt-8 text-[clamp(2rem,4vw,3rem)] font-semibold tracking-[-0.045em]">Bring your own agent.</h2>
						<p class="mt-4 max-w-[52ch] text-[15px] leading-[1.65] text-muted">
							Create a server, connect Discord or iMessage, and point it at your inference.
						</p>
						<Action
							analytics="app_clicked"
							class={`${PILL} silver-button mt-9 text-[#111110] hover:brightness-105`}
							href={CONSOLE}
							location="v2-cta"
						>
							Open the console <Icon name="arrow-right" />
						</Action>
					</div>
				</section>
			</main>

			<Footer
				class="border-t border-white/10 text-faint"
				link="text-muted transition-colors hover:text-ink"
				width="max-w-[1440px] sm:px-10"
			/>
		</div>
	);
}