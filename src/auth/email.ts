/**
 * Sending the login code.
 *
 * Every deployment sends through Cloudflare Email Service using the EMAIL
 * binding. Without that binding no email is sent and the code is never logged.
 */

import { log, optional } from "../config.ts";
import { loginEmail } from "./email-template.ts";

export interface Mailer {
	/** Whether a real message was sent, rather than logged. */
	send(input: { to: string; code: string }): Promise<{ sent: boolean; error?: string }>;
}

interface Sender {
	readonly email: string;
	readonly name?: string;
}

/** Split `Name <address>` into the shape Cloudflare Email accepts. */
function parseSender(value: string): Sender {
	const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(value);

	if (!match?.[2]) return { email: value.trim() };

	return { email: match[2].trim(), name: match[1]?.trim() || undefined };
}

/**
 * Build the mailer this deployment can use.
 *
 * `origin` is the request's own origin. It addresses the logo and the link in
 * the message, so a deployment never has to be told its own URL.
 */
export function mailer(env: Env, origin?: string): Mailer {
	const from = optional(env, "EMAIL_FROM") ?? "Eryn <login@eryn.otbeaumont.me>";
	const sender = parseSender(from);

	return {
		async send({ to, code }) {
			const email = loginEmail({ to, code, origin });

			if (!env.EMAIL) {
				log("auth", "No email service is configured, so no sign-in code was sent");

				return { sent: false };
			}

			try {
				const from = sender.name ? { email: sender.email, name: sender.name } : sender.email;
				const result = await env.EMAIL.send({ from, to, subject: email.subject, text: email.text, html: email.html });

				log("auth", "Cloudflare Email accepted the login email: " + (result.messageId ?? "no message id"));

				return { sent: true };
			} catch (error) {
				log("auth", "Cloudflare Email refused the login email: " + String(error).slice(0, 200));

				return { sent: false, error: "The login email could not be sent." };
			}
		},
	};
}
