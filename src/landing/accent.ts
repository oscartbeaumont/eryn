/**
 * A temporary preview of the brand accent: `?accent=blue` sets the brand and
 * focus tokens before first paint. Without a known value the stylesheet's
 * violet is used.
 */
const ACCENTS = {
	violet: ["#b3a4f5", "#9c8ee8"],
	blue: ["#8fb4ff", "#7aa2f7"],
	teal: ["#6fd3b8", "#4fbfa0"],
	amber: ["#e8b96a", "#e0a04a"],
	coral: ["#f0a19a", "#e88b83"],
} as const;

export function accentBootScript(): string {
	return `(function(){var a;try{a=new URLSearchParams(location.search).get("accent")}catch(e){}var p=${JSON.stringify(ACCENTS)}[a];if(!p)return;var d=document.documentElement;d.style.setProperty("--color-brand",p[0]);d.style.setProperty("--color-ring",p[1])})();`;
}
