/**
 * Every product analytics event, in one place.
 *
 * Naming scheme: `<product>_<object>_<past tense verb>`, all lower snake case.
 *
 * - `eryn_` is the product: the console, agent, and messaging surfaces.
 * - `landing_` is the marketing page, which reports as its own surface.
 * - the object is singular unless the event is about a whole collection.
 * - the verb is the change that happened, in the past tense: created, updated,
 *   deleted, connected, started, completed, failed, requested, answered.
 *
 * Properties are coarse values or opaque identifiers only. Message text,
 * prompts, replies, attachments, email addresses, phone numbers, usernames,
 * channel names, URLs, tokens, configuration text, tool arguments, and raw
 * Discord identifiers never go in an event.
 *
 * Add new events here first so `capture` can check the name and properties at
 * compile time. A rename changes the event's identity, so it belongs in one PR
 * with every call site rather than as a local edit.
 */

/** The value a property may carry: primitives only, so nothing can smuggle content out. */
export type AnalyticsValue = string | number | boolean | undefined;

/** The properties each event may carry. Optional fields are omitted when unset. */
export interface AnalyticsPropertiesMap {
	// --- Sign-in and account -------------------------------------------------
	/** A person asked for an email login code. */
	eryn_login_started: { existing_user: boolean; delivered: boolean };
	/** A code was exchanged for a browser session. */
	eryn_login_completed: { method: "email"; new_user: boolean };
	/** A login attempt was refused. The subject is the account or a pseudonym. */
	eryn_login_failed: { reason: "invalid_code" | "expired_code" | "too_many_attempts" | "code_reused" };
	/** A browser session was ended on purpose. */
	eryn_logout_completed: { method: "browser" };
	/** A person started proving an external identity. */
	eryn_identity_link_started: { kind: "discord" | "imessage" };
	/** An external identity now speaks for an account. */
	eryn_identity_linked: { kind: "discord" | "imessage" };
	/** An external identity no longer speaks for an account. */
	eryn_identity_unlinked: { kind: "discord" | "imessage" };

	// --- Servers -------------------------------------------------------------
	/** The console's server list was opened. */
	eryn_console_viewed: { servers: number };
	/** One page of a server's console was opened. */
	eryn_server_viewed: { section: string };
	/** The account page was opened. */
	eryn_account_viewed: Record<string, never>;
	eryn_server_created: Record<string, never>;
	/** General settings were saved. */
	eryn_server_updated: { name_changed: boolean; timezone_changed: boolean };
	eryn_server_deleted: Record<string, never>;
	/** The model that answers in this server's conversations. */
	eryn_model_selected: { provider?: string; model: string };
	eryn_experiment_settings_updated: { reply_gate: boolean; fast_tools: boolean };
	eryn_files_reset: { files_removed: number };

	// --- Inference providers -------------------------------------------------
	eryn_provider_connected: { provider: string; method: "key" | "oauth" };
	eryn_provider_disconnected: { provider: string };
	eryn_provider_oauth_started: { provider: string };
	eryn_provider_oauth_cancelled: { provider: string };
	eryn_provider_activated: { provider: string };

	// --- MCP servers ---------------------------------------------------------
	eryn_mcp_server_added: { scope: "shared" | "personal"; auth: string; source?: string };
	eryn_mcp_server_updated: { scope: "shared" | "personal" };
	eryn_mcp_server_enabled: { scope: "shared" | "personal" };
	eryn_mcp_server_disabled: { scope: "shared" | "personal" };
	/** Credentials were forgotten but the row remains. */
	eryn_mcp_server_disconnected: { scope: "shared" | "personal" };
	/** The server row was deleted. */
	eryn_mcp_server_deleted: { scope: "shared" | "personal" };
	eryn_mcp_server_tested: { success: boolean };
	eryn_mcp_personal_connected: Record<string, never>;
	eryn_mcp_personal_disconnected: Record<string, never>;
	eryn_mcp_oauth_started: { scope: "shared" | "personal" };
	eryn_mcp_oauth_completed: { scope: "shared" | "personal" };
	eryn_mcp_tool_called: { tool: string; success: boolean };
	eryn_mcp_trigger_called: { tool: string; success: boolean };
	eryn_mcp_event_stream_opened: { filtered: boolean };

	// --- Configuration and plugins ------------------------------------------
	eryn_configuration_saved: { plugins: number };
	eryn_configuration_reloaded: Record<string, never>;
	eryn_plugin_added: Record<string, never>;
	eryn_plugin_removed: Record<string, never>;
	/** Every configured plugin was fetched again. */
	eryn_plugin_updated: Record<string, never>;

	// --- Triggers ------------------------------------------------------------
	eryn_trigger_created: { kind: "mcp" | "webhook" };
	eryn_trigger_updated: Record<string, never>;
	eryn_trigger_deleted: Record<string, never>;
	eryn_webhook_received: { created: boolean };
	eryn_trigger_prompted: { wait: boolean };

	// --- Connections and conversations --------------------------------------
	eryn_connection_created: { provider: string; scope: string };
	eryn_connection_updated: {
		provider: string;
		field: "name" | "note" | "scope" | "credentials" | "fallback-role" | "role-mapping";
	};
	eryn_connection_deleted: { provider: string };
	eryn_connection_oauth_started: { provider: "discord" };
	eryn_conversation_attached: { provider: string };
	eryn_conversation_detached: Record<string, never>;
	eryn_conversation_interrupted: Record<string, never>;
	eryn_conversation_compacted: Record<string, never>;
	eryn_command_invoked: { command: string };
	eryn_automation_paused: Record<string, never>;
	eryn_automation_resumed: Record<string, never>;
	eryn_automation_deleted: Record<string, never>;
	eryn_thread_created: { provider: string };

	// --- Messages and agent turns -------------------------------------------
	eryn_message_received: { provider: string; attachments: number; addressed: boolean };
	eryn_message_sent: { provider: string; success: boolean; attachments: number; error_class?: string };
	eryn_message_gate_bypassed: { provider: string; reason: string };
	eryn_message_withheld: { provider: string; probability: number; failed: boolean };
	eryn_fast_path_handled: { tool: string; confidence: number };
	eryn_fast_path_skipped: { tool?: string; reason: string };
	eryn_fast_path_failed: { tool: string; error_class: string };
	eryn_tool_denied: { tool: string };
	eryn_file_shared: { mime: string; size: number };
	eryn_file_downloaded: { success: true; mime: string };
	eryn_approval_requested: { tool: string };
	eryn_approval_answered: { tool: string; decision: string };
	eryn_form_requested: Record<string, never>;
	eryn_form_submitted: Record<string, never>;

	// --- Access policy -------------------------------------------------------
	eryn_member_invited: { role: string };
	eryn_member_role_updated: { role: string };
	eryn_member_removed: Record<string, never>;
	eryn_default_role_updated: { role: string };
	eryn_role_created: Record<string, never>;
	eryn_role_updated: Record<string, never>;
	eryn_role_deleted: Record<string, never>;
	eryn_role_moved: { direction: "up" | "down" };
	eryn_discord_role_mapped: { role: string };
	eryn_discord_role_unmapped: Record<string, never>;
	eryn_discord_everyone_role_updated: { role?: string };
	eryn_connection_fallback_role_updated: { role?: string };
	eryn_conversation_rules_updated: { rules: number };

	// --- Machines ------------------------------------------------------------
	eryn_machine_pairing_started: Record<string, never>;
	eryn_machine_connected: { platform: string };
	eryn_machine_approved: Record<string, never>;
	eryn_machine_denied: Record<string, never>;
	eryn_machine_renamed: Record<string, never>;
	eryn_machine_revoked: Record<string, never>;
	eryn_machine_job_cancelled: Record<string, never>;
	eryn_machine_server_access_updated: { servers: number };

	// --- Marketing page ------------------------------------------------------
	landing_app_clicked: { location?: string };
	landing_deploy_clicked: { location?: string };
	landing_repository_clicked: { location?: string };
}

/** Every event name, derived from the property map. */
export type AnalyticsEvent = keyof AnalyticsPropertiesMap;

/** The properties for one event. */
export type AnalyticsProperties<E extends AnalyticsEvent> = AnalyticsPropertiesMap[E];
