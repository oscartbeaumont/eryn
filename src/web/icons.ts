/** Inline icon set for the console. One 24-unit grid, stroke only. */

import { raw } from "./markup.ts";
import type { Markup } from "./markup.ts";

const PATHS = {
	servers:
		'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
	message:
		'<path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5 9.6 9.6 0 0 1-3.7-.7L3 21l1.7-5.1A8.4 8.4 0 0 1 12.5 3 8.4 8.4 0 0 1 21 11.5Z"/>',
	shield:
		'<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.1 7.5 9.5 4.3-1.4 7.5-4.9 7.5-9.5V6L12 3Z"/><path d="m9 12 2 2 4-4"/>',
	clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
	bolt: '<path d="M13 2 4.5 13.5H11l-1 8.5 8.5-11.5H12l1-8.5Z"/>',
	sparkles:
		'<path d="M12 3v3M12 18v3M4.2 7.2l2.1 2.1M17.7 14.7l2.1 2.1M3 12h3M18 12h3M4.2 16.8l2.1-2.1M17.7 9.3l2.1-2.1"/><circle cx="12" cy="12" r="3"/>',
	plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-6 6 6 6 0 0 1-6-6V8ZM12 17v4"/>',
	puzzle:
		'<path d="M10 3a2 2 0 0 1 4 0v1h3a2 2 0 0 1 2 2v3h1a2 2 0 0 1 0 4h-1v3a2 2 0 0 1-2 2h-3v1a2 2 0 0 1-4 0v-1H7a2 2 0 0 1-2-2v-3H4a2 2 0 0 1 0-4h1V6a2 2 0 0 1 2-2h3V3Z"/>',
	settings:
		'<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
	plus: '<path d="M12 5v14M5 12h14"/>',
	"arrow-right": '<path d="M5 12h14M13 6l6 6-6 6"/>',
	"chevron-right": '<path d="m9 6 6 6-6 6"/>',
	"chevron-down": '<path d="m6 9 6 6 6-6"/>',
	external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"/>',
	check: '<path d="m5 12 4.5 4.5L19 7"/>',
	alert:
		'<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17.2v.1"/>',
	info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8v.1"/>',
	x: '<path d="M6 6l12 12M18 6 6 18"/>',
	"log-out": '<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M15 8l4 4-4 4M19 12H9"/>',
	globe:
		'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9S9.6 5.5 12 3Z"/>',
	github:
		'<path d="M9 19c-4.3 1.3-4.3-2.2-6-2.7M15 21v-3.4c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.7 4.7 0 0 0-1.3-3.2 4.3 4.3 0 0 0-.1-3.2s-1-.3-3.3 1.3a11.3 11.3 0 0 0-6 0C7 2.9 6 3.2 6 3.2a4.3 4.3 0 0 0-.1 3.2A4.7 4.7 0 0 0 4.5 9.6c0 4.6 2.7 5.7 5.5 6-.4.4-.6.9-.6 1.4V21"/>',
	key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 4l3 3M14 6l3 3"/>',
	link: '<path d="M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1 0l-2 2a5 5 0 0 0 7.1 7.1l1.1-1.1"/>',
	users:
		'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M17.5 14.1A6.5 6.5 0 0 1 21.5 20"/>',
	file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z"/><path d="M14 3v6h6"/>',
	play: '<path d="m8 5 11 7-11 7V5Z"/>',
	pause: '<path d="M8 5v14M16 5v14"/>',
	trash: '<path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
	refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.7"/><path d="M20 4v7h-7"/>',
	mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
	code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 4l-4 16"/>',
	terminal: '<path d="m5 7 5 5-5 5M12 17h7"/>',
	discord:
		'<path d="M8.5 7.5A14 14 0 0 1 12 7a14 14 0 0 1 3.5.5M6.5 17.5 5 19a17 17 0 0 1-2-9c1-2 3-3 5-3.5l1 1.5M17.5 17.5 19 19a17 17 0 0 0 2-9c-1-2-3-3-5-3.5l-1 1.5"/><circle cx="9.5" cy="12.5" r="1"/><circle cx="14.5" cy="12.5" r="1"/>',
	imessage:
		'<path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5 9.6 9.6 0 0 1-3.7-.7L3 21l1.7-5.1A8.4 8.4 0 0 1 12.5 3 8.4 8.4 0 0 1 21 11.5Z"/>',
} as const;

export type IconName = keyof typeof PATHS;

/** One inline SVG. Size and colour come from the surrounding class. */
export function icon(name: IconName, className = ""): Markup {
	const cls = className ? ' class="' + className + '"' : "";

	return raw(
		'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"' +
			cls +
			">" +
			PATHS[name] +
			"</svg>",
	);
}
