/**
 * The login email, as subject, plain text and HTML.
 *
 * Mail clients strip modern CSS and often block remote images, so the HTML is
 * a table with inline styles, one absolute image URL and a text alternative.
 * The logo is loaded from the deployment's own origin: a relative path has
 * nothing to resolve against inside a mailbox.
 *
 * The HTML asks iOS Mail not to reformat the message or rescale its text, and
 * declares that it only supports a light colour scheme: every surface is a
 * fixed light colour, so dark-mode auto-inversion can change the text without
 * changing the backgrounds behind it. A dark variant would need its own
 * bulletproof styles for every client, so the email stays light on purpose.
 */

import { BRAND, DEFAULT_PUBLIC_ORIGIN } from "../public.ts";

export interface LoginEmail {
	readonly subject: string;
	readonly text: string;
	readonly html: string;
}

export interface LoginEmailInput {
	readonly to: string;
	readonly code: string;
	/** The deployment's public origin, without a trailing slash. */
	readonly origin?: string;
}

/** Escape a value interpolated into the HTML body. */
function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";

/** Build the login code email, with the sender-independent Eryn branding. */
export function loginEmail(input: LoginEmailInput): LoginEmail {
	const origin = (input.origin ?? DEFAULT_PUBLIC_ORIGIN).replace(/\/$/, "");
	const host = origin.replace(/^https?:\/\//, "");
	const logo = origin + BRAND.emailLogo;
	const code = escapeHtml(input.code);
	const to = escapeHtml(input.to);

	const subject = `Your Eryn login code: ${input.code}`;
	const text = `Your Eryn login code is ${input.code}.

Enter it to finish signing in to Eryn. It expires in 10 minutes.

If you didn't ask to sign in, you can ignore this email.

${origin}`;

	const html = `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,address=no,email=no,date=no">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f5f4;-webkit-text-size-adjust:100%;text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your code expires in 10 minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f5f4" style="background-color:#f5f5f4;-webkit-text-size-adjust:100%;text-size-adjust:100%;">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" border="0" style="width:480px;max-width:480px;background-color:#ffffff;border:1px solid #e7e5e4;border-radius:16px;">
<tr><td style="padding:32px 32px 8px 32px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td><img src="${logo}" width="44" height="44" alt="Eryn" style="display:block;width:44px;height:44px;border:0;border-radius:11px;"></td>
<td aria-hidden="true" style="padding-left:12px;font-family:${FONT};font-size:19px;font-weight:600;letter-spacing:-0.2px;color:#171717;">Eryn</td>
</tr></table>
</td></tr>
<tr><td style="padding:24px 32px 0 32px;">
<h1 style="margin:0;font-family:${FONT};font-size:24px;line-height:1.3;font-weight:600;letter-spacing:-0.4px;color:#171717;">Your login code</h1>
<p style="margin:8px 0 0 0;font-family:${FONT};font-size:15px;line-height:1.6;color:#57534e;">Enter this code to finish signing in to Eryn.</p>
</td></tr>
<tr><td style="padding:24px 32px 0 32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td align="center" style="padding:16px 12px;background-color:#f5f5f4;border-radius:12px;font-family:${MONO};font-size:32px;line-height:1.2;font-weight:600;letter-spacing:6px;color:#171717;">${code}</td></tr>
</table>
</td></tr>
<tr><td style="padding:16px 32px 32px 32px;font-family:${FONT};font-size:15px;line-height:1.6;color:#57534e;">It expires in 10 minutes.</td></tr>
<tr><td style="border-top:1px solid #f0efed;padding:20px 32px;font-family:${FONT};font-size:13px;line-height:1.6;color:#78716c;">You received this because someone asked to sign in to Eryn with ${to}. If it wasn't you, you can ignore this email.</td></tr>
</table>
<p style="margin:20px 0 0 0;font-family:${FONT};font-size:12px;line-height:1.6;color:#6f6963;"><a href="${origin}" style="color:#6f6963;text-decoration:underline;">${host}</a></p>
</td></tr>
</table>
</body>
</html>`;

	return { subject, text, html };
}
