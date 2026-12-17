/**
 * The `/eryn` slash command and the buttons and forms Eryn posts.
 *
 * Discord delivers these to the Worker's interaction endpoint, or over the
 * gateway socket when no endpoint is configured. Either way the work is the
 * same: find the guild's server, check the member's Discord permissions, and
 * call that server. Nothing here needs the socket, so the Worker handles its
 * share without queueing behind the gateway object.
 */

import { optional } from "../config.ts";
import type { Client } from "../platform/rpc.ts";
import type { Server } from "../server/do.ts";
import { discordRest } from "./api.ts";
import type { DiscordRest } from "./api.ts";
import { DiscordAuthority } from "./authority.ts";
import { buttonRow, linkButton } from "./components.ts";
import type { DiscordModal } from "./components.ts";
import { CONNECT_ACTION, IDENTITY_LINK_PATH } from "../mcp/paths.ts";
import { control } from "../control/index.ts";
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
	const handler = new Interactions(env, rest, context);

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

		if (name !== "eryn") return;
		const sub = interaction.data?.options?.[0]?.name ?? "help";

		// Linking is about the person, not this guild, so it works anywhere.
		if (sub === "link") return await this.link(interaction);
		if (sub === "unlink") return await this.unlink(interaction);
		if (!guildId) return;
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

		if (sub === "connect") return await this.connectMenu(interaction, serverId);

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
		if (customId.startsWith(CONNECT_ACTION)) return await this.connectButton(interaction, customId.slice(CONNECT_ACTION.length));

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

/**
	 * A Connect button under Eryn's request for a personal account.
	 *
	 * The answer is ephemeral and the link is made for whoever pressed, so the
	 * one link that can attach an account to a person is only ever seen by
	 * that person.
	 */
	private async connectButton(interaction: DiscordInteraction, linkId: string): Promise<void> {
		const serverId = await this.serverFor(interaction.guild_id);
		const userId = interaction.member?.user?.id ?? interaction.user?.id;

		if (!serverId || !userId || !linkId) return await this.reply(interaction, "This button is no longer connected.");

		const target = await this.context
			.server(serverId)
			.connectForDiscordUser(linkId, userId)
			.catch(() => undefined);

		if (!target) return await this.reply(interaction, "That MCP server is no longer available here.");

		const text = target.connected
			? "Your " + target.title + " account is already connected. Sign in again only if you want to switch accounts."
			: "Sign in to " + target.title + " to connect your account. This link is only for you and works for 15 minutes.";

		await this.rest.interactionReply(interaction.id, interaction.token, text, {
			components: [buttonRow([linkButton((target.connected ? "Reconnect " : "Connect ") + target.title, target.url)])],
		});
	}

/**
	 * `/eryn link`: link the caller's Discord account to their Eryn account.
	 *
	 * Discord has proved who ran the command, so the answer is a one-time link
	 * that finishes in the browser. It is ephemeral, so nobody else can use it.
	 */
	private async link(interaction: DiscordInteraction): Promise<void> {
		const person = interaction.member?.user ?? interaction.user;

		if (!person?.id) return await this.reply(interaction, "Eryn could not tell who ran that.");

		const origin = this.context.origin;
		const claim = await control(this.env)
			.startIdentityClaim("discord", person.id, person.global_name ?? person.username)
			.catch(() => undefined);

		if (!claim || !origin) return await this.reply(interaction, "Eryn could not start linking right now. Try again in a minute.");

		if (claim.status === "linked") {
			return await this.reply(
				interaction,
				"Your Discord account is already linked to an Eryn account. Run /eryn unlink first to move it to another one.",
			);
		}

		await this.rest.interactionReply(
			interaction.id,
			interaction.token,
			"Open this link to link your Discord account to your Eryn account. It is only for you, works once, and expires in 15 minutes.",
			{ components: [buttonRow([linkButton("Link my account", origin + IDENTITY_LINK_PATH + claim.token)])] },
		);
	}

/** `/eryn unlink`: Discord has proved who ran it, so the link is removed at once. */
	private async unlink(interaction: DiscordInteraction): Promise<void> {
		const person = interaction.member?.user ?? interaction.user;

		if (!person?.id) return await this.reply(interaction, "Eryn could not tell who ran that.");

		const removed = await control(this.env)
			.unlinkIdentity("discord", person.id)
			.catch(() => undefined);

		if (removed === undefined) return await this.reply(interaction, "Eryn could not unlink right now. Try again in a minute.");

		await this.reply(
			interaction,
			removed
				? "Unlinked. Your messages no longer speak as your Eryn account."
				: "Your Discord account is not linked to an Eryn account.",
		);
	}

	/** `/eryn connect`: the personal MCP servers here, each with a link for the caller. */
	private async connectMenu(interaction: DiscordInteraction, serverId: string | undefined): Promise<void> {
		const userId = interaction.member?.user?.id ?? interaction.user?.id;

		if (!serverId || !userId) return await this.reply(interaction, "Connect this Discord server to Eryn first.");

		const targets = await this.context
			.server(serverId)
			.connectMenuForDiscordUser(userId)
			.catch(() => []);

		if (targets.length === 0) return await this.reply(interaction, "This server has no personal MCP servers to connect.");

		// Discord allows five rows of five buttons on one message.
		const shown = targets.slice(0, 25);
		const rows = [];

		for (let index = 0; index < shown.length; index += 5) {
			rows.push(
				buttonRow(
					shown
						.slice(index, index + 5)
						.map((target) => linkButton((target.connected ? "✓ " : "Connect ") + target.title, target.url)),
				),
			);
		}

		const lines = shown.map((target) => (target.connected ? "✓ " : "• ") + target.title + (target.connected ? " (connected)" : ""));

		await this.rest.interactionReply(
			interaction.id,
			interaction.token,
			"Your accounts on this server. These links are only for you and work for 15 minutes.\n" + lines.join("\n"),
			{ components: rows },
		);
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