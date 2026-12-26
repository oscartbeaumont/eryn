/**
 * Build the embedded OpenCode host for a server.
 *
 * The host is assembled from persistent state — inference credentials, MCP
 * links, the OpenCode config, and the server files — so a rebuild is reproducible. Channel
 * context and the channel project directory are resolved per session, which is
 * what gives every channel its own OpenCode project without a host per channel.
 *
 * Eryn owns the permission decision, so the config handed to OpenCode carries
 * only its allow-all baseline: every layer that actually decides is a plugin
 * (the policy plugin, with the speaker's role and the session's grants).
 */

import type { Plugin } from "@opencode/plugin";

import { CATALOGUE_PATH } from "../catalogue.ts";
import { log } from "../config.ts";
import { SERVER_ROOT } from "../core/paths.ts";
import type { Rule } from "../core/policy.ts";
import type { McpLink, ProviderConnection } from "../core/schema.ts";
import { describeError } from "../errors.ts";
import { createHostFetch, mcpConfigEntry } from "../mcp/host-fetch.ts";
import type { HostFetchOptions, TurnPrincipal } from "../mcp/host-fetch.ts";
import type { Mutable } from "../mutable.ts";
import type { LinkStore } from "../mcp/links.ts";
import { mintMcpToken } from "../mcp/token.ts";
import { commandShellPlugin } from "../plugins/commands/index.ts";
import { filesPlugin } from "../plugins/files/index.ts";
import { agentInstructionsPlugin } from "../plugins/instructions/index.ts";
import { policyPlugin } from "../plugins/policy/index.ts";
import { remotePlugins } from "../plugins/remote/index.ts";
import type { PluginRuntime } from "../plugins/remote/index.ts";
import { sessionPlugin } from "../plugins/session/index.ts";
import { workspaceSkillsPlugin } from "../plugins/skills/index.ts";
import { workspacePlugin } from "../plugins/workspace/index.ts";
import { createHost } from "../agent/host.ts";
import type { HostInterface } from "../agent/host.ts";
import { readConfiguration } from "./configuration.ts";
import { seedServer } from "./seed.ts";
import { channelInstructions, readWorkspaceConfig, workspaceSignature } from "./workspace.ts";
import type { WorkspaceConfig } from "./workspace.ts";

export interface HostConfig {
	readonly connections: readonly ProviderConnection[];
	readonly model: string;
	readonly links: readonly McpLink[];
	/** The server's timezone, supplied to the agent as part of its instructions. */
	readonly timeZone: string;
	readonly workspace: string;
}

export interface HostOptions {
	readonly env: Env;
	readonly storage: DurableObjectStorage;
	/**
	 * The storage handed to OpenCode itself. Its alarm calls are routed into the
	 * Server's shared alarm schedule; everything else is the object's storage.
	 */
	readonly hostStorage: DurableObjectStorage;
	readonly serverId: string;
	readonly origin: string;
	/** The channel project root for a session, resolved at tool-call time. */
	readonly rootForSession: (sessionID: string) => string;
	/** The conversation, speaker, and resolved rules for a session. */
	readonly contextFor: (
		sessionID: string,
	) => Promise<{ readonly channel: string; readonly rules: readonly Rule[] } | undefined>;
	/** Grants written by an `always` approval in this session. */
	readonly grantFor: (sessionID: string) => readonly Rule[];
	/** The speaker, their console user, and the conversation behind a session's turn. */
	readonly principalFor: (sessionID: string) => Promise<(TurnPrincipal & { readonly channel: string }) | undefined>;
	/** Ask a speaker to connect a personal MCP account, and wait for it. */
	readonly requestConnection?: HostFetchOptions["requestConnection"];
	/** The server's link storage, shared with the host fetch. */
	readonly linkStore: LinkStore;
	/** Remote plugin state for this host build; the caller resets it per build. */
	readonly runtime: PluginRuntime;
}

interface McpConfigEntry {
	type: "remote";
	url: string;
	oauth: false;
	codemode?: boolean;
	headers?: Record<string, string>;
}

/** Provider ids an integration also exposes models under. */
const INTEGRATION_PROVIDERS = {
	opencode: ["opencode-go"],
} as const;

function catalogueProviderIds(connections: readonly ProviderConnection[]): Set<string> {
	const connected = new Set(connections.map((connection) => connection.integrationID));
	const aliases = Object.entries(INTEGRATION_PROVIDERS).flatMap(([integrationID, ids]) =>
		connected.has(integrationID) ? [...ids] : [],
	);

	return new Set([...connected, ...aliases]);
}

/** Replay each stored key as an integration credential, reusing one per connection. */
async function connectCredentials(
	host: HostInterface,
	connections: readonly ProviderConnection[],
): Promise<void> {
	for (const connection of connections) {
		if (!connection.key) continue;
		const owned = (await host.credential.list().catch(() => [])).filter(
			(entry) => entry.integrationID === connection.integrationID,
		);
		const existing =
			(connection.credentialID ? owned.find((entry) => entry.id === connection.credentialID) : undefined) ??
			owned.find((entry) => entry.value.type === "key" && entry.value.key === connection.key);

		if (existing) continue;

		try {
			await host.integration.connect.key({
				integrationID: connection.integrationID,
				key: connection.key,
				label: connection.label,
				location: { directory: SERVER_ROOT },
			});
		} catch (error) {
			log("server", "could not connect " + connection.integrationID + ": " + describeError(error));
		}
	}

	const active = connections.find((connection) => connection.active === true);

	if (!active) return;
	const credentials = await host.credential.list().catch(() => []);
	const match =
		(active.credentialID ? credentials.find((entry) => entry.id === active.credentialID) : undefined) ??
		credentials.find(
			(entry) =>
				entry.integrationID === active.integrationID &&
				(entry.value.type === "key" ? entry.value.key === active.key : entry.active),
		);

	if (match && !match.active) {
		await host.credential.activate({ credentialID: match.id }).catch((error: unknown) => {
			log("server", "could not activate " + active.integrationID + ": " + describeError(error));
		});
	}
}

/** Build a host for this config; the returned promise rejects if it cannot start. */
export async function buildHost(config: HostConfig, options: HostOptions): Promise<HostInterface> {
	const { env, storage, serverId, origin, rootForSession } = options;

	await seedServer(storage, serverId);
	const workspace: WorkspaceConfig = await readWorkspaceConfig(storage);
	const configuration = await readConfiguration(storage);
	const activeSkills = new Map<string, string>();
	const token = await mintMcpToken(env, serverId);

	if (!token) throw new Error("SESSION_SECRET and ENCRYPTION_KEY are not configured.");

	const plugins: Plugin.Plugin[] = [
		workspacePlugin({ storage, serverRoot: SERVER_ROOT, rootForSession, activeSkills }),
		commandShellPlugin(storage, rootForSession),
		filesPlugin({
			env,
			storage,
			serverId,
			origin,
			rootForSession,
		}),
		policyPlugin({
			env,
			serverId,
			contextFor: options.contextFor,
			grantFor: options.grantFor,
			configRules: () => workspace.rules,
		}),
		sessionPlugin(new URL(origin).hostname),
		agentInstructionsPlugin(
			() => workspace.instructions,
			async (sessionID) => {
				const root = rootForSession(sessionID);

				if (root === SERVER_ROOT) return undefined;
				const channelId = root.slice(root.lastIndexOf("/") + 1);

				return await channelInstructions(storage, channelId);
			},
			() => config.timeZone,
		),
	];

	const skills = workspaceSkillsPlugin(workspace.skills, activeSkills);

	if (skills) plugins.push(skills);

	plugins.push(...(await remotePlugins({ env, storage, entries: configuration.plugins, runtime: options.runtime })));

	const mcp: Record<string, McpConfigEntry> = {};

	// A disabled link stays stored, but the agent does not get its tools.
	for (const link of config.links.filter((entry) => entry.enabled !== false)) {
		const entry = mcpConfigEntry(link);

		mcp[link.name] = { type: entry.type, url: entry.url, oauth: entry.oauth };
	}

	// Eryn's own messaging server is internal and keeps its bearer header.
	mcp["eryn"] = {
		type: "remote",
		url: origin + "/mcp/" + serverId,
		oauth: false,
		codemode: false,
		headers: { authorization: "Bearer " + token },
	};

	const connected = catalogueProviderIds(config.connections);
	const hostFetchOptions: Mutable<HostFetchOptions> = {
		links: async () => await options.linkStore.links(),
		store: options.linkStore,
		principalFor: options.principalFor,
		origin,
		serverId,
	};

	if (options.requestConnection) hostFetchOptions.requestConnection = options.requestConnection;
	const built = await createHost({
		storage: options.hostStorage,
		models: {
			snapshot: false,
			fetch: true,
			url: origin + CATALOGUE_PATH + "/" + [...connected].join(","),
		},
		fetch: createHostFetch(hostFetchOptions),
		config: {
			...workspace.config,
			mcp,
		},
		plugins,
	});

	await connectCredentials(built, config.connections);
	await connectInternalMcp(built);

	return built;
}

/** Connect the messaging MCP server before the agent needs its first event. */
async function connectInternalMcp(host: HostInterface): Promise<void> {
	for (let attempt = 0; attempt < 5; attempt++) {
		try {
			await host.mcp.connect({ server: "eryn" });

			return;
		} catch (error) {
			if (attempt === 4) {
				log("server", "could not connect the internal MCP server: " + describeError(error));

				return;
			}

			await new Promise<void>((resolve) => {
				setTimeout(resolve, 250);
			});
		}
	}
}

/** Re-read the workspace signature. */
export async function hostSignature(storage: DurableObjectStorage): Promise<string> {
	return await workspaceSignature(storage);
}
