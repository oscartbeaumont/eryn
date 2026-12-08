/**
 * The installer's decisions before anything reaches R2: what a spec means, how
 * a minified module graph is flattened, and that the bundle identity is stable.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
	crawlModules,
	integrityOf,
	parsePluginSpec,
	pluginUrl,
	resolvedVersion,
} from "./install.ts";

test("an npm package name parses without a range", () => {
	assert.deepEqual(parsePluginSpec("ms"), { kind: "npm", name: "ms" });
});

test("a scoped package parses", () => {
	assert.deepEqual(parsePluginSpec("@scope/name"), { kind: "npm", name: "@scope/name" });
});

test("a range on an unscoped package parses", () => {
	assert.deepEqual(parsePluginSpec("name@^1.2.0"), { kind: "npm", name: "name", range: "^1.2.0" });
});

test("a range on a scoped package parses", () => {
	assert.deepEqual(parsePluginSpec("@scope/name@1.2.3"), {
		kind: "npm",
		name: "@scope/name",
		range: "1.2.3",
	});
});

test("an https URL parses as itself", () => {
	assert.deepEqual(parsePluginSpec("https://example.com/plugin.js"), {
		kind: "https",
		url: "https://example.com/plugin.js",
	});
});

test("anything else is refused", () => {
	for (const spec of ["", "not a spec", "http://example.com/plugin.js", "ftp://example.com", "@scope", "name@", "a/b"]) {
		assert.throws(() => parsePluginSpec(spec), /npm package name|https/);
	}
});

test("an npm entry becomes an esm.sh bundle URL", () => {
	assert.equal(
		pluginUrl({ kind: "npm", name: "@scope/name", range: "^1.2.0" }),
		"https://esm.sh/@scope/name@%5E1.2.0?bundle&target=es2022&external=@opencode/plugin",
	);
});

const rootUrl = "https://esm.sh/x@1.0.0?bundle&target=es2022&external=@opencode/plugin";

const pages = new Map<string, string>([
	[
		rootUrl,
		'import{a as b}from"/x@1.0.0/es2022/x.mjs";export*from"/y.mjs";import("./z.mjs")',
	],
	["https://esm.sh/x@1.0.0/es2022/x.mjs", 'import{ q } from "./q.mjs"; export const b=1;'],
	["https://esm.sh/x@1.0.0/es2022/q.mjs", "export const q = 1;"],
	["https://esm.sh/y.mjs", 'import{Plugin}from"@opencode/plugin";export const y=2;'],
	["https://esm.sh/z.mjs", "export const z = 3;"],
]);

function fakeFetch(input: string | URL | Request): Promise<Response> {
	const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
	const source = pages.get(url);

	if (source === undefined) return Promise.resolve(new Response("not found", { status: 404 }));

	return Promise.resolve(new Response(source, { status: 200 }));
}

test("the crawler follows static, re-exported and dynamic imports", async () => {
	const graph = await crawlModules(rootUrl, fakeFetch);

	assert.equal(graph.urls.length, 5);
	assert.equal(Object.keys(graph.modules).length, 5);
	assert.match(graph.entry, /^m\/[0-9a-f]{8}\.js$/);

	const sources = Object.values(graph.modules).join("\n");

	assert.match(sources, /from"\.\/__opencode_plugin\.js"/);
	assert.doesNotMatch(sources, /esm\.sh/);
	assert.doesNotMatch(sources, /@opencode\/plugin/);
});

test("a root module's imports point at the flat siblings", async () => {
	const graph = await crawlModules(rootUrl, fakeFetch);
	const root = graph.modules[graph.entry] ?? "";
	const keys = Object.keys(graph.modules);

	assert.equal((root.match(/\.\/[0-9a-f]{8}\.js/g) ?? []).length, 3);

	for (const match of root.matchAll(/\.\/([0-9a-f]{8})\.js/g)) {
		assert.ok(keys.includes("m/" + match[1] + ".js"));
	}
});

function fetchBare(): Promise<Response> {
	return Promise.resolve(new Response('import"left-pad";export const x=1;', { status: 200 }));
}

test("the crawler keeps node built-ins and refuses other bare imports", async () => {
	const nodeRoot = "https://esm.sh/node@1.0.0?bundle";
	const nodePages = new Map([[nodeRoot, 'import"node:fs";export const x=1;']]);
	const fetchNode = (input: string | URL | Request): Promise<Response> => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

		return Promise.resolve(new Response(nodePages.get(url) ?? "", { status: nodePages.has(url) ? 200 : 404 }));
	};
	const graph = await crawlModules(nodeRoot, fetchNode);

	assert.match(graph.modules[graph.entry] ?? "", /import"node:fs"/);

	await assert.rejects(crawlModules("https://esm.sh/bare@1.0.0?bundle", fetchBare), /left-pad/);
});

test("the resolved version comes from the esm.sh path", async () => {
	const graph = await crawlModules(rootUrl, fakeFetch);

	assert.equal(resolvedVersion({ kind: "npm", name: "x", range: "1.0.0" }, graph), "x@1.0.0");
});

test("a dependency's version is not mistaken for the package's", async () => {
	const dependencyPages = new Map<string, string>([
		[
			"https://esm.sh/x@2?bundle",
			'import"/dep@9.0.0?target=es2022";export*from"/x@2.0.0/es2022/x.mjs";',
		],
		["https://esm.sh/dep@9.0.0?target=es2022", "export const dep = 1;"],
		["https://esm.sh/x@2.0.0/es2022/x.mjs", "export const x = 1;"],
	]);
	const fetchDependency = (input: string | URL | Request): Promise<Response> => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

		return Promise.resolve(
			new Response(dependencyPages.get(url) ?? "", {
				status: dependencyPages.has(url) ? 200 : 404,
			}),
		);
	};
	const graph = await crawlModules("https://esm.sh/x@2?bundle", fetchDependency);

	assert.equal(resolvedVersion({ kind: "npm", name: "x" }, graph), "x@2.0.0");
});

test("integrity ignores module order and changes with content", async () => {
	const first = await integrityOf({ "m/b.js": "b", "m/a.js": "a" });
	const second = await integrityOf({ "m/a.js": "a", "m/b.js": "b" });
	const changed = await integrityOf({ "m/a.js": "a", "m/b.js": "c" });

	assert.match(first, /^[0-9a-f]{64}$/);
	assert.equal(first, second);
	assert.notEqual(first, changed);
});
