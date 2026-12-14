/**
 * A temporary switcher between the landing page's design variants.
 *
 * All eight variants are server-rendered and CSS shows one, so switching needs
 * no hydration. The choice comes from `?v=`, then localStorage, and is applied
 * in <head> so the page never flashes the wrong variant. Keys 1–5 switch too.
 */

import { VARIANTS } from "./content";

const KEY = "eryn-landing-variant";

/** Runs in <head>: pick the variant before first paint. */
export function variantBootScript(): string {
	return `(function(){var v;try{v=new URLSearchParams(location.search).get("v")||localStorage.getItem("${KEY}")}catch(e){}if(!/^[1-8]$/.test(v||""))v="1";document.documentElement.dataset.v=v})();`;
}

/** Runs at the end of <body>: wire the buttons and the number keys. */
export function variantSwitchScript(): string {
	return `(function(){function set(v){var d=document.documentElement;if(d.dataset.v===v)return;d.dataset.v=v;try{localStorage.setItem("${KEY}",v)}catch(e){}var u=new URL(location.href);u.searchParams.set("v",v);u.hash="";history.replaceState(null,"",u);window.scrollTo(0,0)}
document.addEventListener("click",function(e){var b=e.target&&e.target.closest?e.target.closest("[data-set-v]"):null;if(b)set(b.getAttribute("data-set-v"))});
document.addEventListener("keydown",function(e){if(e.metaKey||e.ctrlKey||e.altKey)return;var t=e.target;if(t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))return;if(/^[1-8]$/.test(e.key))set(e.key)})})();`;
}

export function Switcher() {
	return (
		<nav
			aria-label="Landing page style"
			class="fixed bottom-4 left-1/2 z-[100] flex max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-[12px] border border-line-strong bg-shell/90 p-1 font-sans text-ink shadow-[0_16px_40px_-16px_rgba(0,0,0,0.6),0_2px_8px_-2px_rgba(0,0,0,0.4)] backdrop-blur-md"
		>
			<span class="hidden flex-none px-2 text-[10px] font-semibold uppercase tracking-[0.09em] text-faint lg:inline">
				Style
			</span>
			{VARIANTS.map((variant) => (
				<button
					class="flex h-8 flex-none items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium text-muted transition-colors hover:text-ink"
					data-set-v={variant.id}
					title={`Show the ${variant.name} style (press ${variant.id})`}
					type="button"
				>
					<span class="font-mono text-[10.5px] opacity-60">{variant.id}</span>
					<span class="hidden lg:inline">{variant.name}</span>
				</button>
			))}
		</nav>
	);
}