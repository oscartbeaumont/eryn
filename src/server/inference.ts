/**
 * The inference state derived from the host's models and the connections Eryn
 * stores: which model each provider has chosen and which one is active.
 *
 * Kept pure so the defaults and the migration from the old single model can be
 * tested without a Durable Object or an OpenCode host.
 */

import type { ProviderConnection } from "../core/schema.ts";

/** One chat model offered by a connected provider. */
export interface InferenceModel {
	/** The full `providerID/modelID[#variant]` reference the agent uses. */
	readonly id: string;
	readonly name: string;
	readonly providerID: string;
	readonly providerName: string;
	/** The integration whose credential unlocks this provider. */
	readonly integrationID: string;
}

export interface ReconciledInference {
	readonly connections: readonly ProviderConnection[];
	/** The model reference for the active provider, or empty when none is active. */
	readonly model: string;
	readonly changed: boolean;
}

function connectionKey(connection: ProviderConnection): string {
	return connection.id ?? connection.integrationID;
}

/** Sort the models the console lists, keeping each provider's options together. */
export function sortModels(models: readonly InferenceModel[]): InferenceModel[] {
	return [...models].sort(
		(left, right) =>
			left.providerName.localeCompare(right.providerName) ||
			left.name.localeCompare(right.name) ||
			left.id.localeCompare(right.id),
	);
}

/**
 * Give every connection a model and exactly one connection the active flag.
 *
 * A connection that already has a model keeps it. A connection without one gets
 * the selected model when it belongs to it (the old single-model setting), or
 * else its first available model. The active connection is the one already
 * marked active; if none or several are, the connection holding the previously
 * selected model wins, otherwise the first connection with a model.
 */
export function reconcileConnections(
	connections: readonly ProviderConnection[],
	models: readonly InferenceModel[],
	selectedModel: string,
): ReconciledInference {
	if (connections.length === 0) {
		return { connections: [], model: "", changed: false };
	}

	const ordered = sortModels(models);
	const byIntegration = new Map<string, string[]>();

	for (const model of ordered) {
		const list = byIntegration.get(model.integrationID);

		if (list) list.push(model.id);
		else byIntegration.set(model.integrationID, [model.id]);
	}

	const withModels = connections.map((connection): ProviderConnection => {
		if (connection.model) return { ...connection };
		const candidates = byIntegration.get(connection.integrationID) ?? [];
		const model = candidates.includes(selectedModel) ? selectedModel : candidates[0];

		return model === undefined ? { ...connection } : { ...connection, model };
	});

	const flagged = withModels.filter((connection) => connection.active === true);
	let activeID: string | undefined;

	if (flagged.length === 1 && flagged[0]) {
		activeID = connectionKey(flagged[0]);
	} else {
		const selected = withModels.find((connection) => connection.model && connection.model === selectedModel);
		const firstWithModel = withModels.find((connection) => connection.model !== undefined);
		const fallback = selected ?? firstWithModel ?? withModels[0];
		activeID = fallback ? connectionKey(fallback) : undefined;
	}

	const final = withModels.map((connection) => ({
		...connection,
		active: connectionKey(connection) === activeID,
	}));
	const active = final.find((connection) => connection.active === true);
	const changed = connections.some(
		(connection, index) =>
			connection.model !== final[index]?.model || connection.active !== final[index]?.active,
	);

	return { connections: final, model: active?.model ?? "", changed };
}
