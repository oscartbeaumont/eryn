import assert from "node:assert/strict";
import { test } from "node:test";

import type { ProviderConnection } from "../core/schema.ts";
import { reconcileConnections, sortModels } from "./inference.ts";
import type { InferenceModel } from "./inference.ts";

function model(integrationID: string, providerID: string, id: string, name = id): InferenceModel {
	return {
		id: providerID + "/" + id,
		name,
		providerID,
		providerName: providerID,
		integrationID,
	};
}

const connection = (integrationID: string, overrides: Partial<ProviderConnection> = {}): ProviderConnection => ({
	integrationID,
	method: "key",
	key: "secret",
	...overrides,
});

test("a new connection defaults to the first model and becomes active", () => {
	const models = [model("anthropic", "anthropic", "claude-sonnet"), model("anthropic", "anthropic", "claude-haiku")];
	const reconciled = reconcileConnections([connection("anthropic")], models, "");

	assert.equal(reconciled.connections[0]?.model, "anthropic/claude-haiku");
	assert.equal(reconciled.connections[0]?.active, true);
	assert.equal(reconciled.model, "anthropic/claude-haiku");
	assert.equal(reconciled.changed, true);
});

test("the old selected model seeds its provider's model and stays active", () => {
	const models = [
		model("opencode", "opencode", "free-model"),
		model("opencode", "opencode-go", "deepseek-v4.1-flash"),
	];
	const reconciled = reconcileConnections(
		[connection("opencode", { method: "oauth", key: "" })],
		models,
		"opencode-go/deepseek-v4.1-flash",
	);

	assert.equal(reconciled.connections[0]?.model, "opencode-go/deepseek-v4.1-flash");
	assert.equal(reconciled.connections[0]?.active, true);
	assert.equal(reconciled.model, "opencode-go/deepseek-v4.1-flash");
});

test("multiple providers keep their own models and only the active model is used", () => {
	const models = [
		model("anthropic", "anthropic", "claude-sonnet"),
		model("openrouter", "openrouter", "gpt-5"),
	];
	const reconciled = reconcileConnections(
		[
			connection("anthropic", { model: "anthropic/claude-sonnet", active: false }),
			connection("openrouter", { model: "openrouter/gpt-5", active: true }),
		],
		models,
		"anthropic/claude-sonnet",
	);

	assert.deepEqual(
		reconciled.connections.map((entry) => [entry.integrationID, entry.model, entry.active]),
		[
			["anthropic", "anthropic/claude-sonnet", false],
			["openrouter", "openrouter/gpt-5", true],
		],
	);
	assert.equal(reconciled.model, "openrouter/gpt-5");
	assert.equal(reconciled.changed, false);
});

test("two connections to the same provider keep separate models and one active", () => {
	const models = [model("opencode", "opencode-go", "beam-contributor")];
	const reconciled = reconcileConnections(
		[
			connection("opencode", { id: "con_work", label: "Work", model: "opencode-go/beam-contributor", active: false }),
			connection("opencode", { id: "con_personal", label: "Personal", model: "opencode-go/beam-contributor", active: true }),
		],
		models,
		"",
	);

	assert.deepEqual(
		reconciled.connections.map((entry) => [entry.id, entry.label, entry.active]),
		[
			["con_work", "Work", false],
			["con_personal", "Personal", true],
		],
	);
	assert.equal(reconciled.changed, false);
});

test("only one connection can be active", () => {
	const models = [model("a", "a", "one"), model("b", "b", "two")];
	const reconciled = reconcileConnections(
		[
			connection("a", { model: "a/one", active: true }),
			connection("b", { model: "b/two", active: true }),
		],
		models,
		"b/two",
	);

	assert.deepEqual(
		reconciled.connections.map((entry) => entry.active),
		[false, true],
	);
	assert.equal(reconciled.model, "b/two");
});

test("disconnecting the last provider clears the active model", () => {
	const reconciled = reconcileConnections([], [], "anthropic/claude-sonnet");

	assert.deepEqual(reconciled, { connections: [], model: "", changed: false });
});

test("models are sorted by provider name, then name, then id", () => {
	const sorted = sortModels([
		{ ...model("b", "b", "one"), name: "Zed", providerName: "Beta" },
		{ ...model("a", "a", "two"), name: "Alpha", providerName: "Beta" },
		{ ...model("c", "c", "three"), name: "Alpha", providerName: "Alpha" },
	]);

	assert.deepEqual(
		sorted.map((entry) => entry.id),
		["c/three", "a/two", "b/one"],
	);
});
