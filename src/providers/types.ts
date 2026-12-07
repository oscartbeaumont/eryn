/**
 * The one interface a messaging surface has to implement.
 *
 * Inbound is normalised by the provider's webhook or socket into an
 * {@link InboundMessage} and handed to the Server's `/inbound` route. Outbound
 * is this interface. Everything above it — Hub, the agent, its tools, MCP
 * events — sees the same shape whether the conversation is Discord or
 * iMessage, and asks the provider rather than checking which one it is.
 */

import type { Attachment, ProviderKind } from "../core/schema.ts";

/**
 * A button the reader can press. A surface without buttons ignores it, so a
 * message carrying actions must also say in its text how to answer.
 */
export interface MessageAction {
	/** Comes back to the surface's interaction handler unchanged. */
	readonly id: string;
	readonly label: string;
	readonly style?: "primary" | "secondary" | "danger";
}

export interface SendInput {
	readonly channel: string;
	readonly text: string;
	readonly attachments?: readonly Attachment[];
	readonly replyTo?: string;
	readonly actions?: readonly MessageAction[];
}

export interface SendResult {
	readonly id?: string;
}

/** A channel or thread as a surface lists it. */
export interface ChannelRef {
	readonly id: string;
	readonly name?: string;
}

/**
 * What a speaker may do in a channel by the surface's own permissions.
 *
 * Eryn acts with the bot's credentials, so the surface only enforces what the
 * bot may do. A provider with its own permission model answers whether the
 * person behind the turn may do it too.
 */
export type Capability = "read" | "send" | "react" | "manage" | "createThread";

/** Optional operations. Hub reports an absent one as unsupported on that surface. */
export interface ProviderOperations {
	react(channel: string, messageId: string, emoji: string): Promise<void>;
	edit(channel: string, messageId: string, text: string): Promise<void>;
	remove(channel: string, messageId: string): Promise<void>;
	pin(channel: string, messageId: string): Promise<void>;
	startThread(channel: string, title: string): Promise<ChannelRef>;
	archiveThread(thread: string): Promise<void>;
	joinThread(thread: string): Promise<void>;
	leaveThread(thread: string): Promise<void>;
	/** Channels or threads the speaker can see. */
	list(kind: "channels" | "threads", speakerId: string): Promise<ChannelRef[]>;
	/** A channel in this server's scope, or undefined when there is none. */
	lookup(channel: string): Promise<ChannelRef | undefined>;
}

export interface MessagingProvider {
	readonly kind: ProviderKind;
	send(input: SendInput): Promise<SendResult>;
	/**
	 * Whether a speaker holds a capability in a channel by the surface's own
	 * permissions. A surface without its own permission model omits this, and
	 * the server policy alone decides.
	 */
	allows?(speakerId: string, channel: string, capability: Capability): Promise<boolean>;
	readonly operations: Partial<ProviderOperations>;
}