/** Copy shared by every landing variant, so the styles differ and the claims don't. */

import type { IconName } from "./icons";

export const REPOSITORY = "https://github.com/oscartbeaumont/eryn";
export const DEPLOY = `https://deploy.workers.cloudflare.com/?url=${REPOSITORY}`;
export const CONSOLE = "/console";

export const TAGLINE = "Your personal agent, wherever you are";

export const SUMMARY =
	"Eryn is a hosted OpenCode agent you can reach from Discord or iMessage. Connect your own inference, give it a workspace, and it keeps working between conversations.";

export interface Feature {
	readonly icon: IconName;
	readonly title: string;
	readonly body: string;
	/** A short label for the console area it lives in. */
	readonly area: string;
	/** Something you might say to the agent that uses it. */
	readonly example: string;
}

export const FEATURES: readonly Feature[] = [
	{
		icon: "message",
		title: "One agent, every surface",
		body: "Discord and iMessage are providers, not the product. Connect either one and the same agent answers in both.",
		area: "Connections",
		example: "@eryn pick this up in my DMs",
	},
	{
		icon: "key",
		title: "Your models, your bill",
		body: "Connect any inference provider OpenCode supports and choose the model each server thinks with.",
		area: "Inference",
		example: "use the cheaper model for summaries",
	},
	{
		icon: "file",
		title: "A real workspace",
		body: "Every conversation gets its own OpenCode project. Files, skills, and notes stay put between chats.",
		area: "Workspace",
		example: "add this to the trip notes",
	},
	{
		icon: "plug",
		title: "Bring your own MCP",
		body: "Link shared MCP servers, or personal ones that run with the account of whoever is talking.",
		area: "MCP",
		example: "what's on my Linear board?",
	},
	{
		icon: "shield",
		title: "Access as OpenCode rules",
		body: "Roles are OpenCode permission rules. When a tool needs approval, the agent asks right in the chat.",
		area: "Access",
		example: "Allow once · Always · Block",
	},
	{
		icon: "terminal",
		title: "Your own machines",
		body: "Pair a computer and the agent can hand it work. Opt-in, per server, and revocable at any time.",
		area: "Machines",
		example: "run the tests on my desktop",
	},
];

export interface Step {
	readonly title: string;
	readonly body: string;
}

/** Mirrors the console's Overview setup checklist. */
export const STEPS: readonly Step[] = [
	{
		title: "Create a server",
		body: "Sign in with an email code and create a server in the console.",
	},
	{
		title: "Connect a channel",
		body: "Add the bot to a Discord guild, or enter SendBlue keys for an iMessage number.",
	},
	{
		title: "Choose a model",
		body: "Paste a key for your inference provider and pick the model the agent uses.",
	},
	{
		title: "Decide who may talk",
		body: "Add members or map Discord roles. Everyone else starts on Blocked.",
	},
];

export const FOOTER_LINKS = [
	{ label: "Terms", href: "/terms" },
	{ label: "Privacy", href: "/privacy" },
	{ label: "Contact", href: "mailto:oscar@otbeaumont.me" },
	{ label: "GitHub", href: REPOSITORY },
] as const;

export const VARIANTS = [
	{ id: "1", name: "Console" },
	{ id: "2", name: "Silver" },
	{ id: "3", name: "Chat" },
	{ id: "4", name: "Blueprint" },
	{ id: "5", name: "Paper" },
	{ id: "6", name: "Thread" },
	{ id: "7", name: "Dossier" },
	{ id: "8", name: "Margin" },
] as const;