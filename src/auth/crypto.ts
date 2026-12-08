/** Small hashing helpers for login and identity-link codes. */

const encoder = new TextEncoder();

async function sha256(value: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Normalise and hash an email for storage keys and rate limits. */
export function normaliseEmail(email: string): string {
	return email.trim().toLowerCase();
}

export async function emailKey(email: string): Promise<string> {
	return await sha256(normaliseEmail(email));
}

async function hmac(secret: string, value: string): Promise<string> {
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));

	return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Hash a login code with its email, so a code cannot be replayed elsewhere. */
export async function codeHash(email: string, code: string, secret: string): Promise<string> {
	return await hmac(secret, `${normaliseEmail(email)}:${code}`);
}

/** Hash an identity link code with its number, so a code texted from one number cannot prove another. */
export async function identityCodeHash(number: string, code: string, secret: string): Promise<string> {
	return await hmac(secret, `${number}:${code}`);
}

/** A six-digit numeric code, generated from a uniform random integer. */
export function numericCode(): string {
	const value = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	return String(value % 1_000_000).padStart(6, "0");
}
