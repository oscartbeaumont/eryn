/**
 * Sending the login code.
 *
 * The hosted deployment uses Cloudflare Email Service through the EMAIL
 * binding. A fork without that binding can still use Resend; without either,
 * no email is sent and the code is never logged.
 */

import { log, optional } from "../config.ts";

export interface Mailer {
	/** Whether a real message was sent, rather than logged. */
	send(input: { to: string; code: string }): Promise<{ sent: boolean; error?: string }>;
}

interface Sender {
	readonly email: string;
	readonly name?: string;
}

/** Split `Name <address>` into the shape both providers accept. */
function parseSender(value: string): Sender {
	const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(value);

	if (!match?.[2]) return { email: value.trim() };

	return { email: match[2].trim(), name: match[1]?.trim() || undefined };
}

async function postResend(apiKey: string, from: string, to: string, code: string): Promise<Response> {
	return await fetch("https://api.resend.com/emails", {
		method: "POST",
		headers: {
			authorization: `Bearer ${apiKey}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({
			from,
			to: [to],
			subject: `Your Eryn login code: ${code}`,
			text: `Your Eryn login code is ${code}. It expires in 10 minutes.`,
			html: `<p>Your Eryn login code is <strong>${code}</strong>.</p><p>It expires in 10 minutes.</p>`,
		}),
	});
}

/** Build the mailer this deployment can use. */
export function mailer(env: Env): Mailer {
	const apiKey = optional(env, "RESEND_API_KEY");
	const from = (env.EMAIL_FROM as string | undefined) ?? "Eryn <login@eryn.otbeaumont.me>";
	const sender = parseSender(from);

	return {
		async send({ to, code }) {
			const subject = `Your Eryn login code: ${code}`;
			const text = `Your Eryn login code is ${code}. It expires in 10 minutes.`;
			const html = `<p>Your Eryn login code is <strong>${code}</strong>.</p><p>It expires in 10 minutes.</p>`;

			if (env.EMAIL) {
				try {
					const from = sender.name ? { email: sender.email, name: sender.name } : sender.email;
					const result = await env.EMAIL.send({ from, to, subject, text, html });

					log("auth", "Cloudflare Email accepted the login email: " + (result.messageId ?? "no message id"));

					return { sent: true };
				} catch (error) {
					log("auth", "Cloudflare Email refused the login email: " + String(error).slice(0, 200));
					if (!apiKey) return { sent: false, error: "The login email could not be sent." };
				}
			}

			if (!apiKey) {
				log("auth", "No email provider is configured, so no sign-in code was sent");

				return { sent: false };
			}

			try {
				const response = await postResend(apiKey, from, to, code);

				if (response.ok) return { sent: true };
				const body = await response.text().catch(() => "");

				log("auth", `Resend refused the login email: HTTP ${response.status} ${body.slice(0, 200)}`);

				return { sent: false, error: "The login email could not be sent." };
			} catch (error) {
				log("auth", `Resend request failed: ${String(error)}`);

				return { sent: false, error: "The login email could not be sent." };
			}
		},
	};
}
