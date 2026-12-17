/** Routes and lifetime for an external MCP sign-in. */

export const MCP_START_PATH = "/mcp/start";

/** A prompt trigger's Streamable HTTP MCP endpoint, followed by its token. */
export const MCP_TRIGGER_PATH = "/mcp/trigger/";

/** A webhook trigger: `/webhooks/agent/<server>/<trigger>/<secret>`. */
export const WEBHOOK_TRIGGER_PATH = "/webhooks/agent/";

export const MCP_CALLBACK_PATH = "/mcp/callback";

/** Where a link sent in chat opens: `/connect/<serverId>/<token>`. */
export const CONNECT_PATH = "/connect/";

/** A Connect button's id: this prefix, then the personal link it connects. */
export const CONNECT_ACTION = "mcp-connect:";

export const AUTH_TTL_MS = 15 * 60_000;

/** Where a link to claim a messaging identity opens: `/link/<token>`. */
export const IDENTITY_LINK_PATH = "/link/";
