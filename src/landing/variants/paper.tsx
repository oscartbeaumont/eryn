import type { JSX } from "@solidjs/web";

import { BRAND } from "../../public";
import { CONSOLE, FEATURES, REPOSITORY, STEPS, SUMMARY, TAGLINE } from "../content";
import { BrandIcon, Icon } from "../icons";
import { Action, Footer, SkipLink } from "../parts";

/**
 * 5 · Paper. A light, editorial take: warm paper, serif display type and the
 * dark brand mark as a printed object. Choosing it would mean giving the
 * console a matching light theme.
 */

const DARK = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-paper-ink px-5 text-[14px] font-medium text-paper transition-[background-color,transform] duration-150 hover:bg-black active:scale-[0.985] [&_svg]:size-4";
const LIGHT = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border border-paper-line bg-paper-panel px-5 text-[14px] font-medium text-paper-ink transition-colors hover:border-paper-faint [&_svg]:size-4";

function Eyebrow(props: { children: JSX.Element }) {
	return <p class="text-[11px] font-semibold uppercase tracking-[0.14em] text-paper-faint">{props.children}</p>;
}

export function PaperVariant() {
	return (
		<div class="min-h-screen bg-paper text-paper-ink [&_::selection]:bg-paper-ink/15">
			<SkipLink target="main-5" />
			<header class="border-b border-paper-line">
				<div class="mx-auto flex h-16 w-full max-w-[1200px] items-center gap-8 px-6 sm:px-8">
					<a class="flex items-center gap-2.5" href="/">
						<img alt="" class="size-7 rounded-lg" height="28" src={BRAND.icon} width="28" />
						<span class="font-serif text-[21px] tracking-[-0.02em]">eryn</span>
					</a>
					<nav aria-label="Primary" class="ml-auto hidden items-center gap-7 text-[13.5px] text-paper-muted md:flex">
						<a class="transition-colors hover:text-paper-ink" href="#v5-features">
							Features
						</a>
						<a class="transition-colors hover:text-paper-ink" href="#v5-setup">
							Setup
						</a>
						<a class="transition-colors hover:text-paper-ink" href={REPOSITORY} rel="noreferrer">
							GitHub
						</a>
					</nav>
					<Action analytics="app_clicked" class={`${DARK} ml-auto h-9 px-4 text-[13px] md:ml-0`} href={CONSOLE} location="v5-nav">
						Open console
					</Action>
				</div>
			</header>

			<main id="main-5">
				<section class="mx-auto w-full max-w-[1200px] px-6 pt-20 pb-16 sm:px-8 lg:pt-28">
					<Eyebrow>{TAGLINE}</Eyebrow>
					<h1 class="mt-6 max-w-[15ch] font-serif text-[clamp(3rem,8vw,6.5rem)] leading-[0.98] tracking-[-0.035em] text-balance">
						A personal agent that lives in <em class="text-paper-brand">your</em> messages.
					</h1>
					<div class="mt-12 grid gap-10 border-t border-paper-line pt-8 md:grid-cols-[1fr_1fr]">
						<p class="max-w-[50ch] text-[17px] leading-[1.65] text-paper-muted">{SUMMARY}</p>
						<div class="flex flex-wrap items-start gap-3 md:justify-end">
							<Action analytics="app_clicked" class={`${DARK} h-12`} href={CONSOLE} location="v5-hero">
								Open the console <Icon name="arrow-right" />
							</Action>
							<Action analytics="repository_clicked" class={`${LIGHT} h-12`} href={REPOSITORY} location="v5-hero">
								<Icon name="github" /> GitHub
							</Action>
						</div>
					</div>
				</section>

				<section class="mx-auto w-full max-w-[1200px] px-6 sm:px-8">
					<figure class="relative overflow-hidden rounded-[22px] bg-[#0b0b0a] shadow-[0_30px_80px_-30px_rgba(27,27,25,0.55)]">
						<img alt="The Eryn mark, a brushed silver ring around a stylised E" class="aspect-[1600/564] w-full object-cover" height="564" src={BRAND.banner} width="1600" />
						<figcaption class="absolute bottom-4 left-5 flex items-center gap-3 text-[12px] text-[#cfcfc8]">
							<span class="flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 backdrop-blur">
								<BrandIcon class="size-3.5" name="discord" /> Discord
							</span>
							<span class="flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 backdrop-blur">
								<BrandIcon class="size-3.5" name="imessage" /> iMessage
							</span>
						</figcaption>
					</figure>
				</section>

				<section class="mx-auto w-full max-w-[1200px] px-6 py-28 sm:px-8" id="v5-features">
					<div class="grid gap-6 md:grid-cols-[1fr_2fr]">
						<Eyebrow>What it does</Eyebrow>
						<h2 class="max-w-[20ch] font-serif text-[clamp(2rem,4.5vw,3.5rem)] leading-[1.05] tracking-[-0.025em]">
							Quietly capable, wherever the conversation is.
						</h2>
					</div>
					<div class="mt-16 grid border-t border-paper-line sm:grid-cols-2 lg:grid-cols-3">
						{FEATURES.map((feature, index) => (
							<article class="border-b border-paper-line py-8 sm:px-6 sm:odd:pl-0 lg:border-l lg:px-8 lg:odd:pl-8 lg:[&:nth-child(3n+1)]:border-l-0 lg:[&:nth-child(3n+1)]:pl-0">
								<div class="flex items-baseline justify-between">
									<span class="font-serif text-[15px] italic text-paper-faint">
										{["i", "ii", "iii", "iv", "v", "vi"][index]}.
									</span>
									<Icon class="size-4 text-paper-brand" name={feature.icon} />
								</div>
								<h3 class="mt-6 font-serif text-[24px] leading-[1.15] tracking-[-0.015em]">{feature.title}</h3>
								<p class="mt-3 text-[14.5px] leading-[1.65] text-paper-muted">{feature.body}</p>
							</article>
						))}
					</div>
				</section>

				<section class="border-y border-paper-line bg-paper-panel" id="v5-setup">
					<div class="mx-auto grid w-full max-w-[1200px] gap-12 px-6 py-28 sm:px-8 md:grid-cols-[1fr_2fr]">
						<div>
							<Eyebrow>Setup</Eyebrow>
							<h2 class="mt-5 font-serif text-[clamp(2rem,4vw,3rem)] leading-[1.05] tracking-[-0.025em]">
								Four steps, one afternoon.
							</h2>
						</div>
						<ol>
							{STEPS.map((step, index) => (
								<li class="grid grid-cols-[4rem_1fr] gap-4 border-b border-paper-line py-7 first:pt-0 last:border-b-0">
									<span class="font-serif text-[44px] leading-none text-paper-brand">{index + 1}</span>
									<div>
										<h3 class="text-[17px] font-semibold tracking-[-0.015em]">{step.title}</h3>
										<p class="mt-1.5 text-[14.5px] leading-[1.6] text-paper-muted">{step.body}</p>
									</div>
								</li>
							))}
						</ol>
					</div>
				</section>

				<section class="bg-paper-ink text-paper">
					<div class="mx-auto flex w-full max-w-[1200px] flex-col items-start justify-between gap-8 px-6 py-24 sm:px-8 md:flex-row md:items-end">
						<h2 class="max-w-[16ch] font-serif text-[clamp(2.25rem,5vw,4rem)] leading-[1.02] tracking-[-0.03em]">
							Bring your own <em>agent</em>.
						</h2>
						<Action
							analytics="app_clicked"
							class="inline-flex h-12 items-center gap-2 rounded-full bg-paper px-6 text-[14px] font-medium text-paper-ink transition-colors hover:bg-white [&_svg]:size-4"
							href={CONSOLE}
							location="v5-cta"
						>
							Open the console <Icon name="arrow-right" />
						</Action>
					</div>
				</section>
			</main>

			<Footer class="text-paper-faint" link="text-paper-muted transition-colors hover:text-paper-ink" />
		</div>
	);
}