import { defineConfig } from "vite";

// The bundle is served by Eryn as a single file, and OpenCode provides
// @opencode/plugin at runtime, so everything else has to be inlined.
export default defineConfig({
	build: {
		target: "node22",
		minify: false,
		emptyOutDir: true,
		lib: {
			entry: "src/index.ts",
			formats: ["es"],
			fileName: () => "index.js",
		},
		rollupOptions: {
			external: [/^node:/, "@opencode/plugin"],
			output: { codeSplitting: false },
		},
	},
});
