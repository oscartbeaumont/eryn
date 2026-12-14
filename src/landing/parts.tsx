import type { JSX } from "@solidjs/web";

import type { AnalyticsEvent } from "../analytics/events.ts";
import { BRAND } from "../public";
import { FOOTER_LINKS } from "./content";

/** The console's button shapes, shared so the landing page matches `.btn`. */
const BTN =
	"inline-flex items-center justify-center gap-1.5 whitespace-nowrap border font-medium tracking-[-0.006em] transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.985] [&_svg]:size-3.5";

export const BUTTON = {
	primary: `${BTN} rounded-md border-transparent bg-accent text-accent-ink shadow-[0_1px_2px_rgba(0,0,0,0.4)] hover:bg-[#e3e3dd]`,
	outline: `${BTN} rounded-md border-line bg-panel text-ink shadow-[0_1px_2px_rgba(0,0,0,0.4)] hover:border-line-strong hover:bg-raised`,
	ghost: `${BTN} rounded-md border-transparent bg-transparent text-muted hover:bg-raised hover:text-ink`,
	sm: "h-8 px-3 text-[12px]",
	md: "h-10 px-4 text-[13.5px]",
	lg: "h-11 px-5 text-[14px]",
} as const;

function external(href: string): string | undefined {
	return href.startsWith("http") ? "noreferrer" : undefined;
}

/** A link that records an analytics event when clicked. */
export function Action(props: {
	href: string;
	class: string;
	/** The analytics event this link records. */
	analytics?: Extract<AnalyticsEvent, `landing_${string}`>;
	/** Where the link sits, e.g. `v1-hero`, so two identical buttons differ. */
	location?: string;
	children: JSX.Element;
}) {
	return (
		<a
			class={props.class}
			data-analytics={props.analytics}
			data-location={props.location}
			href={props.href}
			rel={external(props.href)}
		>
			{props.children}
		</a>
	);
}

/** The console's brand lockup: the mark tile and the wordmark. */
export function Brand(props: { class?: string }) {
	return (
		<a aria-label="Eryn home" class={`flex items-center gap-[9px] ${props.class ?? ""}`} href="/">
			<img
				alt=""
				class="size-7 rounded-lg object-cover shadow-[0_0_0_1px_rgba(255,255,255,0.08)]"
				height="28"
				src={BRAND.icon}
				width="28"
			/>
			<span class="text-[15px] leading-[1.5] font-semibold tracking-[-0.035em]">Eryn</span>
		</a>
	);
}

/** The first focusable element, so keyboard users can jump past the header. */
export function SkipLink(props: { target: string }) {
	return (
		<a
			class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[110] focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-accent-ink"
			href={`#${props.target}`}
		>
			Skip to content
		</a>
	);
}

export function Footer(props: { class?: string; link?: string; width?: string }) {
	const link = props.link ?? "transition-colors hover:text-ink";

	return (
		<footer class={props.class}>
			<div
				class={`mx-auto flex w-full flex-col-reverse items-center gap-5 px-6 pt-10 pb-10 text-[12.5px] sm:flex-row sm:justify-between sm:px-8 sm:pt-7 ${props.width ?? "max-w-[1200px]"}`}
			>
				<p>
					Created by{" "}
					<a class={link} href="https://otbeaumont.me" rel="noreferrer">
						Oscar Beaumont
					</a>
				</p>
				<nav aria-label="Footer" class="flex flex-wrap justify-center gap-x-6 gap-y-3">
					{FOOTER_LINKS.map((entry) => (
						<a class={link} href={entry.href} rel={external(entry.href)}>
							{entry.label}
						</a>
					))}
				</nav>
			</div>
		</footer>
	);
}