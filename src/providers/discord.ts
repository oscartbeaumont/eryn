/**
 * Discord, using the deployment's single bot token.
 *
 * A provider is built for one guild: the guild an Eryn server bound. Every
 * operation and permission check stays inside it, so a channel id from another
 * guild the bot happens to be in is treated as unknown.
 */

import { optional } from "../config.ts";
import { MAX_CONTENT, MAX_FILE_BYTES, MAX_FILES, discordRest } from "../discord/api.ts";
import type { DiscordRest, DiscordUpload } from "../discord/api.ts";
import { DiscordAuthority } from "../discord/authority.ts";
import { actionButton, buttonRow } from "../discord/components.ts";
import type { DiscordComponent } from "../discord/components.ts";
import { externalFetch } from "../http.ts";
import type { Capability, MessageAction, MessagingProvider, SendInput, SendResult } from "./types.ts";

const fetchExternal = externalFetch(30_000);

/** What a send may attach, and what had to be left out. */
interface OutboundFiles {
	files: DiscordUpload[];
	/** Files over {@link MAX_FILE_BYTES}, which Discord would reject outright. */
	tooLarge: number;
	/** Files past {@link MAX_FILES}, which a single message cannot carry. */
	tooMany: number;
}

/**
 * Download the files a send carries, within what one Discord message allows.
 *
 * Discord rejects the whole upload when one part is too large, so a file is
 * dropped — and counted, so the caller can say so — rather than failing the
 * text message with it.
 */
async function filesOf(input: SendInput): Promise<OutboundFiles> {
	const files: DiscordUpload[] = [];
	let tooLarge = 0;
	let tooMany = 0;

	for (const attachment of input.attachments ?? []) {
		if (files.length >= MAX_FILES) {
			tooMany += 1;
			continue;
		}

		try {
			const response = await fetchExternal(attachment.url);

			if (!response.ok) continue;

			const declared = Number(response.headers.get("content-length"));

			if (Number.isFinite(declared) && declared > MAX_FILE_BYTES) {
				await response.body?.cancel().catch(() => undefined);
				tooLarge += 1;
				continue;
			}

			const data = new Uint8Array(await response.arrayBuffer());

			if (data.byteLength > MAX_FILE_BYTES) {
				tooLarge += 1;
				continue;
			}

			files.push({
				filename: attachment.name ?? `attachment-${files.length + 1}`,
				data,
			});
		} catch {
			// A file that cannot be fetched is omitted; the text still sends.
		}
	}

	return { files, tooLarge, tooMany };
}

/**
 * Split text into messages Discord will accept.
 *
 * A break is taken at a paragraph, then a line, and only mid-content when one
 * run has no break inside the limit at all.
 */
function chunkText(text: string, limit = MAX_CONTENT): string[] {
	if (text.length <= limit) return [text];

	const chunks: string[] = [];
	let rest = text;

	while (rest.length > limit) {
		const window = rest.slice(0, limit);
		const paragraph = window.lastIndexOf("\n\n");
		const line = window.lastIndexOf("\n");
		const cut = paragraph > 0 ? paragraph : line > 0 ? line : limit;

		chunks.push(rest.slice(0, cut).trimEnd());
		rest = rest.slice(cut).trimStart();
	}

	if (rest) chunks.push(rest);

	return chunks.length ? chunks : [""];
}

/** A note for the text when part of an upload was left out. */
function note(count: number, reason: string): string | undefined {
	if (count === 0) return undefined;

	return `(${count} file${count === 1 ? "" : "s"} ${reason})`;
}

const STYLES = { primary: 1, secondary: 2, danger: 4 } as const;

/** Neutral message actions as Discord button rows of up to five. */
function components(actions: readonly MessageAction[] | undefined): DiscordComponent[] | undefined {
	if (!actions?.length) return undefined;
	const rows: DiscordComponent[] = [];

	for (let index = 0; index < actions.length; index += 5) {
		rows.push(
			buttonRow(
				actions.slice(index, index + 5).map((action) => actionButton(action.label, action.id, STYLES[action.style ?? "secondary"])),
			),
		);
	}

	return rows;
}

/** Text and announcement channels: the ones a conversation can happen in. */
const TEXT_TYPES = new Set([0, 5]);

/**
 * The permission cache for each guild this isolate serves. A server's object
 * serves one guild, so in practice this holds one entry per object.
 */
const authorities = new Map<string, DiscordAuthority>();

function authorityFor(rest: DiscordRest, guildId: string): DiscordAuthority {
	let authority = authorities.get(guildId);

	if (!authority) {
		authority = new DiscordAuthority(rest, guildId);
		authorities.set(guildId, authority);
	}

	return authority;
}

export function discordProvider(env: Env, guildId: string): MessagingProvider {
	const token = optional(env, "DISCORD_BOT_TOKEN") ?? "";
	const rest = discordRest(token);

	return {
		kind: "discord",
		async send(input): Promise<SendResult> {
			if (!token) throw new Error("DISCORD_BOT_TOKEN is not configured");

			const { files, tooLarge, tooMany } = await filesOf(input);
			// A skipped file is explained in the text, because the reply itself
			// is what the reader is looking at.
			const text = [
				input.text,
				note(tooLarge, "too large to send"),
				note(tooMany, `not sent: a message carries at most ${MAX_FILES}`),
			]
				.filter((part): part is string => part !== undefined && part.length > 0)
				.join("\n\n");

			let id: string | undefined;

			// The first chunk carries the reply reference, the buttons, and the
			// files; the rest continue the same reply as plain messages.
			for (const [index, chunk] of chunkText(text).entries()) {
				const message = await rest.sendMessage(input.channel, chunk, {
					replyTo: index === 0 ? input.replyTo : undefined,
					components: index === 0 ? components(input.actions) : undefined,
					files: index === 0 ? files : undefined,
				});

				id ??= message.id;
			}

			return id === undefined ? {} : { id };
		},
		// A turn makes several checks against one guild, so they share a cache.
		async allows(speakerId: string, channel: string, capability: Capability): Promise<boolean> {
			const found = await rest.channel(channel).catch(() => undefined);

			// A channel elsewhere is not this server's to grant, whatever the member may do there.
			if (found?.guild_id !== guildId) return false;

			return (await authorityFor(rest, guildId).scopeCapabilities(speakerId, found))[capability];
		},
		operations: {
			react: (channel, messageId, emoji) => rest.addReaction(channel, messageId, emoji),
			edit: (channel, messageId, text) => rest.editMessage(channel, messageId, text),
			remove: (channel, messageId) => rest.deleteMessage(channel, messageId),
			pin: (channel, messageId) => rest.pinMessage(channel, messageId),
			async startThread(channel, title) {
				const thread = await rest.startThread(channel, title);

				return { id: thread.id, name: title };
			},
			archiveThread: (thread) => rest.setThreadArchived(thread, true),
			joinThread: (thread) => rest.joinThread(thread),
			leaveThread: (thread) => rest.leaveThread(thread),
			async list(kind, speakerId) {
				const listed =
					kind === "channels"
						? (await rest.guildChannels(guildId)).filter((channel) => TEXT_TYPES.has(channel.type ?? 0))
						: await rest.activeThreads(guildId);
				const visible = await authorityFor(rest, guildId).filterVisible(speakerId, listed);

				return visible.map((channel) => ({ id: channel.id, name: channel.name ?? "" }));
			},
			async lookup(channel) {
				const found = await rest.channel(channel);

				if (found?.guild_id !== guildId) return undefined;

				return found.name ? { id: found.id, name: found.name } : { id: found.id };
			},
		},
	};
}
