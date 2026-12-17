import { bindings, defineConfig, exports, triggers } from "cf/config";
// oxlint-disable-next-line import/no-namespace -- Cloudflare requires a namespace import for the worker entrypoint.
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

/**
 * The hosted deployment, and a fork of it.
 *
 * `cf deploy` from this repository publishes eryn.otbeaumont.me. A fork made by
 * the Deploy to Cloudflare button builds in Workers Builds, where that domain
 * belongs to someone else's account, so those deployments publish on
 * workers.dev instead. `ERYN_DOMAIN` attaches an explicit domain either way.
 */
const SELF_HOSTED = process.env.WORKERS_CI === "1";

const DOMAIN =
	process.env.ERYN_DOMAIN !== undefined
		? process.env.ERYN_DOMAIN.trim() || undefined
		: SELF_HOSTED
			? undefined
			: "eryn.otbeaumont.me";

/**
 * The experimental settings are a hosted-only experiment. A fork omits the
 * allowlist, which leaves the experiment off everywhere.
 */
const experiments = SELF_HOSTED ? {} : { EXPERIMENT_ACCOUNTS: bindings.text("oscar@otbeaumont.me") };

/**
 * The address allowed to sign in to a self-hosted deployment and invite
 * others. The hosted deployment is open and binds nothing.
 *
 * A fork built by the Deploy button gets a secret from the Cloudflare setup
 * page. A local dev server or manual deploy supplies it through the
 * environment, which is read here at build time.
 */
const localAdminEmail = process.env.ADMIN_EMAIL?.trim();
const adminEmail = SELF_HOSTED
	? { ADMIN_EMAIL: bindings.secret() }
	: localAdminEmail
		? { ADMIN_EMAIL: bindings.text(localAdminEmail) }
		: {};

/**
 * One Worker, one D1 database, and Durable Objects for what needs a single
 * live owner.
 *
 * The split is deliberate: D1 holds identity and the server registry, read
 * from wherever a request is, `Server` owns agent state (OpenCode, models, MCP links, files), `Hub` owns
 * the messaging data plane, `Gateway` owns the one long-lived Discord socket,
 * and `Machines` owns one person's paired computers and their job queue. No
 * object calls back into itself through the Worker, which is what lets the MCP
 * transport stay a plain HTTP endpoint.
 */
export default defineConfig({
	worker: {
		name: "eryn",
		compatibilityDate: "2026-11-20",
		compatibilityFlags: ["nodejs_compat"],
		entrypoint,
		domains: DOMAIN ? [DOMAIN] : [],
		workersDev: DOMAIN === undefined,
		previewUrls: false,
		assets: {
			runWorkerFirst: ["/brand/*", "/favicon.ico"],
		},
		observability: {
			enabled: true,
			redactQueryString: true,
			logs: { enabled: true, invocationLogs: true, persist: true },
			traces: { enabled: true, persist: true },
			issues: { enabled: true },
		},
		triggers: [triggers.scheduled({ schedule: "*/5 * * * *" })],
		env: {
			ASSETS: bindings.assets(),

			// Identity, logins, the server registry, Discord guild bindings, and
			// machine pairing: the lookups every request may need and no one
			// object owns. The schema is applied from code (src/db).
			DB: bindings.d1({ name: "eryn" }),
			// The old control-plane object, kept only until D1 has imported it.
			CONTROL: bindings.durableObject({ worker: "eryn", exportName: "Control" }),
			// One per Eryn server: settings, files, and the embedded OpenCode host.
			SERVER: bindings.durableObject({ worker: "eryn", exportName: "Server" }),
			// One per Eryn server: messaging bindings, event log, MCP tools.
			HUB: bindings.durableObject({ worker: "eryn", exportName: "Hub" }),
			// The singleton Discord gateway.
			GATEWAY: bindings.durableObject({ worker: "eryn", exportName: "Gateway" }),
			// One per console user: their paired computers and the jobs queued for them.
			MACHINES: bindings.durableObject({ worker: "eryn", exportName: "Machines" }),

			// Shared, expiring files the agent sends to a messaging surface.
			// Configure an R2 lifecycle rule on this bucket to bound retention.
			ARTIFACTS: bindings.r2({ name: "eryn-artifacts" }),

			// The dynamic isolates remote plugins run in. A plugin bundle is a
			// module graph the installer fetched and stored; the loader starts it.
			LOADER: bindings.workerLoader(),

			// Workers AI runs the decision and extraction models that gate and
			// route a message before the full agent runs. They are small, typed
			// models: Clef answers questions and Clairic extracts arguments.
			AI: bindings.ai(),

			// Accounts that may see and enable the experimental settings. Clearing
			// this also turns off settings a server saved earlier.
			...experiments,

			// The first address allowed to sign in to a self-hosted deployment.
			...adminEmail,

			// Transactional email for login codes. The sending domain must be
			// onboarded under Email Service > Email Sending.
			EMAIL: bindings.sendEmail(),

			// Discord. One application for the whole deployment; each Eryn server
			// binds to one guild. Required to run the Discord provider; an
			// iMessage-only deployment can set a placeholder value.
			DISCORD_BOT_TOKEN: bindings.secret(),
			// DISCORD_CLIENT_SECRET is read when set, without a declared binding:
			// it is only needed to connect a Discord server from the web app.

			// Base64url 32-byte key protecting every stored credential at rest.
			ENCRYPTION_KEY: bindings.secret(),

			// EMAIL_FROM is read from the environment when set and is deliberately
			// not declared, so a value in the dashboard survives a `cf deploy`.
			// Without one the code falls back to the hosted address.

			CF_VERSION: bindings.versionMetadata(),
		},
		exports: {
			Control: exports.durableObject({ storage: "sqlite" }),
			Server: exports.durableObject({ storage: "sqlite" }),
			Hub: exports.durableObject({ storage: "sqlite" }),
			Gateway: exports.durableObject({ storage: "sqlite" }),
			Machines: exports.durableObject({ storage: "sqlite" }),
			// The Discord-only design these replace. The tombstones retire their
			// provisioned namespaces, which is the one-off storage reset this
			// upgrade needs. Keep them until every deployment has moved on.
			BotGateway: exports.durableObject({ state: "deleted" }),
			BotSession: exports.durableObject({ state: "deleted" }),
		},
	},
});
