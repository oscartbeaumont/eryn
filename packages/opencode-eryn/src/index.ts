import { Plugin } from "@opencode/plugin";
import { createLogger, errorMessage } from "./log.ts";
import { startMachine } from "./machine.ts";

/**
 * The Eryn machine plugin. It keeps one WebSocket open from this OpenCode to
 * Eryn so the agent can list, prompt and call into the machine it runs on.
 * Everything is best effort: if Eryn is unreachable this OpenCode works exactly
 * as it would without the plugin.
 */
export default Plugin.define({
	id: "eryn.machine",
	async setup(context) {
		const logger = createLogger();
		try {
			const machine = await startMachine(context, logger);
			return () => machine.stop();
		} catch (error) {
			logger.error("the machine plugin is disabled after an unexpected failure: " + errorMessage(error));
		}
	},
});
