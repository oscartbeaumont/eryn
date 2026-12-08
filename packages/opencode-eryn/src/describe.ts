import type { Plugin } from "@opencode/plugin";
import { errorMessage } from "./log.ts";
import type { Logger } from "./log.ts";
import { describeMethods } from "./methods.ts";
import type { Description } from "./protocol.ts";

/**
 * Reports what this machine can do: the callable context paths api accepts, the
 * directory it serves, and a few recent sessions so the console can offer them.
 */
export async function describeMachine(context: Plugin.Context, logger: Logger): Promise<Description> {
	let sessions: Description["sessions"];
	try {
		const page = await context.session.list({ limit: 10, order: "desc" });
		sessions = page.data.map((session) => ({
			id: session.id,
			title: session.title,
			updated: session.time.updated,
		}));
	} catch (error) {
		logger.warn("could not list sessions: " + errorMessage(error));
	}
	return { methods: describeMethods(context), directory: context.location.directory, sessions };
}
