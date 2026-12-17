/**
 * Console design tokens and component styles.
 *
 * The component language follows the Vercel UI SDK surface Mattrax uses: warm
 * neutrals, hairline borders, near-white primary actions, compact controls and
 * colour only where it carries meaning (status, focus, brand marks). The
 * server-rendered equivalents live in `components.ts`; this stylesheet is
 * inlined into every page by `page()`, so the console stays a single Worker
 * response with no client bundle.
 */
export const CONSOLE_CSS = `
:root {
	color-scheme: dark;
	--canvas: #10100f;
	--shell: #151514;
	--page: #131312;
	--panel: #171716;
	--panel-raised: #242421;
	--line: #2a2a27;
	--line-strong: #3a3a36;
	--control-line: #66665f;
	--control-line-strong: #7c7c74;
	--header-height: calc(56px + env(safe-area-inset-top));
	--tabs-height: 38px;
	--anchor-offset: calc(var(--header-height) + 8px);
	--ink: #ecece6;
	--muted: #b4b4ac;
	--faint: #95958d;
	--accent: #eeeee8;
	--accent-ink: #151514;
	--ring: #e88b83;
	--success: #4fbf8f;
	--success-bg: rgba(79, 191, 143, 0.1);
	--warning: #e0a04a;
	--warning-bg: rgba(224, 160, 74, 0.1);
	--danger: #e5645a;
	--danger-bg: rgba(229, 100, 90, 0.1);
	--info: var(--brand);
	--info-bg: rgba(240, 161, 154, 0.1);
	--brand: #f0a19a;
	--brand-bg: #2e1f1d;
	--brand-line: rgba(240, 161, 154, 0.2);
	--discord: #93a6ff;
	--discord-bg: rgba(147, 166, 255, 0.1);
	--ring-soft: rgba(232, 139, 131, 0.2);
	--radius: 6px;
	--radius-lg: 10px;
	--shadow: 0 1px 2px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255, 255, 255, 0.02);
	--shadow-popover: 0 16px 40px -16px rgba(0, 0, 0, 0.6), 0 2px 8px -2px rgba(0, 0, 0, 0.4);
	--font-sans: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
	--font-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace;
}

* { box-sizing: border-box; }
html {
	-webkit-font-smoothing: antialiased;
	-moz-osx-font-smoothing: grayscale;
	text-rendering: optimizeLegibility;
	scrollbar-gutter: stable;
	scroll-padding-top: var(--anchor-offset);
}
/* Server pages add a tab row below the header; anchors need to clear both. */
html:has(.site-head.has-tabs) { --anchor-offset: calc(var(--header-height) + var(--tabs-height) + 8px); }
body {
	margin: 0;
	background: var(--canvas);
	color: var(--ink);
	font: 13px/1.55 var(--font-sans);
	letter-spacing: -0.005em;
	-webkit-text-size-adjust: 100%;
	text-size-adjust: 100%;
	overflow-wrap: break-word;
}
h1, h2, h3, h4, h5, h6 { margin: 0; font-size: inherit; font-weight: inherit; }
a { color: inherit; text-decoration: none; }
:where(a, code) { overflow-wrap: anywhere; }
button, input, select, textarea { font: inherit; color: inherit; }
button { cursor: pointer; }
img { display: block; max-width: 100%; }
::selection { background: rgba(242, 242, 240, 0.2); }
:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
/* Suppress the grey tap flash only where a control draws its own feedback. */
:where(a, button, summary, input, select, textarea, label.check) {
	-webkit-tap-highlight-color: transparent;
	touch-action: manipulation;
}
:where(a, button, summary, label.check):active { opacity: 0.82; }

/* --------------------------------------------------------------------------
 * Utilities
 * ----------------------------------------------------------------------- */

.truncate { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[hidden] { display: none !important; }
.flip { transform: rotate(180deg); }
.muted { color: var(--muted); }
.faint { color: var(--faint); }
.mono { font-family: var(--font-mono); font-size: 11px; }
.nowrap { white-space: nowrap; }
.sr-only {
	position: absolute;
	width: 1px;
	height: 1px;
	padding: 0;
	margin: -1px;
	overflow: hidden;
	clip: rect(0, 0, 0, 0);
	white-space: nowrap;
	border: 0;
}
.skip-link {
	position: fixed;
	left: calc(12px + env(safe-area-inset-left));
	top: calc(12px + env(safe-area-inset-top));
	z-index: 100;
	transform: translateY(-160%);
	border-radius: 6px;
	background: var(--accent);
	color: var(--accent-ink);
	padding: 7px 11px;
	font-size: 12px;
	font-weight: 600;
	transition: transform 140ms ease-out;
}
.skip-link:focus { transform: none; }

.stack { display: flex; flex-direction: column; gap: 16px; }
.stack-sm { display: flex; flex-direction: column; gap: 10px; }
.grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
.grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; align-items: start; }
.split { display: grid; grid-template-columns: minmax(0, 1.75fr) minmax(280px, 1fr); gap: 16px; align-items: start; }

/* --------------------------------------------------------------------------
 * App frame
 * ----------------------------------------------------------------------- */

.app {
	display: flex;
	flex-direction: column;
	min-height: 100vh;
	min-height: 100dvh;
	background: var(--page);
	padding-left: env(safe-area-inset-left);
	padding-right: env(safe-area-inset-right);
}

.brand { display: flex; align-items: center; gap: 9px; }
.brand img {
	width: 28px;
	height: 28px;
	border-radius: 8px;
	object-fit: cover;
	box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08);
}
.brand-word { font-size: 15px; font-weight: 600; line-height: 1.5; letter-spacing: -0.035em; }

/* --------------------------------------------------------------------------
 * Primary navigation
 * ----------------------------------------------------------------------- */

.site-head {
	position: sticky;
	top: 0;
	z-index: 40;
	padding-top: env(safe-area-inset-top);
	border-bottom: 1px solid var(--line);
	background: var(--shell);
}
.site-head-inner {
	display: flex;
	align-items: center;
	gap: 12px;
	width: 100%;
	max-width: 1280px;
	height: 56px;
	margin: 0 auto;
	padding: 0 32px;
}
.site-nav { display: flex; align-items: center; gap: 2px; min-width: 0; }
.site-nav-link {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	height: 30px;
	padding: 0 10px;
	border-radius: 7px;
	color: var(--muted);
	font-size: 12px;
	font-weight: 500;
	white-space: nowrap;
	transition: background-color 140ms ease-out, color 140ms ease-out;
}
.site-nav-link[aria-current="page"] {
	background: #1d1d21;
	color: var(--ink);
	box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.035);
}
.site-head-end { display: flex; align-items: center; gap: 10px; margin-left: auto; min-width: 0; }
.head-links { display: flex; align-items: center; gap: 2px; }
.head-link {
	display: grid;
	place-items: center;
	width: 30px;
	height: 30px;
	border-radius: 7px;
	color: var(--faint);
	transition: background-color 140ms ease-out, color 140ms ease-out;
}
.head-link svg { width: 16px; height: 16px; }
.site-user { display: flex; align-items: center; gap: 8px; min-width: 0; }
.site-email { max-width: 22ch; font-size: 11.5px; color: var(--muted); }
.account-avatar {
	display: grid;
	place-items: center;
	width: 26px;
	height: 26px;
	flex: none;
	border: 1px solid var(--line-strong);
	border-radius: 50%;
	background: var(--panel-raised);
	color: var(--muted);
	font-size: 10px;
	font-weight: 600;
}
.user-menu { position: relative; min-width: 0; }
.user-trigger {
	display: flex;
	align-items: center;
	gap: 8px;
	min-width: 0;
	height: 32px;
	padding: 0 8px 0 4px;
	border-radius: 8px;
	list-style: none;
	cursor: pointer;
	transition: background-color 140ms ease-out;
}
.user-trigger::-webkit-details-marker { display: none; }
.user-menu[open] .user-trigger { background: var(--panel); }
.user-chevron { width: 12px; height: 12px; flex: none; color: var(--faint); transition: transform 160ms ease-out; }
.user-menu[open] .user-chevron { transform: rotate(180deg); }
.user-popover {
	position: absolute;
	right: 0;
	top: calc(100% + 8px);
	z-index: 50;
	min-width: 226px;
	padding: 6px;
	border: 1px solid var(--line);
	border-radius: 10px;
	background: var(--panel);
	box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
}
.user-popover-email {
	padding: 8px 10px;
	margin-bottom: 6px;
	border-bottom: 1px solid var(--line);
	font-size: 11.5px;
	color: var(--muted);
}
.user-menu-item {
	display: flex;
	align-items: center;
	gap: 8px;
	width: 100%;
	height: 32px;
	padding: 0 10px;
	border: 0;
	border-radius: 7px;
	background: transparent;
	color: var(--muted);
	font-size: 12px;
	text-align: left;
}
.user-menu-item svg { width: 14px; height: 14px; }

/* --------------------------------------------------------------------------
 * Server header and section tabs
 * ----------------------------------------------------------------------- */

.page-back {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	min-height: 24px;
	color: var(--muted);
	font-size: 12px;
	font-weight: 500;
	transition: color 140ms ease-out;
}
.page-back svg { width: 13px; height: 13px; }
.page-header-body > .page-back { display: flex; width: fit-content; margin-bottom: 6px; }
.site-crumbs { display: flex; align-items: center; gap: 10px; min-width: 0; }
.crumb-sep { color: var(--line-strong); font-size: 18px; font-weight: 300; }
.crumb-server { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 24px; }
.site-tabs { width: 100%; max-width: 1280px; margin: 0 auto; padding: 0 32px; }
.menu-narrow { display: none; }
.server-avatar {
	display: grid;
	place-items: center;
	width: 20px;
	height: 20px;
	flex: none;
	border: 1px solid var(--line-strong);
	border-radius: 5px;
	background: var(--panel-raised);
	color: var(--muted);
	font-size: 10px;
	font-weight: 600;
}
.server-name {
	min-width: 0;
	font-size: 13px;
	font-weight: 600;
	letter-spacing: -0.01em;
	transition: color 140ms ease-out;
}
.server-meta { min-width: 0; color: var(--faint); font-size: 10.5px; }
.tabs { margin-bottom: -1px; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; }
.tabs::-webkit-scrollbar { display: none; }
.tabs-list { display: flex; align-items: stretch; gap: 18px; height: 38px; }
.tabs-tab {
	display: inline-flex;
	align-items: center;
	scroll-margin-inline: 20px;
	outline-offset: -2px;
	border-bottom: 2px solid transparent;
	color: var(--muted);
	font-size: 12.5px;
	font-weight: 500;
	white-space: nowrap;
	transition: border-color 140ms ease-out, color 140ms ease-out;
}
.tabs-tab[aria-current="page"] { border-bottom-color: var(--brand); color: var(--ink); }

/* --------------------------------------------------------------------------
 * Content
 * ----------------------------------------------------------------------- */

.content { width: 100%; max-width: 1280px; margin: 0 auto; padding: 32px 32px calc(80px + env(safe-area-inset-bottom)); }
.page-narrow { max-width: 560px; }
.crumb-current { min-width: 0; color: var(--ink); }
.page-enter { animation: page-in 240ms cubic-bezier(0.23, 1, 0.32, 1) both; }
@keyframes page-in {
	from { opacity: 0; transform: translateY(4px); }
	to { opacity: 1; transform: none; }
}

/* --------------------------------------------------------------------------
 * Masthead
 * ----------------------------------------------------------------------- */

.masthead, .page-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 18px;
}
.masthead-main, .page-header-body { min-width: 0; }
.eyebrow {
	margin-bottom: 6px;
	font-size: 10.5px;
	line-height: 1.2;
	font-weight: 600;
	letter-spacing: 0.09em;
	text-transform: uppercase;
	color: var(--faint);
}
.masthead h1, .page-header h1 {
	margin: 0;
	font-size: 17px;
	line-height: 1.2;
	font-weight: 600;
	letter-spacing: -0.025em;
	text-wrap: balance;
	overflow-wrap: anywhere;
}
.masthead .lede, .page-header .lede { margin: 3px 0 0; max-width: 72ch; font-size: 12px; line-height: 1.6; color: var(--muted); }
.masthead-actions, .page-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: none; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 10px; }

/* --------------------------------------------------------------------------
 * Panels, rows and stats
 * ----------------------------------------------------------------------- */

.panel, .card {
	border: 1px solid var(--line);
	border-radius: var(--radius-lg);
	background: var(--panel);
	box-shadow: var(--shadow);
	overflow: hidden;
}
.panel[id], .card[id], .stack[id], .alert[data-flash] { scroll-margin-top: var(--anchor-offset); }
.card-danger { border-color: rgba(229, 100, 90, 0.3); }
.card-danger .card-header { border-bottom-color: rgba(229, 100, 90, 0.18); }
.card-danger .card-title { color: var(--danger); }
.panel-head, .card-header {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 14px;
	padding: 16px;
	border-bottom: 1px solid var(--line);
}
.panel-head:last-child, .card-header:last-child { border-bottom: 0; }
.panel-title, .card-title { font-size: 12px; font-weight: 600; line-height: 1.25; letter-spacing: -0.006em; }
.panel-desc, .card-desc { margin-top: 4px; max-width: 62ch; font-size: 12px; line-height: 1.5; color: var(--muted); }
.panel-action, .card-action { flex: none; display: flex; align-items: center; gap: 6px; }
.panel-body, .card-content { padding: 16px; }
.panel-body.flush { padding: 0; }
.panel-foot, .card-footer {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	gap: 8px;
	padding: 12px 16px;
	border-top: 1px solid var(--line);
	background: rgba(255, 255, 255, 0.008);
}
.panel-foot.between { justify-content: space-between; }
.inline-form { display: flex; flex: 1; align-items: center; gap: 8px; min-width: 0; }
.inline-form .input { flex: 1; min-width: 0; }
.divider { height: 1px; margin: 16px 0; background: var(--line); }

.stats {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
	gap: 1px;
	border: 1px solid var(--line);
	border-radius: var(--radius-lg);
	background: var(--line);
	overflow: hidden;
	box-shadow: var(--shadow);
}
.stat { min-width: 0; padding: 13px 16px; background: var(--panel); }
/* Three short numbers fit a phone; never leave a lone tile on its own row. */
.stats.stats-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.stat-label {
	font-size: 10px;
	line-height: 1.2;
	font-weight: 600;
	letter-spacing: 0.09em;
	text-transform: uppercase;
	color: var(--faint);
}
.stat-value {
	margin-top: 5px;
	font-size: 18px;
	line-height: 1.1;
	font-weight: 600;
	letter-spacing: -0.025em;
	font-variant-numeric: tabular-nums;
}
.stat-hint { margin-top: 2px; font-size: 11px; color: var(--muted); }

.rows { display: flex; flex-direction: column; }
.row {
	display: flex;
	align-items: center;
	gap: 12px;
	min-height: 48px;
	padding: 11px 16px;
}
.row + .row { border-top: 1px solid var(--line); }
.row-main { display: block; flex: 1; min-width: 0; }
.row-title { display: flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 500; min-width: 0; }
.row-title .truncate { flex: 0 1 auto; max-width: 100%; }
.row-sub { display: block; margin-top: 2px; font-size: 11px; line-height: 1.45; color: var(--muted); overflow-wrap: anywhere; }
.row-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.row-link { transition: background-color 140ms ease-out; outline-offset: -2px; }
.row-arrow {
	width: 16px;
	height: 16px;
	flex: none;
	color: var(--faint);
	opacity: 0.35;
	transition: opacity 140ms ease-out, transform 140ms ease-out, color 140ms ease-out;
}
.row-stretch { position: relative; }
.row-stretch .row-stretch-link::after { content: ""; position: absolute; inset: 0; border-radius: inherit; }
.row-stretch .row-actions, .row-stretch .row-meta { position: relative; z-index: 1; }
.row-stretch .row-arrow { pointer-events: none; }
.row-note-italic { flex: 0 1 auto; color: var(--faint); font-size: 11.5px; font-style: italic; }
.role-link { color: var(--muted); text-decoration: underline; text-decoration-color: currentColor; text-underline-offset: 2px; transition: color 140ms ease-out; }
.row-empty { padding: 0; }

/* MCP list, catalogue and settings */
.mcp-row { align-items: center; }
.row-meta { flex: none; font-size: 11px; color: var(--faint); white-space: nowrap; }
/* Like row-meta, but it carries information, so it stays on phones. */
.row-note { flex: none; font-size: 11px; color: var(--faint); white-space: nowrap; }
.inline { display: inline-flex; align-items: center; gap: 6px; }
.search-form { position: relative; display: inline-flex; align-items: center; }
.search-form .input { width: 220px; padding-left: 30px; padding-right: 34px; }
.search-form input[type="search"]::-webkit-search-cancel-button,
.search-form input[type="search"]::-webkit-search-decoration { -webkit-appearance: none; appearance: none; display: none; }
.search-clear {
	position: absolute;
	right: 6px;
	display: grid;
	place-items: center;
	width: 24px;
	height: 24px;
	border-radius: 6px;
	color: var(--muted);
	transition: color 140ms ease-out, background-color 140ms ease-out;
}
.search-clear:hover { color: var(--ink); background: rgba(255, 255, 255, 0.06); }
.search-clear svg { width: 14px; height: 14px; }
.search-icon {
	position: absolute;
	left: 10px;
	display: flex;
	color: var(--faint);
	pointer-events: none;
}
.search-icon svg { width: 14px; height: 14px; }
.switch {
	position: relative;
	width: 30px;
	height: 17px;
	padding: 0;
	border: 0;
	border-radius: 999px;
	background: var(--control-line-strong);
	transition: background-color 140ms ease-out;
}
/* Enlarge the hit area without turning the compact track into a tall pill. */
.switch::before { content: ""; position: absolute; inset: -4px -4px; }
.switch::after {
	content: "";
	position: absolute;
	top: 2px;
	left: 2px;
	width: 13px;
	height: 13px;
	border-radius: 50%;
	background: var(--ink);
	transition: transform 140ms ease-out, background-color 140ms ease-out;
}
.switch[aria-checked="true"] { background: var(--brand); }
.switch[aria-checked="true"]::after { transform: translateX(13px); background: var(--accent-ink); }
.check { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 500; }
.check input { width: 14px; height: 14px; }
.mark-tone {
	font-size: 11px;
	font-weight: 700;
	letter-spacing: 0;
	background: var(--panel-raised);
	border-color: var(--line);
}
.tone-purple { color: #c4b5fd; background: rgba(196, 181, 253, 0.12); border-color: rgba(196, 181, 253, 0.2); }
.tone-violet { color: #c4b5fd; background: rgba(196, 181, 253, 0.12); border-color: rgba(196, 181, 253, 0.2); }
.tone-neutral { color: #d4d4d8; background: rgba(212, 212, 216, 0.1); border-color: rgba(212, 212, 216, 0.16); }
.tone-red { color: #f87171; background: rgba(248, 113, 113, 0.12); border-color: rgba(248, 113, 113, 0.2); }
.tone-green { color: #4ade80; background: rgba(74, 222, 128, 0.12); border-color: rgba(74, 222, 128, 0.2); }
.tone-orange { color: #fb923c; background: rgba(251, 146, 60, 0.12); border-color: rgba(251, 146, 60, 0.2); }
.tone-blue { color: #60a5fa; background: rgba(96, 165, 250, 0.12); border-color: rgba(96, 165, 250, 0.2); }
.tone-teal { color: #2dd4bf; background: rgba(45, 212, 191, 0.12); border-color: rgba(45, 212, 191, 0.2); }
.panel-foot .hint { margin: 0; }

.mark {
	display: grid;
	place-items: center;
	width: 30px;
	height: 30px;
	flex: none;
	border: 1px solid var(--line);
	border-radius: 8px;
	background: var(--panel-raised);
	color: var(--muted);
}
.mark svg { width: 15px; height: 15px; }
.mark-discord { color: var(--discord); border-color: rgba(147, 166, 255, 0.2); background: rgba(147, 166, 255, 0.08); }
.mark-imessage { color: var(--success); border-color: rgba(79, 191, 143, 0.2); background: var(--success-bg); }
.mark-mcp { color: var(--brand); border-color: var(--brand-line); background: var(--brand-bg); }
.marks { display: flex; align-items: center; gap: 5px; }
.mark.mark-sm { width: 24px; height: 24px; border-radius: 6px; }
.mark.mark-sm svg { width: 13px; height: 13px; }
.guild-mark { overflow: hidden; padding: 0; }
.guild-logo { width: 100%; height: 100%; object-fit: cover; }
.disclosure[id] { scroll-margin-top: var(--anchor-offset); }
.mark-webhook { color: var(--warning); border-color: rgba(224, 160, 74, 0.2); background: var(--warning-bg); }
.mark-model { color: var(--brand); border-color: var(--brand-line); background: var(--brand-bg); }
.provider-logo {
	display: block;
	width: 15px;
	height: 15px;
	background-color: currentColor;
	-webkit-mask: var(--provider-logo) center / contain no-repeat;
	mask: var(--provider-logo) center / contain no-repeat;
}
.provider-connections { display: flex; flex-direction: column; }
.provider-connection + .provider-connection { border-top: 1px solid var(--line); }
.provider-connection .row { padding-bottom: 8px; }
.provider-subhead {
	padding: 10px 16px;
	border-top: 1px solid var(--line);
	border-bottom: 1px solid var(--line);
	font-size: 10.5px;
	font-weight: 600;
	letter-spacing: 0.07em;
	text-transform: uppercase;
	color: var(--faint);
}
.provider-model { padding: 0 16px 14px 58px; }
.provider-model .field { gap: 5px; }
.provider-model-row { display: flex; align-items: center; gap: 8px; }
.provider-model-row .input, .provider-model-row .select, .provider-model-row .combobox { flex: 1; min-width: 0; }
.provider-model .hint { margin: 2px 0 0; }
.provider-model-readonly { display: grid; gap: 4px; padding: 0 16px 14px 58px; }
.active-choice {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	height: 26px;
	padding: 0 8px;
	border: 1px solid var(--line-strong);
	border-radius: 6px;
	background: transparent;
	color: var(--muted);
	font-size: 11px;
	font-weight: 500;
	transition: border-color 140ms ease-out, color 140ms ease-out, background-color 140ms ease-out;
}
.active-choice:hover:not(:disabled) { border-color: #4a4a45; color: var(--ink); }
.active-choice.is-active { border-color: var(--brand-line); background: var(--brand-bg); color: var(--brand); cursor: default; }
.active-box {
	display: grid;
	place-items: center;
	width: 14px;
	height: 14px;
	border: 1px solid var(--line-strong);
	border-radius: 3px;
	color: var(--accent-ink);
}
.active-box svg { width: 10px; height: 10px; }
.active-choice.is-active .active-box { border-color: var(--brand); background: var(--brand); }
.provider-browser { border-top: 1px solid var(--line); }
.provider-browser:first-child, .provider-subhead + .provider-browser { border-top: 0; }
.provider-browser > summary {
	display: flex;
	align-items: center;
	gap: 7px;
	padding: 11px 16px;
	list-style: none;
	cursor: pointer;
	font-size: 12px;
	font-weight: 500;
	color: var(--muted);
	transition: color 140ms ease-out, background-color 140ms ease-out;
}
.provider-browser > summary::-webkit-details-marker { display: none; }
.provider-browser > summary:hover { color: var(--ink); background: rgba(255, 255, 255, 0.025); }
.provider-browser > summary svg { width: 12px; height: 12px; flex: none; color: var(--faint); transition: transform 160ms ease-out; }
.provider-browser[open] > summary svg { transform: rotate(90deg); }
.provider-browser-count { margin-left: auto; font-size: 11px; color: var(--faint); }
.provider-browser-body { border-top: 1px solid var(--line); }
.provider-browser-search { position: relative; display: flex; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--line); }
.provider-browser-search .input { width: 100%; padding-left: 30px; }
.provider-browser-search .search-icon { left: 26px; }
.search-form-wide { display: flex; width: 100%; }
.search-form-wide .input { width: 100%; }
.provider-picker-search { padding: 12px 16px; border-bottom: 1px solid var(--line); }
.provider-connection-row, .provider-picker-row { outline-offset: -2px; }
.provider-picker-row .row-actions .btn { pointer-events: none; }
.connect-mark { width: 34px; height: 34px; border-radius: 9px; }
.connect-mark .provider-logo { width: 17px; height: 17px; }
.connect-card { overflow: hidden; }
.connect-hero {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 9px;
	padding: 30px 24px 24px;
	border-bottom: 1px solid var(--line);
	background: radial-gradient(ellipse 70% 100% at 50% 0%, rgba(240, 161, 154, 0.09), transparent 70%);
	text-align: center;
}
.connect-logo {
	display: grid;
	place-items: center;
	width: 56px;
	height: 56px;
	border: 1px solid var(--line-strong);
	border-radius: 14px;
	background: var(--panel-raised);
	box-shadow: var(--shadow);
	color: var(--ink);
}
.connect-logo .provider-logo { width: 26px; height: 26px; }
.connect-name { font-size: 16px; font-weight: 600; letter-spacing: -0.02em; }
.connect-desc { max-width: 54ch; font-size: 12px; line-height: 1.6; color: var(--muted); }
.connect-body { display: grid; gap: 14px; width: 100%; max-width: 440px; margin: 0 auto; padding: 24px; }
.connect-or { display: flex; align-items: center; gap: 10px; font-size: 10.5px; font-weight: 600; letter-spacing: 0.07em; text-transform: uppercase; color: var(--faint); }
.connect-or::before, .connect-or::after { content: ""; flex: 1; height: 1px; background: var(--line); }
.connect-note { padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel-raised); }
.connect-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.connect-actions .btn { flex: 1 1 180px; }
.btn-lg { min-height: 42px; height: 42px; padding: 0 16px; border-radius: 8px; font-size: 13px; }
.btn-lg svg { width: 16px; height: 16px; }
.oauth-code {
	display: grid;
	gap: 10px;
	padding: 22px 18px;
	border: 1px solid var(--brand-line);
	border-radius: 10px;
	background: var(--brand-bg);
	text-align: center;
}
.oauth-code-label { font-size: 10.5px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--brand); }
.oauth-code-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px; }
.oauth-code-value {
	font-family: var(--font-mono);
	font-size: clamp(24px, 6vw, 34px);
	font-weight: 600;
	line-height: 1.1;
	letter-spacing: 0.14em;
	color: var(--ink);
}
.oauth-instructions { font-size: 13px; line-height: 1.6; color: var(--ink); }
.oauth-instructions-text { margin: -4px 0 0; }
.provider-model-form .field { gap: 5px; }
.provider-model-form .hint { margin: 2px 0 0; }

/* --------------------------------------------------------------------------
 * Badges
 * ----------------------------------------------------------------------- */

.badge {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	height: 20px;
	padding: 0 6px;
	border: 1px solid var(--line);
	border-radius: 4px;
	background: var(--panel);
	color: var(--muted);
	font-size: 11px;
	font-weight: 500;
	line-height: 1;
	letter-spacing: -0.006em;
	white-space: nowrap;
}
.badge svg { width: 12px; height: 12px; }
.badge .dot { width: 5px; height: 5px; flex: none; border-radius: 50%; background: currentColor; }
.dot-neutral { background: var(--muted); }
.dot-success { background: var(--success); }
.dot-warning { background: var(--warning); }
.dot-destructive { background: var(--danger); }
.dot-info { background: var(--info); }
.dot-discord { background: var(--discord); }
.badge-default { color: var(--accent-ink); border-color: transparent; background: var(--accent); }
.badge-secondary { color: var(--ink); border-color: transparent; background: var(--panel-raised); }
.badge-success { color: var(--success); border-color: transparent; background: var(--success-bg); }
.badge-warning { color: var(--warning); border-color: transparent; background: var(--warning-bg); }
.badge-destructive { color: var(--danger); border-color: transparent; background: var(--danger-bg); }
.badge-info { color: var(--info); border-color: transparent; background: var(--info-bg); }
.badge-discord { color: var(--discord); border-color: transparent; background: var(--discord-bg); }
.badge-brand { color: var(--brand); border-color: transparent; background: var(--brand-bg); }

/* --------------------------------------------------------------------------
 * Buttons
 * ----------------------------------------------------------------------- */

.btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	min-height: 32px;
	height: 32px;
	padding: 0 12px;
	border: 1px solid transparent;
	border-radius: 6px;
	font-size: 12px;
	font-weight: 500;
	line-height: 1;
	letter-spacing: -0.006em;
	white-space: nowrap;
	transition: background-color 140ms ease-out, border-color 140ms ease-out, color 140ms ease-out, transform 110ms ease-out, opacity 140ms ease-out;
}
.btn svg { width: 14px; height: 14px; flex: none; }
.btn:active { transform: scale(0.985); }
.btn[aria-disabled="true"]:not(.auth-submit), .btn-link[aria-disabled="true"], .switch[aria-disabled="true"] { cursor: progress; }
.btn:disabled {
	opacity: 1;
	background: var(--panel-raised);
	border-color: var(--line-strong);
	color: var(--muted);
	box-shadow: none;
	cursor: not-allowed;
}
.btn-primary { background: var(--accent); color: var(--accent-ink); box-shadow: var(--shadow); }
.btn-outline { border-color: var(--control-line); background: var(--panel); color: var(--ink); box-shadow: var(--shadow); }
.btn-ghost { background: transparent; color: var(--muted); }
.btn-danger { border-color: rgba(229, 100, 90, 0.25); background: var(--danger-bg); color: var(--danger); }
.btn-sm { min-height: 28px; height: 28px; padding: 0 9px; border-radius: 6px; font-size: 11.5px; }
.btn-sm svg { width: 13px; height: 13px; }
.btn-icon { width: 28px; min-width: 28px; height: 28px; padding: 0; }
.btn-block { width: 100%; }
.btn-link {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	min-height: 24px;
	padding: 0;
	border: 0;
	background: none;
	color: var(--muted);
	font-size: 11.5px;
	font-weight: 500;
	transition: color 140ms ease-out;
}
.btn-link svg { width: 13px; height: 13px; }
.btn-link.danger { color: var(--danger); }

/* --------------------------------------------------------------------------
 * Forms
 * ----------------------------------------------------------------------- */

.form-grid { display: grid; gap: 12px; }
.form-grid.two { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; }
.field { display: grid; gap: 6px; min-width: 0; align-content: start; }
.field .hint { margin: 0; }
.mcp-auth-panel .hint { margin: 0; }
fieldset.field { margin: 0; padding: 0; border: 0; min-inline-size: 0; }
fieldset.field > legend.label { padding: 0; }
.field-narrow { max-width: 320px; }
.label { font-size: 12px; font-weight: 500; line-height: 1.3; color: var(--ink); }
.hint { font-size: 11.5px; line-height: 1.5; color: var(--muted); }
.input, .select, .textarea {
	width: 100%;
	border: 1px solid var(--control-line);
	border-radius: 6px;
	background: var(--panel);
	color: var(--ink);
	outline: none;
	box-shadow: var(--shadow);
	transition: border-color 140ms ease-out, box-shadow 140ms ease-out;
}
.input, .select { height: 32px; padding: 0 10px; font-size: 12px; }
.select.select-multi { height: auto; min-height: 72px; padding: 4px 8px; background-image: none; }
.select {
	appearance: none;
	padding-right: 30px;
	background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2374747c' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
	background-repeat: no-repeat;
	background-position: right 9px center;
	background-size: 12px;
}
.combobox { position: relative; min-width: 0; }
.combobox:not([data-enhanced]) .combobox-control { display: none; }
.combobox[data-enhanced] .combobox-fallback { display: none; }
.combobox-control { min-width: 0; }
.combobox-trigger {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	width: 100%;
	height: 32px;
	min-width: 0;
	padding: 0 10px;
	border: 1px solid var(--control-line);
	border-radius: 6px;
	background: var(--panel);
	color: var(--ink);
	font-size: 12px;
	text-align: left;
	box-shadow: var(--shadow);
	transition: border-color 140ms ease-out, box-shadow 140ms ease-out;
}
.combobox-trigger-label { flex: 1; min-width: 0; text-align: left; }
.combobox-placeholder { color: var(--faint); }
.combobox-chevron { display: flex; flex: none; color: var(--faint); transition: transform 160ms ease-out; }
.combobox-chevron svg { width: 14px; height: 14px; }
.combobox-trigger[aria-expanded="true"] .combobox-chevron { transform: rotate(180deg); }
.combobox-trigger:focus-visible { border-color: var(--ring); box-shadow: 0 0 0 3px var(--ring-soft); outline: none; }
.combobox-trigger[aria-invalid="true"] { border-color: var(--danger); box-shadow: 0 0 0 3px var(--danger-bg); }
.combobox-trigger:disabled { opacity: 1; background: var(--panel-raised); color: var(--muted); cursor: not-allowed; }
.combobox-popup {
	position: fixed;
	z-index: 60;
	display: flex;
	flex-direction: column;
	overflow: hidden;
	border: 1px solid var(--line-strong);
	border-radius: 8px;
	background: var(--panel);
	box-shadow: var(--shadow-popover);
}
.combobox-search { position: relative; display: flex; align-items: center; flex: none; padding: 8px; border-bottom: 1px solid var(--line); }
.combobox-search .input { width: 100%; padding-left: 30px; }
.combobox-search .search-icon { left: 18px; }
.combobox-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 4px; overscroll-behavior: contain; }
.combobox-option {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	min-height: 30px;
	padding: 6px 9px;
	border-radius: 6px;
	color: var(--muted);
	font-size: 12px;
	cursor: pointer;
}
.combobox-option[aria-selected="true"] { color: var(--ink); }
.combobox-option[data-active="true"] { background: var(--panel-raised); color: var(--ink); }
.combobox-option-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.combobox-option-check { display: flex; flex: none; color: var(--brand); opacity: 0; }
.combobox-option-check svg { width: 13px; height: 13px; }
.combobox-option[aria-selected="true"] .combobox-option-check { opacity: 1; }
.combobox-empty { padding: 14px 10px; color: var(--faint); font-size: 12px; text-align: center; }
.textarea { min-height: 96px; padding: 8px 10px; font-size: 12px; line-height: 1.6; resize: vertical; }
.textarea.code { font-family: var(--font-mono); font-size: 11px; }
.config-editor { min-height: 420px; line-height: 1.7; tab-size: 2; }
.input::placeholder, .textarea::placeholder { color: var(--faint); opacity: 1; }
.input:focus-visible, .select:focus-visible, .textarea:focus-visible {
	border-color: var(--ring);
	box-shadow: 0 0 0 3px var(--ring-soft);
	outline: none;
}
.input[aria-invalid="true"], .select[aria-invalid="true"], .textarea[aria-invalid="true"] {
	border-color: var(--danger);
	box-shadow: 0 0 0 3px var(--danger-bg);
}
.input:disabled, .select:disabled, .textarea:disabled {
	opacity: 1;
	background: var(--panel-raised);
	color: var(--muted);
	cursor: not-allowed;
}
.check { display: flex; align-items: center; gap: 8px; min-width: 24px; min-height: 24px; font-size: 12px; color: var(--muted); cursor: pointer; }
.check input { width: 14px; height: 14px; margin: 0; flex: none; accent-color: var(--brand); cursor: pointer; }
.form-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* --------------------------------------------------------------------------
 * Alerts, empty states and details
 * ----------------------------------------------------------------------- */

.alert {
	display: flex;
	align-items: flex-start;
	gap: 9px;
	padding: 10px 12px;
	border: 1px solid var(--line);
	border-radius: 9px;
	background: var(--panel);
	color: var(--muted);
	font-size: 12px;
	line-height: 1.55;
}
.alert svg { width: 15px; height: 15px; flex: none; margin-top: 1px; }
.alert strong { color: var(--ink); font-weight: 600; }
.alert .alert-body { min-width: 0; }
.alert a { color: inherit; text-decoration: underline; text-decoration-color: currentColor; text-underline-offset: 2px; }
.alert-action { flex: none; margin-left: auto; }
.alert-success { color: var(--success); border-color: rgba(79, 191, 143, 0.25); background: var(--success-bg); }
.alert-destructive { color: var(--danger); border-color: rgba(229, 100, 90, 0.25); background: var(--danger-bg); }
.alert-warning { color: var(--warning); border-color: rgba(224, 160, 74, 0.25); background: var(--warning-bg); }
.alert-info { color: var(--info); border-color: var(--brand-line); background: var(--info-bg); }

.empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 8px;
	padding: 32px 24px;
	border: 1px dashed var(--line-strong);
	border-radius: var(--radius-lg);
	background: var(--panel);
	text-align: center;
}
.empty-icon {
	display: grid;
	place-items: center;
	width: 36px;
	height: 36px;
	margin-bottom: 2px;
	border: 1px solid var(--line);
	border-radius: 8px;
	background: var(--panel-raised);
	color: var(--muted);
}
.empty-icon svg { width: 16px; height: 16px; }
.empty-title { font-size: 12.5px; font-weight: 600; }
.empty-desc { max-width: 40ch; font-size: 11.5px; line-height: 1.55; color: var(--muted); }
.empty-action { margin-top: 5px; }
.panel .empty, .card .empty { padding: 20px 16px; border: 0; background: transparent; }

.disclosure { border: 1px solid var(--line); border-radius: 8px; background: var(--panel); }
.disclosure + .disclosure { margin-top: 8px; }
.disclosure > summary {
	display: flex;
	align-items: center;
	gap: 7px;
	padding: 9px 11px;
	list-style: none;
	cursor: pointer;
	font-size: 11.5px;
	font-weight: 500;
	color: var(--muted);
	transition: color 140ms ease-out;
}
.disclosure > summary::-webkit-details-marker { display: none; }
.disclosure > summary svg { width: 12px; height: 12px; flex: none; transition: transform 160ms ease-out; }
.disclosure[open] > summary svg { transform: rotate(90deg); }
.disclosure-body { padding: 0 11px 11px; }
.disclosure-body .textarea { min-height: 78px; }
.trigger-url { margin-top: 8px; }
.trigger-url .input { font-family: var(--font-mono); font-size: 10.5px; }

/* --------------------------------------------------------------------------
 * Code
 * ----------------------------------------------------------------------- */

code { font-family: var(--font-mono); font-size: 11px; }
.code-chip {
	display: inline-flex;
	align-items: center;
	max-width: 100%;
	padding: 1px 5px;
	border: 1px solid var(--line);
	border-radius: 4px;
	background: var(--panel-raised);
	color: var(--muted);
	font-family: var(--font-mono);
	font-size: 10.5px;
	line-height: 1.5;
	overflow-wrap: anywhere;
}
.code-block {
	display: block;
	padding: 9px 11px;
	border: 1px solid var(--line);
	border-radius: 7px;
	background: var(--panel);
	color: var(--muted);
	font-family: var(--font-mono);
	font-size: 10.5px;
	line-height: 1.6;
	overflow-wrap: anywhere;
}
.pre {
	margin: 0;
	padding: 10px 12px;
	border: 1px solid var(--line);
	border-radius: 8px;
	background: var(--panel);
	color: var(--muted);
	font-family: var(--font-mono);
	font-size: 10.5px;
	line-height: 1.6;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}

/* --------------------------------------------------------------------------
 * Section-specific
 * ----------------------------------------------------------------------- */

.stat-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }

.checklist { display: flex; flex-direction: column; }
.check-item { display: flex; align-items: center; gap: 11px; min-height: 50px; padding: 11px 16px; }
.check-item + .check-item { border-top: 1px solid var(--line); }
.check-mark {
	display: grid;
	place-items: center;
	width: 21px;
	height: 21px;
	flex: none;
	border: 1px solid var(--line-strong);
	border-radius: 50%;
	color: var(--faint);
	font-size: 10px;
	font-weight: 600;
}
.check-mark svg { width: 12px; height: 12px; }
.check-item.done .check-mark { border-color: rgba(94, 211, 162, 0.3); background: var(--success-bg); color: var(--success); }
.check-item.done .row-title { color: var(--muted); }
.check-item .row-main { min-width: 0; }
.check-item .row-actions { margin-left: auto; }
.check-item.row-link .row-arrow { margin-left: auto; }
.check-item.done .row-sub { color: var(--faint); }
.check-item .row-meta { margin-left: 6px; font-weight: 400; }
.progress { flex: none; width: 96px; height: 4px; border-radius: 2px; background: var(--line); overflow: hidden; align-self: center; }
.progress > span { display: block; height: 100%; border-radius: 2px; background: var(--success); }

.provider-head { display: flex; align-items: flex-start; gap: 11px; }
.provider-head .mark { width: 34px; height: 34px; border-radius: 9px; }
.provider-head .mark svg { width: 17px; height: 17px; }
.provider-name { font-size: 12.5px; font-weight: 600; }
.provider-meta { margin-top: 2px; font-size: 11px; color: var(--muted); }

.connection-row { min-height: 64px; padding: 13px 16px; }
.connection-row .mark { width: 38px; height: 38px; border-radius: 10px; }
.connection-row .mark svg { width: 20px; height: 20px; }
.connection-row .row-title { font-size: 13px; font-weight: 600; }
.connection-row .row-sub { font-size: 11.5px; }

/* A connection's top card: identity, note, owner, and management actions in one place. */
.conn-head { display: flex; flex-direction: column; gap: 8px; }
.conn-hero {
	border: 1px solid var(--line);
	border-radius: var(--radius-lg);
	background: var(--panel);
	box-shadow: var(--shadow);
	overflow: hidden;
}
.conn-hero-top {
	display: flex;
	align-items: center;
	gap: 14px;
	padding: 16px;
}
.conn-hero-mark { width: 42px; height: 42px; border-radius: 11px; }
.conn-hero-mark svg { width: 21px; height: 21px; }
.conn-hero-info { flex: 1; min-width: 0; }
.conn-hero-title h1 {
	font-size: 17px;
	line-height: 1.25;
	font-weight: 600;
	letter-spacing: -0.025em;
	overflow-wrap: anywhere;
}
.conn-hero-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 7px; font-size: 11.5px; color: var(--muted); }
.conn-hero-owner { color: var(--muted); }
.conn-hero-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: none; }
.conn-hero-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px 20px;
	flex-wrap: wrap;
	padding: 12px 16px;
	border-top: 1px solid var(--line);
	background: rgba(255, 255, 255, 0.012);
}
.conn-note-form { display: flex; align-items: center; gap: 8px; flex: 1 1 300px; max-width: 480px; min-width: 0; }
.conn-note-form .label { flex: none; font-size: 11.5px; font-weight: 500; color: var(--muted); }
.conn-note-form .input { flex: 1; min-width: 0; }
.conn-note-static { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 8px; min-width: 0; font-size: 12px; }
.conn-note-static .label { flex: none; font-size: 11.5px; font-weight: 500; color: var(--muted); }
.conn-note-value { color: var(--ink); overflow-wrap: anywhere; }
.conn-hero-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: none; }
.conn-hero-tools .hint { margin: 0; }

.type-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.type-card {
	display: flex;
	align-items: flex-start;
	gap: 11px;
	padding: 15px;
	border: 1px solid var(--line);
	border-radius: 11px;
	background: var(--panel);
	box-shadow: var(--shadow);
	transition: background-color 140ms ease-out, border-color 140ms ease-out;
}
.type-card .mark { width: 34px; height: 34px; border-radius: 9px; flex: none; }
.type-card-main { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 0; }
.type-card-title { font-size: 12.5px; font-weight: 600; }
.type-card-desc { font-size: 11.5px; line-height: 1.5; color: var(--muted); }
.type-card .row-arrow { margin-top: 9px; }

.mapping { padding: 12px 16px; }
.mapping + .mapping { border-top: 1px solid var(--line); }
.mapping-top { display: flex; align-items: center; gap: 12px; }
.mapping-main { flex: 1; min-width: 0; }
.mapping-control { width: 170px; flex: none; }
.mapping .disclosure { margin-top: 9px; }

.list-stack { display: flex; flex-direction: column; gap: 12px; }
.timeline-note { font-size: 11px; line-height: 1.55; color: var(--faint); }

/* --------------------------------------------------------------------------
 * Auth
 *
 * The landing page's hero language on a single centred column: the drafting
 * grid fading out behind, a mono eyebrow, a large tight heading, and one
 * hairline card holding the form.
 * ----------------------------------------------------------------------- */

.auth-body {
	position: relative;
	isolation: isolate;
	min-height: 100vh;
	min-height: 100dvh;
	display: flex;
	flex-direction: column;
	overflow-x: clip;
	background: var(--canvas);
	padding-bottom: env(safe-area-inset-bottom);
	padding-left: env(safe-area-inset-left);
	padding-right: env(safe-area-inset-right);
}
.auth-backdrop {
	position: absolute;
	inset: 0 0 auto;
	z-index: -1;
	height: min(760px, 100%);
	pointer-events: none;
	background-image:
		radial-gradient(44rem 22rem at 50% 0%, rgba(240, 161, 154, 0.06), transparent 70%),
		linear-gradient(rgba(236, 236, 230, 0.045) 1px, transparent 1px),
		linear-gradient(90deg, rgba(236, 236, 230, 0.045) 1px, transparent 1px);
	background-size: auto, 28px 28px, 28px 28px;
	background-position: 0 0, -1px -1px, -1px -1px;
	-webkit-mask-image: radial-gradient(ellipse 70% 80% at 50% 0%, #000 30%, transparent 100%);
	mask-image: radial-gradient(ellipse 70% 80% at 50% 0%, #000 30%, transparent 100%);
}
.auth-head {
	position: sticky;
	top: 0;
	z-index: 40;
	padding-top: env(safe-area-inset-top);
	border-bottom: 1px solid var(--line);
	background: rgba(16, 16, 15, 0.9);
	-webkit-backdrop-filter: blur(12px);
	backdrop-filter: blur(12px);
}
.auth-head-inner {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 24px;
	width: 100%;
	max-width: 1280px;
	height: 56px;
	margin: 0 auto;
	padding: 0 32px;
}
.auth-head .brand { padding: 0; }
.auth-main { flex: 1; display: grid; place-items: center; padding: 40px 20px 72px; }
.auth-stack { display: flex; flex-direction: column; gap: 28px; width: 100%; max-width: 408px; }

.auth-intro h1 {
	margin: 0;
	font-size: clamp(2.125rem, 8vw, 2.875rem);
	line-height: 1;
	font-weight: 600;
	letter-spacing: -0.05em;
	text-wrap: balance;
}
.auth-accent { color: var(--brand); }
.auth-lede { margin: 14px 0 0; max-width: 36ch; font-size: 15px; line-height: 1.6; color: var(--muted); }

.auth-card {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 18px;
	width: 100%;
	padding: 22px;
	border: 1px solid var(--line);
	border-radius: 14px;
	background: var(--panel);
	background: color-mix(in srgb, var(--panel) 94%, transparent);
	box-shadow: 0 24px 60px -32px rgba(0, 0, 0, 0.7), var(--shadow);
}
.auth-form { display: flex; flex-direction: column; gap: 18px; }
.auth-card .label { font-size: 12.5px; }
.auth-card .hint { transition: color 160ms ease-out; }
.auth-card .hint.is-error { color: var(--danger); }
.auth-card .input { height: 40px; padding: 0 12px; font-size: 14px; border-radius: 8px; }
.auth-submit { height: 40px; border-radius: 8px; font-size: 13px; gap: 8px; }
.auth-submit:disabled, .auth-submit[aria-disabled="true"] { opacity: 1; color: var(--accent-ink); border-color: transparent; cursor: progress; }
.auth-form[aria-busy="true"] .auth-submit { background: #d6d6cf; }

.btn-spinner {
	display: none;
	width: 14px;
	height: 14px;
	flex: none;
	border: 2px solid currentColor;
	border-right-color: transparent;
	border-radius: 50%;
	opacity: 0.7;
	animation: auth-spin 700ms linear infinite;
}
.auth-form[aria-busy="true"] .btn-spinner { display: inline-block; }
@keyframes auth-spin { to { transform: rotate(360deg); } }

.auth-alert .alert { align-items: flex-start; border-radius: 10px; }

/*
 * Other public cards share this surface (the MCP sign-in callback), so their
 * heading, copy and mark keep the console's treatment.
 */
.auth-mark {
	width: 50px;
	height: 50px;
	border-radius: 12px;
	box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08);
}
.auth-card > h1 {
	margin: 0;
	font-size: 20px;
	line-height: 1.2;
	font-weight: 600;
	letter-spacing: -0.03em;
	text-wrap: balance;
}
.auth-card > .lede { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--muted); }

/* The quiet confirmation above the code: where it went and how to change it. */
.auth-sent {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px 8px;
	font-size: 12.5px;
	line-height: 1.4;
	color: var(--muted);
}
.auth-sent-text { flex: 1 1 0; min-width: 0; overflow-wrap: anywhere; }
.auth-sent-email { color: var(--ink); font-weight: 500; }
.auth-change {
	flex: none;
	margin-left: auto;
	min-height: 24px;
	display: inline-flex;
	align-items: center;
	white-space: nowrap;
	border-radius: 4px;
	color: var(--ink);
	font-size: 12px;
	font-weight: 500;
	text-decoration: underline;
	text-decoration-color: currentColor;
	text-underline-offset: 3px;
	transition: text-decoration-color 140ms ease-out, color 140ms ease-out;
}

/*
 * The code field. Without scripts it is one plain, spaced-out input. With
 * them (html.js) the same input sits transparent over six drawn slots, so
 * autofill, paste and password managers still type into a real field.
 */
.otp { position: relative; }
.otp-input {
	display: block;
	width: 100%;
	height: 52px;
	padding: 0 14px;
	border: 1px solid var(--control-line);
	border-radius: 10px;
	background: var(--canvas);
	color: var(--ink);
	font-family: var(--font-mono);
	font-size: 22px;
	letter-spacing: 0.5em;
	text-indent: 0.5em;
	text-align: center;
	outline: none;
	box-shadow: var(--shadow);
	transition: border-color 140ms ease-out, box-shadow 140ms ease-out;
}
.otp-input:focus-visible { border-color: var(--ring); box-shadow: 0 0 0 3px var(--ring-soft); }
.otp[data-invalid] .otp-input { border-color: var(--danger); }
.otp-slots { display: none; }

.js .otp-slots {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr)) 10px repeat(3, minmax(0, 1fr));
	gap: 6px;
	pointer-events: none;
}
.js .otp-input {
	position: absolute;
	inset: 0;
	z-index: 1;
	height: 100%;
	padding: 0;
	border: 0;
	background: transparent;
	box-shadow: none;
	color: transparent;
	-webkit-text-fill-color: transparent;
	caret-color: transparent;
	font-size: 16px;
	letter-spacing: 0;
	text-indent: 0;
	text-align: left;
}
.js .otp-input::selection { background: transparent; }
.js .otp-input:-webkit-autofill,
.js .otp-input:autofill {
	-webkit-text-fill-color: transparent;
	-webkit-box-shadow: 0 0 0 100px transparent inset;
	transition: background-color 9999s ease-out 0s;
}
.js .otp-input:focus-visible { outline: 2px solid var(--ring); outline-offset: 3px; box-shadow: none; }
.otp-sep { align-self: center; justify-self: center; width: 8px; height: 1px; background: var(--line-strong); }
.otp-slot {
	position: relative;
	display: grid;
	place-items: center;
	height: 52px;
	border: 1px solid var(--control-line);
	border-radius: 10px;
	background: var(--canvas);
	box-shadow: var(--shadow);
	font-family: var(--font-mono);
	font-size: 22px;
	font-weight: 500;
	color: var(--ink);
	transition: border-color 140ms ease-out, box-shadow 140ms ease-out, background-color 140ms ease-out;
}
.otp-slot[data-filled] { border-color: var(--control-line-strong); background: var(--panel-raised); }
.otp-slot[data-active] { border-color: var(--ring); box-shadow: 0 0 0 3px var(--ring-soft); }
.otp[data-invalid] .otp-slot { border-color: var(--danger); }
.otp[data-invalid] .otp-slot[data-active] { box-shadow: 0 0 0 3px var(--danger-bg); }
.otp-char:not(:empty) { animation: otp-char 160ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.otp-slot[data-caret]::after {
	content: "";
	position: absolute;
	width: 1.5px;
	height: 22px;
	border-radius: 1px;
	background: var(--ink);
	animation: otp-caret 1.1s steps(1, end) infinite;
}
.js .auth-form[aria-busy="true"] .otp-slot { opacity: 0.7; }
@keyframes otp-char { from { opacity: 0; transform: translateY(3px) scale(0.9); } to { opacity: 1; transform: none; } }
@keyframes otp-caret { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }

/*
 * Entrance. The email page can afford a small stagger: intro, then card. The
 * code page arrives from a navigation, so everything inside the stack moves
 * once; separate entrances there read as three unrelated animations.
 */
@keyframes auth-rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
@keyframes auth-fade { from { opacity: 0; } to { opacity: 1; } }
.auth-backdrop { animation: auth-fade 600ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.auth-intro { animation: auth-rise 560ms cubic-bezier(0.22, 1, 0.36, 1) both; }
.auth-card { animation: auth-rise 560ms cubic-bezier(0.22, 1, 0.36, 1) 80ms both; }
.auth-alert { animation: auth-rise 320ms cubic-bezier(0.22, 1, 0.36, 1) 120ms both; }
.auth-body[data-state="code"] .auth-backdrop,
.auth-body[data-state="code"] .auth-intro,
.auth-body[data-state="code"] .auth-card,
.auth-body[data-state="code"] .auth-alert {
	animation: none;
}
.auth-body[data-state="code"] .auth-stack {
	animation: auth-rise 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.auth-foot {
	display: flex;
	justify-content: center;
	gap: 18px;
	padding: 0 20px 28px;
	font-size: 11.5px;
	color: var(--faint);
}
.auth-foot nav { display: flex; flex-wrap: wrap; justify-content: center; gap: 18px; }
.auth-foot a { display: inline-flex; align-items: center; min-height: 24px; transition: color 140ms ease-out; }

@media (max-width: 640px) {
	.auth-head-inner { height: 56px; padding: 0 20px; }
	.auth-main { place-items: start center; padding: 28px 16px 48px; }
	.auth-stack { gap: 22px; }
	.auth-card { padding: 18px; border-radius: 12px; }
	.otp-slots { gap: 5px; }
	.otp-slot { height: 48px; font-size: 20px; }
}

@media (pointer: coarse) {
	/* 16px keeps iOS from zooming the page when a field takes focus. */
	.auth-card .input { height: 44px; font-size: 16px; }
	.auth-submit { height: 44px; }
}

@media (prefers-reduced-motion: reduce) {
	.auth-backdrop, .auth-intro, .auth-card, .auth-stack, .auth-alert, .otp-char:not(:empty) { animation: none; }
	.otp-slot, .otp-input, .auth-change, .auth-card .hint { transition: none; }
	.otp-slot[data-caret]::after { animation: none; }
	.btn-spinner { animation-duration: 2.4s; }
}
/* --------------------------------------------------------------------------
 * Public pages (legal, MCP status)
 * ----------------------------------------------------------------------- */

.public-body {
	min-height: 100vh;
	min-height: 100dvh;
	display: flex;
	flex-direction: column;
	background: var(--canvas);
	padding-bottom: env(safe-area-inset-bottom);
	padding-left: env(safe-area-inset-left);
	padding-right: env(safe-area-inset-right);
}
.public-head {
	position: sticky;
	top: 0;
	z-index: 40;
	padding-top: env(safe-area-inset-top);
	border-bottom: 1px solid var(--line);
	background: rgba(16, 16, 15, 0.9);
	-webkit-backdrop-filter: blur(12px);
	backdrop-filter: blur(12px);
}
.public-head-inner {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 24px;
	width: 100%;
	max-width: 1280px;
	height: 56px;
	margin: 0 auto;
	padding: 0 32px;
}
.public-head .brand { padding: 0; }
.public-main { flex: 1; width: 100%; max-width: 1280px; margin: 0 auto; padding: 64px 32px 96px; }
.public-main.narrow { display: grid; place-items: center; max-width: 480px; padding: 54px 24px 80px; }
.public-copy { display: grid; grid-template-columns: 12rem minmax(0, 1fr); column-gap: 4rem; align-items: start; }
.public-eyebrow {
	grid-column: 1;
	margin: 0;
	font-family: var(--font-mono);
	font-size: 11px;
	line-height: 1.2;
	letter-spacing: 0.14em;
	text-transform: uppercase;
	color: var(--faint);
}
.public-copy > h1 {
	grid-column: 2;
	margin: 0;
	font-size: clamp(2.5rem, 5vw, 3.75rem);
	line-height: 1;
	font-weight: 600;
	letter-spacing: -0.05em;
	text-wrap: balance;
}
.public-copy > .public-meta {
	grid-column: 1;
	grid-row: 2;
	display: flex;
	flex-direction: column;
	gap: 2px;
	margin: 0;
	font-family: var(--font-mono);
	font-size: 11px;
	line-height: 1.5;
	letter-spacing: 0.08em;
	text-transform: uppercase;
	color: var(--faint);
}
.public-meta-date { color: var(--muted); }
.public-copy h2 { grid-column: 2; margin: 38px 0 10px; font-size: 17px; line-height: 1.3; font-weight: 600; letter-spacing: -0.02em; }
.public-copy p { grid-column: 2; margin: 0 0 16px; max-width: 72ch; color: var(--muted); font-size: 15px; line-height: 1.75; }
.public-copy ul { grid-column: 2; margin: 0 0 18px; padding-left: 20px; max-width: 72ch; }
.public-copy li { margin-bottom: 8px; color: var(--muted); font-size: 15px; line-height: 1.7; }
.public-copy strong { color: var(--ink); font-weight: 600; }
.public-copy em { color: var(--ink); font-style: italic; }
.public-copy a { color: var(--ink); text-decoration: underline; text-decoration-color: currentColor; text-underline-offset: 3px; transition: color 140ms ease-out; }
.public-copy code { padding: 1px 5px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel-raised); color: var(--muted); font-size: 11px; }
.public-foot { border-top: 1px solid var(--line); }
.public-foot-inner {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 20px;
	width: 100%;
	max-width: 1280px;
	margin: 0 auto;
	padding: 28px 32px 40px;
	font-family: var(--font-mono);
	font-size: 12.5px;
	color: var(--faint);
}
.public-foot-inner p { margin: 0; }
.public-foot-inner nav { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 24px; }
.public-foot-inner a { display: inline-flex; align-items: center; min-height: 24px; color: var(--muted); transition: color 140ms ease-out; }

/* --------------------------------------------------------------------------
 * Responsive
 * ----------------------------------------------------------------------- */

@media (max-width: 1040px) {
	.split, .grid-3 { grid-template-columns: 1fr; }
	.grid-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 860px) {
	.site-head-inner { gap: 16px; padding: 0 20px; }
	.site-tabs { padding: 0 20px; }
	.content { padding: 22px 20px 64px; }
	.masthead, .page-header { align-items: flex-start; flex-direction: column; }
	.masthead-actions, .page-actions { width: 100%; }
}

@media (max-width: 720px) {
	.site-email { display: none; }
	.server-meta { display: none; }
}

@media (max-width: 640px) {
	.site-head-inner { gap: 10px; height: 56px; padding: 0 20px; }
	.site-nav-link { padding: 0 8px; }
	.site-tabs { padding: 0; }
	.tabs { padding: 0 20px; scroll-padding-inline: 20px; mask-image: linear-gradient(to right, transparent, #000 20px, #000 calc(100% - 40px), transparent); }
	.tabs-list { gap: 20px; width: max-content; padding-right: 20px; }
	.tabs-tab { font-size: 13px; }
	.has-tabs .brand-word, .head-links { display: none; }
	.menu-narrow { display: flex; }
	.grid-2, .form-grid.two, .type-grid { grid-template-columns: 1fr; }
	.search-form { flex: 1 1 100%; }
	.search-form .input { width: 100%; }
	.row-meta { display: none; }
	.stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.content { padding: 20px 20px 56px; }
	.row { align-items: flex-start; }
	.row-actions { flex-wrap: wrap; justify-content: flex-end; }
	.row-link { align-items: center; }
	.conn-hero-top { align-items: flex-start; flex-wrap: wrap; }
	.conn-hero-actions { width: 100%; }
	.conn-note-form { flex-wrap: wrap; max-width: none; }
	.conn-note-form .input { flex: 1 1 180px; }
	.stats-3 .stat { padding: 11px 12px; }
	.stats-3 .stat-label { overflow: hidden; letter-spacing: 0.04em; text-overflow: ellipsis; white-space: nowrap; }
	.mapping-top { flex-wrap: wrap; }
	.mapping-control { width: 100%; }
	.public-head-inner { height: 56px; padding: 0 20px; }
	.public-main { padding: 48px 20px 72px; }
	.public-main.narrow { padding: 36px 16px 56px; }
	.public-copy { display: block; }
	.public-eyebrow { margin-bottom: 16px; }
	.public-copy > .public-meta { flex-direction: row; flex-wrap: wrap; gap: 2px 8px; margin-top: 12px; }
	.public-foot-inner { flex-direction: column-reverse; align-items: center; gap: 20px; padding: 40px 20px; text-align: center; }
	.public-foot-inner nav { gap: 12px 24px; justify-content: center; }
}

@media (max-width: 480px) {
	/* A linked row keeps its marks inline; only rows with controls wrap them below. */
	.row:not(.row-link):has(.row-actions) { flex-wrap: wrap; }
	.row:not(.row-link) .row-actions { width: 100%; justify-content: flex-start; padding-left: 42px; }
}

@media (pointer: coarse) {
	:root { --tabs-height: 44px; }
	/* 16px text keeps iOS from zooming the page when a field takes focus. */
	.input, .select, .textarea, .textarea.code, .combobox-trigger { font-size: 16px; }
	.input, .select, .combobox-trigger { height: 44px; }
	.combobox-option { min-height: 44px; font-size: 14px; }
	.textarea { min-height: 96px; padding: 10px 12px; }
	.btn { min-height: 44px; height: 44px; }
	.btn-sm { min-height: 44px; height: 44px; padding: 0 12px; font-size: 12px; }
	.btn-icon { width: 44px; min-width: 44px; height: 44px; }
	.brand { min-height: 44px; }
	.site-nav-link, .head-link { height: 44px; }
	.head-link { width: 44px; }
	.user-trigger { height: 44px; }
	.user-menu-item { height: 44px; }
	.page-back, .btn-link, .crumb-server, .auth-change, .auth-foot a, .public-foot-inner a { min-height: 44px; }
	.btn-link, .auth-foot a, .public-foot-inner a { min-width: 44px; }
	.tabs-list { height: 44px; }
	.tabs-tab { min-height: 44px; }
	.disclosure > summary { min-height: 44px; }
	.check { min-width: 44px; min-height: 44px; font-size: 13px; }
	.check input { width: 20px; height: 20px; }
	.switch::before { inset: -14px -7px; }
}

@media (prefers-reduced-motion: reduce) {
	.page-enter { animation: none; }
	.btn, .site-nav-link, .tabs-tab, .row-link, .disclosure > summary svg, .row-arrow, .skip-link, .user-chevron { transition: none; }
	.btn:active { transform: none; }
}

/* Hover styling is a pointer affordance, never a state that sticks on touch. */
@media (hover: hover) {
	.site-nav-link:hover { background: var(--panel); color: var(--ink); }
	.head-link:hover { background: var(--panel); color: var(--ink); }
	.user-trigger:hover { background: var(--panel); }
	.user-menu-item:hover { background: var(--panel-raised); color: var(--ink); }
	.page-back:hover { color: var(--ink); }
	.crumb-server:hover .server-name { color: var(--muted); }
	.server-name:hover { color: var(--muted); }
	.tabs-tab:hover { color: var(--ink); }
	.row:hover { background: rgba(255, 255, 255, 0.025); }
	.row-link:hover .row-arrow { opacity: 1; transform: translateX(2px); color: var(--ink); }
	.row-link:hover .row-title { color: var(--ink); }
	.role-link:hover { color: var(--ink); text-decoration-color: var(--ink); }
	.btn-primary:hover:not(:disabled):not([aria-disabled="true"]) { background: #e3e3dd; }
	.btn-outline:hover:not(:disabled):not([aria-disabled="true"]) { border-color: var(--control-line-strong); background: var(--panel-raised); }
	.btn-ghost:hover:not(:disabled):not([aria-disabled="true"]) { background: var(--panel-raised); color: var(--ink); }
	.btn-danger:hover:not(:disabled):not([aria-disabled="true"]) { background: rgba(240, 131, 123, 0.14); }
	.btn-link:hover { color: var(--ink); }
	.btn-link.danger:hover { color: #ffb3ad; }
	.input:hover, .select:hover, .textarea:hover, .combobox-trigger:hover:not(:disabled) { border-color: var(--control-line-strong); }
	.combobox-option:hover { background: var(--panel-raised); color: var(--ink); }
	.alert a:hover { color: var(--ink); }
	.disclosure > summary:hover { color: var(--ink); }
	.type-card:hover { border-color: var(--control-line); background: var(--panel-raised); }
	.auth-change:hover { color: var(--brand); text-decoration-color: currentColor; }
	.auth-foot a:hover { color: var(--ink); }
	.public-copy a:hover { color: var(--brand); text-decoration-color: currentColor; }
	.public-foot-inner a:hover { color: var(--ink); }
}
/* High-contrast mode replaces custom colours; keep focus and switch state visible. */
@media (forced-colors: active) {
	:focus-visible { outline: 2px solid CanvasText; outline-offset: 2px; }
	.input:focus-visible, .select:focus-visible, .textarea:focus-visible, .otp-input:focus-visible, .combobox-trigger:focus-visible {
		outline: 2px solid CanvasText;
		outline-offset: 2px;
	}
	.switch[aria-checked="true"] { background: Highlight; }
	.switch::after { background: ButtonText; }
}
`;
