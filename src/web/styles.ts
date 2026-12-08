/**
 * Console design tokens and component styles.
 *
 * The console is one quiet, compact surface: a dark app frame, hairline
 * panels, near-white primary actions, and colour only where it carries
 * meaning (status, focus, links). It is inlined into every page by `page()`,
 * so the console stays a single Worker response with no client bundle.
 */
export const CONSOLE_CSS = `
:root {
	color-scheme: dark;
	--canvas: #08080a;
	--shell: #0b0b0d;
	--page: #0d0d10;
	--panel: #141417;
	--panel-raised: #19191d;
	--line: #232327;
	--line-strong: #34343a;
	--ink: #f3f3f4;
	--muted: #a4a4ab;
	--faint: #74747c;
	--accent: #f2f2f0;
	--accent-ink: #09090b;
	--ring: #c4bff7;
	--success: #5ed3a2;
	--success-bg: rgba(94, 211, 162, 0.08);
	--warning: #e2b35f;
	--warning-bg: rgba(226, 179, 95, 0.08);
	--danger: #f0837b;
	--danger-bg: rgba(240, 131, 123, 0.08);
	--info: #8bb4ff;
	--info-bg: rgba(139, 180, 255, 0.08);
	--radius: 8px;
	--radius-lg: 12px;
	--shadow: 0 1px 2px rgba(0, 0, 0, 0.35), 0 0 0 1px rgba(255, 255, 255, 0.015);
	--font-sans: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
	--font-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace;
}

* { box-sizing: border-box; }
html { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility; }
body {
	margin: 0;
	background: var(--canvas);
	color: var(--ink);
	font: 13px/1.55 var(--font-sans);
	letter-spacing: -0.005em;
}
a { color: inherit; text-decoration: none; }
button, input, select, textarea { font: inherit; color: inherit; }
button { cursor: pointer; }
img { display: block; max-width: 100%; }
::selection { background: rgba(242, 242, 240, 0.2); }
:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }

/* --------------------------------------------------------------------------
 * Utilities
 * ----------------------------------------------------------------------- */

.truncate { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
	left: 12px;
	top: 12px;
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
.brand-word { font-size: 15px; font-weight: 600; letter-spacing: -0.035em; }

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
	gap: 22px;
	width: 100%;
	max-width: 1200px;
	height: 52px;
	margin: 0 auto;
	padding: 0 28px;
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
.site-nav-link:hover { background: var(--panel); color: var(--ink); }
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
.head-link:hover { background: var(--panel); color: var(--ink); }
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
.user-trigger:hover, .user-menu[open] .user-trigger { background: var(--panel); }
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
.user-menu-item:hover { background: var(--panel-raised); color: var(--ink); }
.user-menu-item svg { width: 14px; height: 14px; }

/* --------------------------------------------------------------------------
 * Server header and section tabs
 * ----------------------------------------------------------------------- */

.server-head { border-bottom: 1px solid var(--line); background: var(--page); }
.server-head-inner {
	width: 100%;
	max-width: 1200px;
	margin: 0 auto;
	padding: 18px 28px 0;
}
.server-back {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	height: 22px;
	margin-bottom: 9px;
	color: var(--muted);
	font-size: 11.5px;
	font-weight: 500;
	transition: color 140ms ease-out;
}
.server-back:hover { color: var(--ink); }
.server-back svg { width: 13px; height: 13px; }
.server-title-row { display: flex; align-items: center; gap: 12px; min-width: 0; }
.server-avatar {
	display: grid;
	place-items: center;
	width: 34px;
	height: 34px;
	flex: none;
	border: 1px solid var(--line-strong);
	border-radius: 9px;
	background: var(--panel-raised);
	color: var(--muted);
	font-size: 12px;
	font-weight: 600;
}
.server-identity { flex: 1; min-width: 0; }
.server-name {
	display: block;
	max-width: 100%;
	font-size: 15px;
	font-weight: 600;
	letter-spacing: -0.02em;
	transition: color 140ms ease-out;
}
.server-name:hover { color: var(--muted); }
.server-meta { margin-top: 2px; font-size: 10.5px; color: var(--faint); }
.server-tabs {
	display: flex;
	align-items: stretch;
	gap: 2px;
	margin-top: 12px;
	overflow-x: auto;
	scrollbar-width: none;
}
.server-tabs::-webkit-scrollbar { display: none; }
.server-tab {
	position: relative;
	display: inline-flex;
	align-items: center;
	height: 38px;
	padding: 0 10px;
	color: var(--muted);
	font-size: 12px;
	font-weight: 500;
	white-space: nowrap;
	transition: color 140ms ease-out;
}
.server-tab:hover { color: var(--ink); }
.server-tab[aria-current="page"] { color: var(--ink); }
.server-tab[aria-current="page"]::after {
	content: "";
	position: absolute;
	left: 9px;
	right: 9px;
	bottom: -1px;
	height: 2px;
	border-radius: 2px 2px 0 0;
	background: var(--accent);
}

/* --------------------------------------------------------------------------
 * Content
 * ----------------------------------------------------------------------- */

.content { width: 100%; max-width: 1200px; margin: 0 auto; padding: 28px 28px 80px; }
.page-enter { animation: page-in 240ms cubic-bezier(0.23, 1, 0.32, 1) both; }
@keyframes page-in {
	from { opacity: 0; transform: translateY(4px); }
	to { opacity: 1; transform: none; }
}

/* --------------------------------------------------------------------------
 * Masthead
 * ----------------------------------------------------------------------- */

.masthead {
	display: flex;
	align-items: flex-end;
	justify-content: space-between;
	gap: 18px;
	padding-bottom: 20px;
	border-bottom: 1px solid var(--line);
}
.masthead-main { min-width: 0; }
.eyebrow {
	font-size: 10.5px;
	line-height: 1.2;
	font-weight: 600;
	letter-spacing: 0.09em;
	text-transform: uppercase;
	color: var(--faint);
}
.masthead h1 {
	margin: 7px 0 0;
	font-size: 22px;
	line-height: 1.15;
	font-weight: 600;
	letter-spacing: -0.035em;
	text-wrap: balance;
	overflow-wrap: anywhere;
}
.masthead .lede { margin: 7px 0 0; max-width: 66ch; font-size: 12.5px; line-height: 1.6; color: var(--muted); }
.masthead-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: none; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 10px; }

/* --------------------------------------------------------------------------
 * Panels, rows and stats
 * ----------------------------------------------------------------------- */

.panel {
	border: 1px solid var(--line);
	border-radius: var(--radius-lg);
	background: var(--panel);
	box-shadow: var(--shadow);
	overflow: hidden;
}
.panel[id] { scroll-margin-top: 66px; }
.panel-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 14px;
	padding: 14px 16px;
	border-bottom: 1px solid var(--line);
}
.panel-head:last-child { border-bottom: 0; }
.panel-title { font-size: 12.5px; font-weight: 600; letter-spacing: -0.01em; }
.panel-desc { margin-top: 3px; max-width: 62ch; font-size: 11.5px; line-height: 1.55; color: var(--muted); }
.panel-action { flex: none; display: flex; align-items: center; gap: 6px; }
.panel-body { padding: 16px; }
.panel-body.flush { padding: 0; }
.panel-foot {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	gap: 8px;
	padding: 12px 16px;
	border-top: 1px solid var(--line);
	background: rgba(255, 255, 255, 0.008);
}
.panel-foot.between { justify-content: space-between; }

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
.row:hover { background: rgba(255, 255, 255, 0.012); }
.row-main { display: block; flex: 1; min-width: 0; }
.row-title { display: flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 500; min-width: 0; }
.row-title .truncate { flex: 0 1 auto; max-width: 100%; }
.row-sub { display: block; margin-top: 2px; font-size: 11px; line-height: 1.45; color: var(--muted); overflow-wrap: anywhere; }
.row-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.row-link { transition: background-color 140ms ease-out; }
.row-arrow {
	width: 16px;
	height: 16px;
	flex: none;
	color: var(--faint);
	opacity: 0.35;
	transition: opacity 140ms ease-out, transform 140ms ease-out, color 140ms ease-out;
}
.row-link:hover .row-arrow { opacity: 1; transform: translateX(2px); color: var(--ink); }
.row-link:hover .row-title { color: var(--ink); }
.row-empty { padding: 0; }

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
.mark-discord { color: #93a6ff; border-color: rgba(147, 166, 255, 0.2); background: rgba(147, 166, 255, 0.07); }
.mark-imessage { color: #6ee7a8; border-color: rgba(110, 231, 168, 0.2); background: rgba(110, 231, 168, 0.07); }
.mark-mcp { color: #d8c7ff; border-color: rgba(216, 199, 255, 0.2); background: rgba(216, 199, 255, 0.07); }
.mark-model { color: #d8c7ff; border-color: rgba(216, 199, 255, 0.2); background: rgba(216, 199, 255, 0.07); }

/* --------------------------------------------------------------------------
 * Badges
 * ----------------------------------------------------------------------- */

.badge {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	height: 19px;
	padding: 0 6px;
	border: 1px solid var(--line);
	border-radius: 5px;
	background: var(--panel-raised);
	color: var(--muted);
	font-size: 10.5px;
	font-weight: 500;
	line-height: 1;
	letter-spacing: 0;
	white-space: nowrap;
}
.badge .dot { width: 5px; height: 5px; flex: none; border-radius: 50%; background: currentColor; }
.badge-ok { color: var(--success); border-color: rgba(94, 211, 162, 0.22); background: var(--success-bg); }
.badge-warn { color: var(--warning); border-color: rgba(226, 179, 95, 0.22); background: var(--warning-bg); }
.badge-danger { color: var(--danger); border-color: rgba(240, 131, 123, 0.22); background: var(--danger-bg); }
.badge-info { color: var(--info); border-color: rgba(139, 180, 255, 0.22); background: var(--info-bg); }
.badge-solid { color: var(--accent-ink); border-color: transparent; background: var(--accent); }

/* --------------------------------------------------------------------------
 * Buttons
 * ----------------------------------------------------------------------- */

.btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	height: 32px;
	padding: 0 12px;
	border: 1px solid transparent;
	border-radius: 7px;
	font-size: 12px;
	font-weight: 600;
	line-height: 1;
	letter-spacing: -0.005em;
	white-space: nowrap;
	transition: background-color 140ms ease-out, border-color 140ms ease-out, color 140ms ease-out, transform 110ms ease-out, opacity 140ms ease-out;
}
.btn svg { width: 14px; height: 14px; flex: none; }
.btn:active { transform: scale(0.985); }
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-primary { background: var(--accent); color: var(--accent-ink); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3); }
.btn-primary:hover:not(:disabled) { background: #dcdcd8; }
.btn-outline { border-color: var(--line-strong); background: var(--panel); color: var(--ink); }
.btn-outline:hover:not(:disabled) { border-color: #4b4b54; background: var(--panel-raised); }
.btn-ghost { background: transparent; color: var(--muted); }
.btn-ghost:hover:not(:disabled) { background: var(--panel-raised); color: var(--ink); }
.btn-danger { border-color: rgba(240, 131, 123, 0.22); background: var(--danger-bg); color: var(--danger); }
.btn-danger:hover:not(:disabled) { background: rgba(240, 131, 123, 0.14); }
.btn-sm { height: 28px; padding: 0 9px; border-radius: 6px; font-size: 11.5px; }
.btn-sm svg { width: 13px; height: 13px; }
.btn-icon { width: 28px; height: 28px; padding: 0; }
.btn-block { width: 100%; }
.btn-link {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	padding: 0;
	border: 0;
	background: none;
	color: var(--muted);
	font-size: 11.5px;
	font-weight: 500;
	transition: color 140ms ease-out;
}
.btn-link:hover { color: var(--ink); }
.btn-link svg { width: 13px; height: 13px; }
.btn-link.danger { color: var(--danger); }
.btn-link.danger:hover { color: #ffb3ad; }

/* --------------------------------------------------------------------------
 * Forms
 * ----------------------------------------------------------------------- */

.form-grid { display: grid; gap: 12px; }
.form-grid.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.field { display: grid; gap: 6px; min-width: 0; }
.field-narrow { max-width: 320px; }
.label { font-size: 11.5px; font-weight: 500; line-height: 1.3; color: var(--ink); }
.hint { font-size: 11px; line-height: 1.5; color: var(--faint); }
.input, .select, .textarea {
	width: 100%;
	border: 1px solid var(--line-strong);
	border-radius: 7px;
	background: #0f0f12;
	color: var(--ink);
	outline: none;
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.015);
	transition: border-color 140ms ease-out, box-shadow 140ms ease-out;
}
.input, .select { height: 33px; padding: 0 10px; font-size: 12px; }
.select {
	appearance: none;
	padding-right: 30px;
	background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2374747c' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
	background-repeat: no-repeat;
	background-position: right 9px center;
	background-size: 12px;
}
.textarea { min-height: 110px; padding: 9px 10px; font-size: 11.5px; line-height: 1.6; resize: vertical; }
.textarea.code { font-family: var(--font-mono); font-size: 11px; }
.config-editor { min-height: 420px; line-height: 1.7; tab-size: 2; }
.input::placeholder, .textarea::placeholder { color: #5f5f67; }
.input:hover, .select:hover, .textarea:hover { border-color: #414149; }
.input:focus-visible, .select:focus-visible, .textarea:focus-visible {
	border-color: var(--ring);
	box-shadow: 0 0 0 3px rgba(196, 191, 247, 0.14);
	outline: none;
}
.input:disabled, .select:disabled, .textarea:disabled { opacity: 0.5; cursor: not-allowed; }
.check { display: flex; align-items: flex-start; gap: 8px; font-size: 12px; color: var(--muted); cursor: pointer; }
.check input { width: 14px; height: 14px; margin: 2px 0 0; flex: none; accent-color: var(--accent); }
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
.alert a { color: inherit; text-decoration: underline; text-decoration-color: rgba(255, 255, 255, 0.25); text-underline-offset: 2px; }
.alert a:hover { color: var(--ink); }
.alert-ok { color: #9ae6c4; border-color: rgba(94, 211, 162, 0.25); background: var(--success-bg); }
.alert-error { color: #f4b4af; border-color: rgba(240, 131, 123, 0.28); background: var(--danger-bg); }
.alert-warn { color: #f0cd8e; border-color: rgba(226, 179, 95, 0.25); background: var(--warning-bg); }
.alert-info { color: #b4ccff; border-color: rgba(139, 180, 255, 0.25); background: var(--info-bg); }

.empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 6px;
	padding: 30px 20px;
	border: 1px dashed var(--line-strong);
	border-radius: 10px;
	background: rgba(255, 255, 255, 0.01);
	text-align: center;
}
.empty-icon {
	display: grid;
	place-items: center;
	width: 34px;
	height: 34px;
	margin-bottom: 3px;
	border: 1px solid var(--line);
	border-radius: 9px;
	background: var(--panel);
	color: var(--muted);
}
.empty-icon svg { width: 16px; height: 16px; }
.empty-title { font-size: 12.5px; font-weight: 600; }
.empty-desc { max-width: 40ch; font-size: 11.5px; line-height: 1.55; color: var(--muted); }
.empty-action { margin-top: 5px; }

.disclosure { border: 1px solid var(--line); border-radius: 9px; background: rgba(255, 255, 255, 0.012); }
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
.disclosure > summary:hover { color: var(--ink); }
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
	background: #101013;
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
	background: #0f0f12;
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
	background: #0f0f12;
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
.type-card:hover { border-color: var(--line-strong); background: var(--panel-raised); }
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
 * ----------------------------------------------------------------------- */

.auth-body {
	min-height: 100dvh;
	display: flex;
	flex-direction: column;
	background:
		radial-gradient(54rem 28rem at 50% -10rem, rgba(255, 255, 255, 0.055), transparent 70%),
		var(--canvas);
	padding-top: env(safe-area-inset-top);
	padding-bottom: env(safe-area-inset-bottom);
	padding-left: env(safe-area-inset-left);
	padding-right: env(safe-area-inset-right);
}
.auth-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 20px 24px; }
.auth-head .brand { padding: 0; }
.auth-links { display: flex; align-items: center; gap: 16px; font-size: 11.5px; color: var(--faint); }
.auth-links a:hover { color: var(--ink); }
.auth-main { flex: 1; display: grid; place-items: center; padding: 32px 20px 64px; }
.auth-card {
	width: 100%;
	max-width: 400px;
	padding: 26px;
	border: 1px solid var(--line);
	border-radius: 14px;
	background: var(--panel);
	box-shadow: var(--shadow);
}
.auth-mark {
	width: 50px;
	height: 50px;
	margin-bottom: 16px;
	border-radius: 12px;
	box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08);
}
.auth-card h1 { margin: 0; font-size: 20px; line-height: 1.2; font-weight: 600; letter-spacing: -0.03em; }
.auth-card .lede { margin: 6px 0 0; font-size: 12px; line-height: 1.6; color: var(--muted); }
.auth-card .form-grid { margin-top: 18px; }
.auth-card .alert { margin-top: 14px; }
.auth-foot {
	display: flex;
	justify-content: center;
	gap: 16px;
	padding: 0 20px 28px;
	font-size: 11px;
	color: var(--faint);
}
.auth-foot a:hover { color: var(--ink); }

/* --------------------------------------------------------------------------
 * Public pages (legal, MCP status)
 * ----------------------------------------------------------------------- */

.public-body {
	min-height: 100dvh;
	display: flex;
	flex-direction: column;
	background: var(--canvas);
	padding-top: env(safe-area-inset-top);
	padding-bottom: env(safe-area-inset-bottom);
	padding-left: env(safe-area-inset-left);
	padding-right: env(safe-area-inset-right);
}
.public-head {
	position: sticky;
	top: 0;
	z-index: 20;
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 18px;
	padding: 14px 24px;
	border-bottom: 1px solid var(--line);
	background: var(--shell);
	background: color-mix(in srgb, var(--shell) 92%, transparent);
	backdrop-filter: blur(10px);
}
.public-head .brand { padding: 0; }
.public-nav { display: flex; align-items: center; gap: 16px; font-size: 11.5px; color: var(--faint); }
.public-nav a { transition: color 140ms ease-out; }
.public-nav a:hover { color: var(--ink); }
.public-main { flex: 1; width: 100%; max-width: 760px; margin: 0 auto; padding: 54px 24px 80px; }
.public-main.narrow { display: grid; place-items: center; max-width: 480px; }
.public-copy h1 { margin: 0; font-size: clamp(2rem, 5vw, 2.75rem); line-height: 1.05; font-weight: 600; letter-spacing: -0.045em; text-wrap: balance; }
.public-copy .updated { margin: 10px 0 36px; color: var(--faint); font-size: 11.5px; }
.public-copy h2 { margin: 34px 0 10px; font-size: 15px; line-height: 1.3; font-weight: 600; letter-spacing: -0.015em; }
.public-copy p { margin: 0 0 14px; color: var(--muted); font-size: 13.5px; line-height: 1.75; }
.public-copy ul { margin: 0 0 16px; padding-left: 20px; }
.public-copy li { margin-bottom: 7px; color: var(--muted); font-size: 13.5px; line-height: 1.7; }
.public-copy strong { color: var(--ink); font-weight: 600; }
.public-copy em { color: var(--ink); font-style: italic; }
.public-copy a { color: var(--ink); text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; }
.public-copy a:hover { text-decoration-color: var(--ink); }
.public-copy code { padding: 1px 5px; border: 1px solid var(--line); border-radius: 4px; background: #101013; color: var(--muted); font-size: 11px; }
.public-foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
	width: 100%;
	max-width: 760px;
	margin: 0 auto;
	padding: 22px 24px 36px;
	border-top: 1px solid var(--line);
	color: var(--faint);
	font-size: 11px;
}
.public-foot a { color: var(--muted); }
.public-foot a:hover { color: var(--ink); }

/* --------------------------------------------------------------------------
 * Responsive
 * ----------------------------------------------------------------------- */

@media (max-width: 1040px) {
	.split, .grid-3 { grid-template-columns: 1fr; }
	.grid-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 860px) {
	.site-head-inner { gap: 16px; padding: 0 20px; }
	.server-head-inner { padding: 16px 20px 0; }
	.content { padding: 22px 20px 64px; }
	.masthead { align-items: flex-start; flex-direction: column; }
	.masthead-actions { width: 100%; }
}

@media (max-width: 720px) {
	.site-email { display: none; }
	.server-avatar { width: 30px; height: 30px; }
	.server-name { font-size: 14px; }
	.server-tabs {
		flex-wrap: wrap;
		gap: 4px 2px;
		margin-top: 10px;
		padding-bottom: 10px;
		overflow: visible;
	}
	.server-tab { height: 30px; padding: 0 9px; border-radius: 7px; }
	.server-tab[aria-current="page"] { background: #1d1d21; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.035); }
	.server-tab[aria-current="page"]::after { display: none; }
}

@media (max-width: 640px) {
	.site-head-inner { gap: 10px; padding: 0 14px; }
	.site-nav-link { padding: 0 8px; }
	.server-head-inner { padding: 14px 14px 0; }
	.grid-2, .form-grid.two, .type-grid { grid-template-columns: 1fr; }
	.stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.content { padding: 20px 14px 56px; }
	.row { align-items: flex-start; }
	.row-actions { flex-wrap: wrap; justify-content: flex-end; }
	.mapping-top { flex-wrap: wrap; }
	.mapping-control { width: 100%; }
	.auth-head { padding: 16px; }
	.auth-links .hide-sm { display: none; }
	.public-head { flex-wrap: wrap; padding: 12px 16px; }
	.public-nav { gap: 12px; }
	.public-main { padding: 36px 16px 56px; }
	.public-foot { flex-direction: column; align-items: flex-start; gap: 8px; padding: 20px 16px 32px; }
}

@media (max-width: 480px) {
	.row:has(.row-actions) { flex-wrap: wrap; }
	.row-actions { width: 100%; justify-content: flex-start; padding-left: 42px; }
}

@media (pointer: coarse) {
	.site-nav-link { height: 36px; }
	.head-link, .user-trigger { height: 36px; }
}

@media (prefers-reduced-motion: reduce) {
	.page-enter { animation: none; }
	.btn, .site-nav-link, .server-tab, .row-link, .disclosure > summary svg, .row-arrow { transition: none; }
	.btn:active { transform: none; }
}
`;
