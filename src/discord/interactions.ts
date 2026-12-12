/**
 * The `/eryn` slash command and the buttons and forms Eryn posts.
 *
 * Discord delivers these to the Worker's interaction endpoint, or over the
 * gateway socket when no endpoint is configured. Either way the work is the
 * same: find the guild's server, check the member's Discord permissions, and
 * call that server. Nothing here needs the socket, so the Worker handles its
 * share without queueing behind the gateway object.
 */

import { configuredOrigin, optional } from "../config.ts";
import type { Client } from "../platform/rpc.ts";
import type { Server } from "../server/do.ts";
import { discordRest } from "./api.ts";
import type { DiscordRest } from "./api.ts";
import { DiscordAuthority } from "./authority.ts";
import type { DiscordModal } from "./components.ts";
import { guildBinding } from "./guilds.ts";
import type { DiscordInteraction } from "./socket.ts";

export interface InteractionContext {
	/** The public origin, for the links a reply contains. */
	readonly origin: string | undefined;
	/** A client for one Eryn server, as the caller is allowed to make it. */
	readonly server: (serverId: string) => Client<Server>;
}

function subOptions(interaction: DiscordInteraction) {
	return interaction.data?.options?.[0]?.options ?? [];
}

function optionValue(
	options: readonly { readonly name?: string; readonly value?: unknown }[],
	name: string,
): string | undefined {
	const value = options.find((option) => option.name === name)?.value;

	return typeof value === "string" ? value : undefined;
}

/** Handle one interaction Discord delivered and the caller verified. */
export async function handleInteraction(env: Env, interaction: DiscordInteraction, context: InteractionContext): Promise<void> {
	const rest = discordRest(optional(env, "DISCORD_BOT_TOKEN") ?? "");
	const handler = new Interactions(env, rest, { ...context, origin: configuredOrigin(env) ?? context.origin });

	if (interaction.type === 3) return await handler.component(interaction);
	if (interaction.type === 5) return await handler.modal(interaction);
	if (interaction.type === 2) return await handler.command(interaction);
}

class Interactions {
	constructor(
		private readonly env: Env,
		private readonly rest: DiscordRest,
		private readonly context: InteractionContext,
	) {}

	private async serverFor(guildId: string | undefined): Promise<string | undefined> {
		return guildId ? (await guildBinding(this.env, guildId))?.serverId : undefined;
	}

	private reply(interaction: DiscordInteraction, text: string): Promise<void> {
		return this.rest.interactionReply(interaction.id, interaction.token, text);
	}

	/** Whether the person who ran a slash command holds a capability here. */
	private async mayManage(interaction: DiscordInteraction, guildId: string, capability: "manage" | "send"): Promise<boolean> {
		const actor = interaction.member?.user?.id ?? interaction.user?.id;
		const channelId = interaction.channel_id;

		if (!actor || !channelId) return false;
		const channel = await this.rest.channel(channelId).catch(() => undefined);

		if (!channel) return false;
		const capabilities = await new DiscordAuthority(this.rest, guildId).scopeCapabilities(actor, channel);

		return capabilities[capability];
	}

	async command(interaction: DiscordInteraction): Promise<void> {
		const guildId = interaction.guild_id;
		const name = interaction.data?.name;

		if (name !== "eryn" || !guildId) return;
		const sub = interaction.data?.options?.[0]?.name ?? "help";
		const serverId = await this.serverFor(guildId);
		const origin = this.context.origin;

		if (sub === "setup") {
			const target = serverId
				? origin
					? origin + "/console/servers/" + serverId
					: "(Open the Eryn site to finish setup.)"
				: origin
					? origin + "/console"
					: "(Open the Eryn site to create a server.)";

			return await this.reply(
				interaction,
				serverId ? "Configure this server at " + target : "Connect this Discord server by creating an Eryn server at " + target,
			);
		}

		if (sub === "compact") {
			if (!(await this.mayManage(interaction, guildId, "manage"))) {
				return await this.reply(interaction, "Your Discord permissions do not allow compacting this conversation.");
			}

			if (serverId && interaction.channel_id) await this.context.server(serverId).compact(interaction.channel_id);

			return await this.reply(interaction, "Compacting this conversation.");
		}

		if (sub === "command") {
			if (!(await this.mayManage(interaction, guildId, "manage"))) {
				return await this.reply(interaction, "Your Discord permissions do not allow running commands here.");
			}

			const commandName = optionValue(subOptions(interaction), "name");
			const argumentsText = optionValue(subOptions(interaction), "arguments") ?? "";

			if (!serverId || !commandName || !interaction.channel_id) return await this.reply(interaction, "Name the command to run.");

			const started = await this.context
				.server(serverId)
				.command(interaction.channel_id, commandName, argumentsText)
				.catch(() => false);

			return await this.reply(interaction, started ? "Running " + commandName + "." : "That command could not be started.");
		}

		if (sub === "commands") {
			if (!serverId || !interaction.channel_id) return await this.reply(interaction, "Connect this server first.");

			const commands = await this.context.server(serverId).commands(interaction.channel_id);
			const text = commands.length
				? commands.map((command) => "/eryn command " + command.name).join("\n")
				: "No commands in this project.";

			return await this.reply(interaction, text);
		}

		if (sub === "policy" || sub === "reset") {
			const target = serverId && origin ? origin + "/console/servers/" + serverId : "(Open the Eryn site.)";

			return await this.reply(interaction, "Configure " + sub + " at " + target);
		}

		if (sub === "stop") {
			if (!(await this.mayManage(interaction, guildId, "send"))) {
				return await this.reply(interaction, "Your Discord permissions do not allow stopping runs here.");
			}

			if (serverId && interaction.channel_id) await this.context.server(serverId).interrupt(interaction.channel_id);

			return await this.reply(interaction, "Stopped.");
		}

		await this.reply(interaction, "Eryn is configured from the web app, not with slash commands. Use /eryn setup for a link.");
	}

	/** A button on an approval message. */
	async component(interaction: DiscordInteraction): Promise<void> {
		const customId = interaction.data?.custom_id ?? "";

		if (customId.startsWith("form:")) return await this.formButton(interaction, customId.slice("form:".length));

		const prefix = "approval:";

		if (!customId.startsWith(prefix)) return;
		const [, id, decision] = customId.slice(prefix.length).split(":");

		if (!id || (decision !== "once" && decision !== "always" && decision !== "block")) return;

		const serverId = await this.serverFor(interaction.guild_id);
		const userId = interaction.member?.user?.id ?? interaction.user?.id;

		if (!serverId) return await this.reply(interaction, "This approval is no longer connected.");

		await this.context.server(serverId).approval(id, decision, userId);
		await this.rest.interactionDeferUpdate(interaction.id, interaction.token);
	}

	/** The "Fill form" button opens a Discord modal. */
	private async formButton(interaction: DiscordInteraction, approvalId: string): Promise<void> {
		const serverId = await this.serverFor(interaction.guild_id);

		if (!serverId) return await this.reply(interaction, "This form is no longer connected.");

		const definition = await this.context.server(serverId).formDefinition(approvalId);
		const fields = definition?.fields ?? [];

		if (!definition || fields.length === 0 || fields.length > 5) return await this.reply(interaction, "This form is no longer available.");

		const inputs = fields.map((field) => ({
			type: 4 as const,
			custom_id: field.key,
			label: (field.title ?? field.key).slice(0, 45) || "Answer",
			style: field.type === "string" ? (2 as const) : (1 as const),
			required: field.required,
			max_length: field.type === "string" ? 4_000 : 100,
		}));
		const modal: DiscordModal = {
			custom_id: "form:" + approvalId,
			title: definition.title.slice(0, 45),
			components: inputs.map((input) => ({ type: 1, components: [input] })),
		};

		await this.rest.interactionModal(interaction.id, interaction.token, modal);
	}

	/** A submitted form modal. */
	async modal(interaction: DiscordInteraction): Promise<void> {
		const customId = interaction.data?.custom_id ?? "";

		if (!customId.startsWith("form:")) return;
		const approvalId = customId.slice("form:".length);
		const serverId = await this.serverFor(interaction.guild_id);

		if (!serverId) return;
		const values: Record<string, string> = {};

		for (const row of interaction.data?.components ?? []) {
			for (const component of row.components ?? []) {
				if (typeof component.custom_id === "string" && typeof component.value === "string") {
					values[component.custom_id] = component.value;
				}
			}
		}

		const userId = interaction.member?.user?.id ?? interaction.user?.id;

		await this.context.server(serverId).formSubmit(approvalId, values, userId);
		await this.rest.interactionDeferUpdate(interaction.id, interaction.token);
	}
}