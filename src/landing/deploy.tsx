import { createEffect, createSignal, For, Match, Show, Switch, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";

import { BOT_PERMISSIONS } from "../public";
import { DEPLOY } from "./content";
import { Icon } from "./icons";
import { BUTTON } from "./parts";

/**
 * The self-hosting guide, as a modal on the landing page.
 *
 * Everything it collects stays in this tab: there is no endpoint behind it,
 * because a bot token or an encryption key must never reach the hosted
 * deployment. It exists to make the Cloudflare setup page a matter of copying
 * three values, and to turn the address Cloudflare gives you into the two
 * Discord URLs the deployment needs.
 */

const APPLICATIONS = "https://discord.com/developers/applications";
const NEW_APPLICATION = `${APPLICATIONS}?new_application=true`;
const EMAIL_DOCS = "https://developers.cloudflare.com/email-service/configuration/domains/";
const EMAIL_SENDING = "https://dash.cloudflare.com/?to=/:account/email-service/sending";
const WORKERS_DASHBOARD = "https://dash.cloudflare.com/?to=/:account/workers-and-pages";

const STEPS = ["Keys", "Discord", "Deploy", "Finish"] as const;

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Public values, kept between visits so a returning deployment is one step away. */
const PUBLIC_STATE_KEY = "eryn:deploy-guide";
const PROBE_INTERVAL_MS = 3_000;
const PROBE_LIMIT = 120;

interface PublicState {
	readonly deployment: string;
	readonly applicationId: string;
}

function readPublicState(): PublicState | undefined {
	try {
		const raw = localStorage.getItem(PUBLIC_STATE_KEY);

		if (!raw) return undefined;
		const parsed = JSON.parse(raw) as { deployment?: unknown; applicationId?: unknown };

		return {
			deployment: typeof parsed.deployment === "string" ? parsed.deployment : "",
			applicationId: typeof parsed.applicationId === "string" ? parsed.applicationId : "",
		};
	} catch {
		return undefined;
	}
}

interface Probe {
	readonly state: "idle" | "checking" | "waiting" | "live" | "timeout";
	readonly attempts: number;
	/** Whether the deployment has a Discord token; undefined until it answers. */
	readonly discord?: boolean;
}

/** Read once, before the first render, so hydration sees the same values. */
const restored = typeof window === "undefined" ? undefined : readPublicState();

/**
 * Page-wide state, because the button that opens the guide and the guide
 * itself sit in different parts of the page. Nothing is computed during SSR;
 * the key is generated on the first click, in the browser.
 */
const [open, setOpen] = createSignal(false);
const [step, setStep] = createSignal(1);
const [encryptionKey, setEncryptionKey] = createSignal("");
const [adminEmail, setAdminEmail] = createSignal("");
const [adminError, setAdminError] = createSignal(false);
const [botToken, setBotToken] = createSignal("");
const [clientSecret, setClientSecret] = createSignal("");
const [applicationId, setApplicationId] = createSignal(restored?.applicationId ?? "");
const [deployment, setDeployment] = createSignal(restored?.deployment ?? "");
const [autoApplicationId, setAutoApplicationId] = createSignal(false);
const [revealed, setRevealed] = createSignal(false);
const [copied, setCopied] = createSignal<string | undefined>();
const [copyFailed, setCopyFailed] = createSignal(false);
const [probe, setProbe] = createSignal<Probe>({ state: "idle", attempts: 0 });
const [probeOrigin, setProbeOrigin] = createSignal<string | undefined>();
const [retry, setRetry] = createSignal(0);

/** 32 random bytes, base64url without padding: the key Eryn seals storage with. */
function newEncryptionKey(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	let binary = "";

	for (const byte of bytes) binary += String.fromCharCode(byte);

	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function openGuide(): void {
	if (!encryptionKey()) setEncryptionKey(newEncryptionKey());

	setOpen(true);

	if (typeof window !== "undefined" && window.location.hash !== "#deploy") {
		history.replaceState(null, "", "#deploy");
	}
}

function closeGuide(): void {
	setOpen(false);
	// Closing puts the secrets away again; the key and entered values stay in
	// memory so an accidental close does not lose work.
	setRevealed(false);
	setCopied(undefined);
	setCopyFailed(false);
	setAdminError(false);

	if (typeof window !== "undefined" && window.location.hash === "#deploy") {
		history.replaceState(null, "", window.location.pathname + window.location.search);
	}
}

async function copy(label: string, value: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(value);
		setCopyFailed(false);
		setCopied(label);
		window.setTimeout(() => setCopied((current) => (current === label ? undefined : current)), 1600);
	} catch {
		setCopied(undefined);
		setCopyFailed(true);
	}
}

function isLoopbackHost(hostname: string): boolean {
	return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/**
 * The deployment's origin, from whatever the person pasted.
 *
 * A Cloudflare deployment is always HTTPS, so an explicit http address is
 * upgraded for anything but a local test host. Otherwise the hosted page could
 * not fetch it: browsers block mixed content.
 */
function deploymentOrigin(): string | undefined {
	const raw = deployment().trim();

	if (!raw) return undefined;

	try {
		const url = new URL(raw.includes("://") ? raw : `https://${raw}`);

		if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;

		if (url.protocol === "http:" && !isLoopbackHost(url.hostname)) return `https://${url.host}`;

		return url.origin;
	} catch {
		return undefined;
	}
}

function discordAppLink(section: string): string {
	const id = applicationId().trim();

	return id ? `${APPLICATIONS}/${encodeURIComponent(id)}/${section}` : APPLICATIONS;
}

/** Discord's own flow to add this bot to a guild, with the permissions it needs. */
function installUrl(): string | undefined {
	const id = applicationId().trim();

	if (!/^\d{5,25}$/.test(id)) return undefined;

	const params = new URLSearchParams({
		client_id: id,
		scope: "bot applications.commands",
		permissions: BOT_PERMISSIONS.toString(),
	});

	return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

/**
 * A bot token starts with the base64 of the bot's user id, which is the
 * application id. Reading it here saves copying the id from another page, and
 * the id is public, so nothing secret is extracted.
 */
function applicationIdFromToken(token: string): string | undefined {
	const parts = token.trim().replace(/^Bot\s+/i, "").split(".");

	// Only a token with three segments is complete; a partial paste must not
	// produce a plausible-looking id.
	if (parts.length < 3 || !parts[0]) return undefined;

	try {
		const base64 = parts[0].replaceAll("-", "+").replaceAll("_", "/");
		const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
		const decoded = atob(padded);

		return /^\d{10,25}$/.test(decoded) ? decoded : undefined;
	} catch {
		return undefined;
	}
}

function onBotToken(value: string): void {
	setBotToken(value);
	const derived = applicationIdFromToken(value);

	if (derived) {
		setApplicationId(derived);
		setAutoApplicationId(true);
	} else if (autoApplicationId()) {
		setApplicationId("");
		setAutoApplicationId(false);
	}
}

function onApplicationId(value: string): void {
	setApplicationId(value);
	setAutoApplicationId(false);
}

function onAdminEmail(value: string): void {
	setAdminEmail(value);
	if (adminError()) setAdminError(false);
}

function adminEmailValid(): boolean {
	return EMAIL_PATTERN.test(adminEmail().trim());
}

function nextStep(): void {
	if (step() === 1 && !adminEmailValid()) {
		setAdminError(true);

		return;
	}

	setStep((current) => Math.min(STEPS.length, current + 1));
}

function probeTitle(state: Probe): string {
	switch (state.state) {
		case "checking":
			return "Checking your deployment…";
		case "waiting":
			return "Waiting for Cloudflare…";
		case "live":
			return "Your deployment is live";
		case "timeout":
			return "No answer yet";
		default:
			return "Deployment status";
	}
}

function probeDetail(state: Probe): string {
	switch (state.state) {
		case "checking":
			return state.attempts <= 1 ? "Looking for Eryn…" : `Checking again (attempt ${state.attempts})…`;
		case "waiting":
			return "Cloudflare may still be building. We check every few seconds; the first build can take a few minutes.";
		case "live":
			return "Eryn answered its health check. Open it and sign in with an email code.";
		case "timeout":
			return "It still has not answered. Check the address, or see whether the Cloudflare build succeeded.";
		default:
			return "";
	}
}

function devVars(): string {
	const lines = [`ENCRYPTION_KEY=${encryptionKey()}`, `ADMIN_EMAIL=${adminEmail().trim()}`];

	if (botToken().trim()) lines.push(`DISCORD_BOT_TOKEN=${botToken().trim()}`);
	if (clientSecret().trim()) lines.push(`DISCORD_CLIENT_SECRET=${clientSecret().trim()}`);

	return lines.join("\n");
}

function mask(value: string): string {
	return "•".repeat(Math.min(value.length, 44));
}

/** A value with a copy button, masked until the person asks to see it. */
function Secret(props: { label: string; value: string; empty?: string; mask?: boolean }) {
	const shown = () =>
		props.value ? (props.mask === false || revealed() ? props.value : mask(props.value)) : (props.empty ?? "—");

	return (
		<div class="flex min-w-0 items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2.5">
			<span class="w-[11rem] shrink-0 font-mono text-[10.5px] uppercase tracking-[0.1em] text-faint">
				{props.label}
			</span>
			<code class={`min-w-0 flex-1 truncate font-mono text-[12px] ${props.value ? "text-ink" : "text-faint"}`}>
				{shown()}
			</code>
			<Show when={props.value}>
				<button
					class="flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink"
					onClick={() => void copy(props.label, props.value)}
					type="button"
				>
					<Icon class="size-3" name={copied() === props.label ? "check" : "copy"} />
					{copied() === props.label ? "Copied" : "Copy"}
				</button>
			</Show>
		</div>
	);
}

/** A labelled input. The Discord values are secrets, so they default to masked. */
function Field(props: {
	id: string;
	label: string;
	hint?: JSX.Element;
	value: string;
	placeholder?: string;
	secret?: boolean;
	optional?: boolean;
	type?: "text" | "email";
	autocomplete?: string;
	onInput: (value: string) => void;
}) {
	return (
		<div>
			<label class="mb-1.5 flex items-baseline justify-between gap-3" for={props.id}>
				<span class="text-[12.5px] font-medium text-ink">{props.label}</span>
				<Show when={props.optional !== false}>
					<span class="text-[11px] text-faint">Optional</span>
				</Show>
			</label>
			<input
				autocomplete={props.autocomplete ?? "off"}
				class="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-[12px] text-ink outline-none transition-colors placeholder:font-sans placeholder:text-faint hover:border-line-strong focus:border-line-strong"
				id={props.id}
				onInput={(event) => props.onInput(event.currentTarget.value)}
				placeholder={props.placeholder}
				spellcheck={false}
				type={props.secret && !revealed() ? "password" : (props.type ?? "text")}
				value={props.value}
			/>
			<Show when={props.hint}>
				<p class="mt-1.5 text-[11.5px] leading-[1.5] text-faint">{props.hint}</p>
			</Show>
		</div>
	);
}

function StepTitle(props: { children: JSX.Element }) {
	return <h3 class="text-[17px] font-semibold tracking-[-0.02em] text-ink">{props.children}</h3>;
}

function Note(props: { children: JSX.Element }) {
	return (
		<p class="flex gap-2 rounded-lg border border-line bg-page px-3 py-2.5 text-[12px] leading-[1.55] text-muted">
			<Icon class="mt-0.5 size-3.5 shrink-0 text-faint" name="info" />
			<span>{props.children}</span>
		</p>
	);
}

/** The mark beside the deployment status: a spinner, a tick, or a warning. */
function ProbeMark(props: { state: Probe["state"] }) {
	return (
		<Switch
			fallback={
				<span
					aria-hidden="true"
					class="size-3.5 flex-none animate-spin rounded-full border-2 border-line-strong border-t-ink"
				/>
			}
		>
			<Match when={props.state === "live"}>
				<span class="grid size-5 flex-none place-items-center rounded-full bg-success/15 text-success">
					<Icon class="size-3" name="check" />
				</span>
			</Match>
			<Match when={props.state === "timeout"}>
				<span class="grid size-5 flex-none place-items-center rounded-full bg-warning/15 text-warning">
					<Icon class="size-3" name="alert" />
				</span>
			</Match>
		</Switch>
	);
}

/** The trigger for the self-hosted card. It looks like the other links. */
export function DeployButton(props: { class: string; location: string; children: JSX.Element }) {
	return (
		<a
			class={`tap action-tap ${props.class}`}
			data-analytics="landing_deploy_clicked"
			data-location={props.location}
			href={DEPLOY}
			onClick={(event: MouseEvent) => {
				event.preventDefault();
				openGuide();
			}}
		>
			{props.children}
		</a>
	);
}

export function DeployGuide() {
	let dialog: HTMLDialogElement | undefined;
	let hashChecked = false;

	createEffect(
		() => open(),
		(isOpen) => {
			if (!dialog) return;

			if (isOpen && !dialog.open) dialog.showModal();
			else if (!isOpen && dialog.open) dialog.close();
		},
	);

	// `/#deploy` is the address linked from the repository, so a visitor lands
	// with the guide already open. The same fragment is the secondary link on
	// the self-hosted card, which changes the hash without leaving the page.
	createEffect(
		() => hashChecked,
		() => {
			if (hashChecked || typeof window === "undefined") return;

			hashChecked = true;

			if (window.location.hash === "#deploy") untrack(openGuide);

			const onHash = () => {
				if (window.location.hash === "#deploy") openGuide();
				else if (open()) closeGuide();
			};

			window.addEventListener("hashchange", onHash);

			return () => window.removeEventListener("hashchange", onHash);
		},
	);

	// The deployment address and the public application id are safe to keep.
	// The encryption key, bot token, and client secret deliberately never leave
	// this tab's memory.
	createEffect(
		() => ({ deployment: deployment(), applicationId: applicationId() }),
		(state) => {
			if (typeof window === "undefined") return;

			try {
				if (!state.deployment && !state.applicationId) localStorage.removeItem(PUBLIC_STATE_KEY);
				else localStorage.setItem(PUBLIC_STATE_KEY, JSON.stringify(state));
			} catch {
				// Private browsing can refuse storage; the guide still works.
			}
		},
	);

	// Wait for typing to stop before probing. Without this, every keystroke in
	// the address field that changes the origin would start a request to a host
	// that does not exist.
	createEffect(
		() => (open() && step() === 4 ? deploymentOrigin() : undefined),
		(origin) => {
			if (typeof window === "undefined") return;

			setProbeOrigin(undefined);
			setProbe({ state: "idle", attempts: 0 });

			if (!origin) return;

			const timer = window.setTimeout(() => setProbeOrigin(origin), 650);

			return () => window.clearTimeout(timer);
		},
	);

	// Poll the deployment while the final step is open. A probe is a plain
	// cross-origin GET, which is why /health allows the hosted origin and
	// loopback dev servers. The effect cleans up on close, step change, or a
	// different address.
	createEffect(
		() => ({
			origin: open() && step() === 4 ? probeOrigin() : undefined,
			retry: retry(),
		}),
		({ origin }) => {
			if (typeof window === "undefined") return;

			if (!origin) {
				setProbe({ state: "idle", attempts: 0 });

				return;
			}

			let cancelled = false;
			let attempts = 0;
			let timer: number | undefined;
			const controller = new AbortController();

			const tick = async (): Promise<void> => {
				attempts += 1;

				// Only the first attempt shows "checking"; later ones keep the
				// waiting state so the live region is not re-announced every poll.
				if (attempts === 1) setProbe({ state: "checking", attempts });

				const timeout = AbortSignal.timeout(6_000);
				const signal =
					typeof AbortSignal.any === "function" ? AbortSignal.any([controller.signal, timeout]) : controller.signal;

				try {
					const response = await fetch(`${origin}/health?probe=1`, {
						cache: "no-store",
						headers: { accept: "application/json" },
						mode: "cors",
						signal,
					});
					const body = (await response.json().catch(() => undefined)) as
						| { ok?: unknown; service?: unknown; discord?: unknown }
						| undefined;

					if (cancelled) return;

					if (response.ok && body?.ok === true && body.service === "eryn") {
						setProbe({ state: "live", attempts, discord: body.discord === true });

						return;
					}
				} catch {
					if (cancelled) return;
				}

				if (attempts >= PROBE_LIMIT) {
					setProbe({ state: "timeout", attempts });

					return;
				}

				setProbe({ state: "waiting", attempts });
				timer = window.setTimeout(() => void tick(), PROBE_INTERVAL_MS);
			};

			void tick();

			return () => {
				cancelled = true;
				controller.abort();

				if (timer !== undefined) window.clearTimeout(timer);
			};
		},
	);

	// The layout utilities are scoped to `open:`: an unconditional `flex`
	// would override the browser's hidden state for a closed dialog and leave
	// the guide rendered in the page under the footer. The browser removes
	// `open` itself on Escape, so this also hides it before the close event
	// reaches our state.
	return (
		<dialog
			aria-labelledby="deploy-guide-title"
			class="m-auto max-h-[calc(100dvh-2rem)] w-[min(44rem,calc(100vw-2rem))] open:flex open:flex-col rounded-[16px] border border-line-strong bg-panel p-0 text-ink shadow-[0_24px_80px_rgba(0,0,0,0.6)] backdrop:bg-black/70"
			onClick={(event) => {
				if (event.target === event.currentTarget) closeGuide();
			}}
			onClose={() => {
				// A close event is delivered on a later task. If the guide has
				// already reopened (a fast click after Escape), this one is stale.
				if (dialog?.open) return;

				closeGuide();
			}}
			ref={(element) => {
				dialog = element;
			}}
		>
			<div class="flex shrink-0 items-start justify-between gap-6 border-b border-line px-5 py-4 sm:px-6">
				<div class="min-w-0">
					<p class="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">Self-hosting</p>
					<h2 class="mt-1 text-[19px] font-semibold tracking-[-0.03em]" id="deploy-guide-title">
						Deploy Eryn to your Cloudflare account
					</h2>
				</div>
				<button
					aria-label="Close the guide"
					class="grid size-8 shrink-0 place-items-center rounded-md border border-line text-muted transition-colors hover:border-line-strong hover:text-ink"
					onClick={closeGuide}
					type="button"
				>
					<Icon class="size-3.5" name="x" />
				</button>
			</div>

			<nav aria-label="Guide steps" class="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-4 py-2.5 sm:px-5">
				<For each={STEPS}>
					{(name, index) => (
						<button
							aria-current={step() === index() + 1 ? "step" : undefined}
							class={`flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[12px] transition-colors ${
								step() === index() + 1
									? "bg-raised text-ink"
									: step() > index() + 1
										? "text-muted hover:bg-raised hover:text-ink"
										: "text-faint hover:bg-raised hover:text-muted"
							}`}
							onClick={() => setStep(index() + 1)}
							type="button"
						>
							<span
								class={`grid size-[17px] place-items-center rounded-full border font-mono text-[9.5px] ${
									step() >= index() + 1 ? "border-brand/60 text-brand" : "border-line-strong text-faint"
								}`}
							>
								{index() + 1}
							</span>
							{name}
						</button>
					)}
				</For>
				<button
					class="ml-auto flex shrink-0 items-center gap-1.5 self-center px-1.5 text-[11px] text-faint underline-offset-2 hover:text-muted hover:underline"
					onClick={() => setRevealed(!revealed())}
					type="button"
				>
					<Icon class="size-3" name={revealed() ? "eye-off" : "eye"} />
					{revealed() ? "Hide values" : "Show values"}
				</button>
			</nav>

			<div class="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
				<Show when={step() === 1}>
					<div class="grid gap-4">
						<div>
							<StepTitle>Your encryption key</StepTitle>
							<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">
								Eryn seals every inference key, messaging account, and MCP credential it stores with one secret. We
								generated yours in this browser; copy it into Cloudflare and keep a copy somewhere safe.
							</p>
						</div>
						<Secret label="ENCRYPTION_KEY" value={encryptionKey()} />
						<Note>
							This page never sends it anywhere. Without it, a new deployment cannot read credentials it saved
							earlier, so treat it like a password.
						</Note>

						<div class="pt-1">
							<StepTitle>Your email</StepTitle>
							<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">
								A self-hosted deployment is private. Only this address can sign in at first; invite everyone
								else from a server's Permissions page after you sign in.
							</p>
						</div>
						<Field
							autocomplete="email"
							hint="Only this address can sign in until you invite people. It is also how you recover the deployment."
							id="deploy-admin-email"
							label="Your email"
							onInput={onAdminEmail}
							optional={false}
							placeholder="you@example.com"
							type="email"
							value={adminEmail()}
						/>
						<Show when={adminError()}>
							<p class="text-[11.5px] leading-[1.5] text-warning" role="alert">
								Enter a valid email address so you can sign in.
							</p>
						</Show>
						<p class="text-[12px] leading-[1.55] text-faint">
							Cloudflare will also ask for the From address for login emails. Use an address on a domain you have
							onboarded under <span class="text-muted">Email Service → Email Sending</span>; the last step links to
							it.
						</p>
					</div>
				</Show>

				<Show when={step() === 2}>
					<div class="grid gap-4">
						<div>
							<StepTitle>Create a Discord bot</StepTitle>
							<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">
								Connect Discord with a bot you own. It takes about two minutes. Discord is optional: skip it if
								you only want iMessage, and leave both fields below blank.
							</p>
						</div>

						<ol class="grid gap-2.5 text-[12.5px] leading-[1.55] text-muted">
							<li class="flex gap-2.5">
								<span class="font-mono text-[10.5px] text-brand">1</span>
								<span>
									<a
										class="text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
										href={NEW_APPLICATION}
										rel="noreferrer"
										target="_blank"
									>
										Create a Discord application
									</a>{" "}
									— name it whatever you like and press Create.
								</span>
							</li>
							<li class="flex gap-2.5">
								<span class="font-mono text-[10.5px] text-brand">2</span>
								<span>
									Open <strong class="font-medium text-ink">Bot</strong>, reset the token, and copy it. Then turn on{" "}
									<strong class="font-medium text-ink">Message Content Intent</strong>; Eryn cannot read messages
									without it.
								</span>
							</li>
							<li class="flex gap-2.5">
								<span class="font-mono text-[10.5px] text-brand">3</span>
								<span>
									Open <strong class="font-medium text-ink">OAuth2</strong> and copy the client secret. The
									application ID is read from your bot token, so there is nothing else to copy.
								</span>
							</li>
						</ol>

						<div class="grid gap-3">
							<Field
								hint="Paste the bot token from the Bot tab. The application ID is read from it."
								id="deploy-bot-token"
								label="Bot token"
								onInput={onBotToken}
								placeholder="MTA…"
								secret
								value={botToken()}
							/>
							<Field
								hint="Paste the OAuth2 client secret. Used to connect a server and link an account."
								id="deploy-client-secret"
								label="Client secret"
								onInput={setClientSecret}
								placeholder="…"
								secret
								value={clientSecret()}
							/>
							<Field
								hint="Not a secret. Used only for the settings links and the Add to server link."
								id="deploy-application-id"
								label="Application ID"
								onInput={onApplicationId}
								placeholder="123456789012345678"
								value={applicationId()}
							/>
						</div>

						<Show when={/^\d{5,25}$/.test(applicationId().trim())}>
							<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]">
								<a
									class="text-muted underline decoration-line-strong underline-offset-2 hover:text-ink hover:decoration-ink"
									href={discordAppLink("bot")}
									rel="noreferrer"
									target="_blank"
								>
									Open Bot settings
								</a>
								<a
									class="text-muted underline decoration-line-strong underline-offset-2 hover:text-ink hover:decoration-ink"
									href={discordAppLink("oauth2")}
									rel="noreferrer"
									target="_blank"
								>
									Open OAuth2 settings
								</a>
								<Show when={installUrl()}>
									{(href) => (
										<a
											class="text-muted underline decoration-line-strong underline-offset-2 hover:text-ink hover:decoration-ink"
											href={href()}
											rel="noreferrer"
											target="_blank"
										>
											Add the bot to a server
										</a>
									)}
								</Show>
								<Show when={autoApplicationId()}>
									<span class="text-faint">Application ID read from the bot token.</span>
								</Show>
							</div>
						</Show>

						<Note>
							Add <span class="font-mono text-[11px] text-ink">&lt;your deployment&gt;/discord/callback</span> as a
							redirect under OAuth2 after deploying. The last step gives you the exact URL.
						</Note>
					</div>
				</Show>

				<Show when={step() === 3}>
					<div class="grid gap-4">
						<div>
							<StepTitle>Deploy</StepTitle>
							<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">
								Cloudflare forks the repository into your GitHub account, creates the Worker and its storage, and
								builds it. Paste these values into the matching fields on its setup page.
							</p>
						</div>

						<div class="grid gap-2">
							<Secret label="ENCRYPTION_KEY" value={encryptionKey()} />
							<Secret
								empty="Required — enter it in step 1"
								label="ADMIN_EMAIL"
								mask={false}
								value={adminEmail().trim()}
							/>
							<Secret empty="Skipped — iMessage only" label="DISCORD_BOT_TOKEN" value={botToken().trim()} />
							<Secret empty="Skipped" label="DISCORD_CLIENT_SECRET" value={clientSecret().trim()} />
						</div>

						<Show
							when={adminEmailValid()}
							fallback={
								<p class="text-[11.5px] leading-[1.5] text-warning" role="alert">
									Go back to step 1 and enter the email you will sign in with before deploying.
								</p>
							}
						>
							<div class="flex flex-wrap items-center gap-2">
								<a
									class={`${BUTTON.primary} ${BUTTON.md}`}
									data-analytics="landing_deploy_clicked"
									data-location="guide"
									href={DEPLOY}
									rel="noreferrer"
									target="_blank"
								>
									Deploy to Cloudflare <Icon name="external" />
								</a>
								<button
									class={`${BUTTON.outline} ${BUTTON.md}`}
									onClick={() => void copy("dev-vars", devVars())}
									type="button"
								>
									<Icon class="size-3.5" name={copied() === "dev-vars" ? "check" : "copy"} />
									{copied() === "dev-vars" ? "Copied" : "Copy as .dev.vars"}
								</button>
							</div>
						</Show>

						<Show when={copyFailed()}>
							<p class="text-[11.5px] text-warning">
								The browser blocked the clipboard. Press “Show values” and copy them by hand.
							</p>
						</Show>

						<Note>
							Cloudflare opens in a new tab. Keep this one open: the next step turns the address it gives you into
							the URLs Discord and your browser need.
						</Note>

						<details class="rounded-lg border border-line bg-page px-3 py-2.5">
							<summary class="cursor-pointer text-[12px] text-muted">Deploying from the command line instead</summary>
							<p class="mt-2 text-[12px] leading-[1.6] text-faint">
								Clone the repository, run <span class="font-mono text-[11px] text-muted">pnpm install</span>, and
								deploy with <span class="font-mono text-[11px] text-muted">ADMIN_EMAIL=you@example.com pnpm deploy</span>.
								Paste the contents of the copied file into{" "}
								<span class="font-mono text-[11px] text-muted">.dev.vars</span>. Set{" "}
								<span class="font-mono text-[11px] text-muted">ERYN_DOMAIN</span> to attach a domain, and{" "}
								<span class="font-mono text-[11px] text-muted">EMAIL_FROM</span> to a sending address for login
								codes.
							</p>
						</details>
					</div>
				</Show>

				<Show when={step() === 4}>
					<div class="grid gap-4">
						<div>
							<StepTitle>Finish setup</StepTitle>
							<p class="mt-1.5 text-[13px] leading-[1.6] text-muted">
								Paste the address Cloudflare gave you. Eryn learns its own URL from requests, so this page only
								needs it to build the links below.
							</p>
						</div>

						<Field
							hint="For example https://eryn.your-name.workers.dev. A custom domain works too."
							id="deploy-url"
							label="Your Eryn address"
							onInput={setDeployment}
							optional={false}
							placeholder="https://eryn.your-name.workers.dev"
							value={deployment()}
						/>

						<Show when={deploymentOrigin()} fallback={<Note>Paste a full https address to see the next steps.</Note>}>
							{(site) => (
								<div class="grid gap-2.5">
									<div aria-live="polite" class="grid gap-2 rounded-lg border border-line bg-page p-3">
										<div class="flex items-center gap-2">
											<ProbeMark state={probe().state} />
											<span class="text-[12.5px] font-medium text-ink">{probeTitle(probe())}</span>
										</div>
										<p class="text-[11.5px] leading-[1.5] text-faint">{probeDetail(probe())}</p>
										<div class="flex flex-wrap items-center gap-2">
											<Show when={probe().state === "live"}>
												<a class={`${BUTTON.primary} ${BUTTON.sm}`} href={`${site()}/login`}>
													Open Eryn <Icon name="arrow-right" />
												</a>
											</Show>
											<Show when={probe().state === "waiting" || probe().state === "timeout"}>
												<button
													class={`${BUTTON.outline} ${BUTTON.sm}`}
													onClick={() => setRetry((current) => current + 1)}
													type="button"
												>
													<Icon name="refresh" /> Check now
												</button>
											</Show>
										</div>
										<Show when={probe().state === "live" && botToken().trim() && probe().discord === false}>
											<p class="text-[11.5px] leading-[1.5] text-warning">
												Eryn is live, but it has no Discord token. Check that the bot token reached the
												Cloudflare setup page.
											</p>
										</Show>
										<Show when={probe().state === "live"}>
											<p class="text-[11.5px] leading-[1.5] text-faint">
												On the Workers Free plan, add your address as a verified destination in Cloudflare
												Email Service first.
											</p>
										</Show>
										<Show when={probe().state === "timeout"}>
											<a
												class="text-[11.5px] text-muted underline decoration-line-strong underline-offset-2 hover:text-ink hover:decoration-ink"
												href={WORKERS_DASHBOARD}
												rel="noreferrer"
												target="_blank"
											>
												Open the Workers dashboard
											</a>
										</Show>
									</div>

									<Show when={botToken().trim() || clientSecret().trim()}>
										<div class="grid gap-2 rounded-lg border border-line bg-page p-3">
											<span class="text-[12.5px] font-medium text-ink">Discord</span>
											<p class="text-[11.5px] leading-[1.5] text-faint">
												Add this redirect under OAuth2 → Redirects in the Discord developer portal:
											</p>
											<Secret label="Redirect URI" mask={false} value={`${site()}/discord/callback`} />
											<div class="flex flex-wrap items-center gap-2">
												<a
													class={`${BUTTON.outline} ${BUTTON.sm}`}
													href={discordAppLink("oauth2")}
													rel="noreferrer"
													target="_blank"
												>
													Open OAuth2 settings <Icon name="external" />
												</a>
												<Show when={installUrl()}>
													{(href) => (
														<a
															class={`${BUTTON.outline} ${BUTTON.sm}`}
															href={href()}
															rel="noreferrer"
															target="_blank"
														>
															Add the bot to a server <Icon name="external" />
														</a>
													)}
												</Show>
											</div>
											<Show when={!installUrl()}>
												<p class="text-[11.5px] leading-[1.5] text-faint">
													Add the Application ID in step 2 to get a one-click install link.
												</p>
											</Show>
											<p class="text-[11.5px] leading-[1.5] text-faint">
												Eryn points Discord at itself the first time it serves a request, so there is no
												interactions URL to paste.
											</p>
										</div>
									</Show>
								</div>
							)}
						</Show>

						<div class="grid gap-2 rounded-lg border border-line bg-page p-3">
							<span class="text-[12.5px] font-medium text-ink">Login email</span>
							<p class="text-[11.5px] leading-[1.5] text-faint">
								Eryn sends sign-in codes through Cloudflare Email Service, which needs a domain in this
								account. Onboard a sending domain, add its DNS records, then set{" "}
								<span class="font-mono text-[11px] text-muted">EMAIL_FROM</span> to an address on it — on the
								setup page, or in the Worker's settings afterwards.
							</p>
							<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
								<a
									class="text-[12px] text-muted underline decoration-line-strong underline-offset-2 hover:text-ink hover:decoration-ink"
									href={EMAIL_SENDING}
									rel="noreferrer"
									target="_blank"
								>
									Open Email Sending
								</a>
								<a
									class="text-[12px] text-muted underline decoration-line-strong underline-offset-2 hover:text-ink hover:decoration-ink"
									href={EMAIL_DOCS}
									rel="noreferrer"
									target="_blank"
								>
									How to onboard a domain
								</a>
							</div>
						</div>
					</div>
				</Show>
			</div>

			<div class="flex shrink-0 items-center justify-between gap-3 border-t border-line px-5 py-3.5 sm:px-6">
				<button
					class={`${BUTTON.ghost} ${BUTTON.md} disabled:pointer-events-none disabled:opacity-40`}
					disabled={step() === 1}
					onClick={() => setStep((current) => Math.max(1, current - 1))}
					type="button"
				>
					Back
				</button>
				<Show
					when={step() < STEPS.length}
					fallback={
						<button class={`${BUTTON.primary} ${BUTTON.md}`} onClick={closeGuide} type="button">
							Done
						</button>
					}
				>
					<button
						class={`${BUTTON.primary} ${BUTTON.md}`}
						onClick={nextStep}
						type="button"
					>
						{step() === 1 ? "Set up Discord" : step() === 2 ? "Deploy" : "I've deployed"}
						<Icon name="arrow-right" />
					</button>
				</Show>
			</div>
		</dialog>
	);
}
