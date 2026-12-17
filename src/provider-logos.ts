/**
 * Provider logos from the models.dev index OpenCode uses.
 *
 * The console renders a logo as a CSS mask, so it takes the tile's muted colour.
 * Serving the SVG from this Worker keeps the browser off the third-party host
 * and lets a missing logo fall back to the generic key mark instead of a broken
 * image. Responses are cached at the edge.
 */

const LOGO_BASE = "https://models.opencode.ai/logos/";
const FALLBACK_LOGO_BASE = "https://models.dev/logos/";
const LOGO_PATH = "/api/provider-logos/";
const PROVIDER_ID = /^[A-Za-z0-9._-]{1,64}$/;
const MAX_LOGO_BYTES = 64 * 1024;

const FALLBACK_SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 4l3 3M14 6l3 3"/></svg>';

const LOGO_HEADERS = {
	"content-type": "image/svg+xml; charset=utf-8",
	"cache-control": "public, max-age=86400, stale-while-revalidate=604800",
};

/** The URL the console masks into a provider tile. */
export function providerLogoPath(id: string): string {
	return LOGO_PATH + encodeURIComponent(id) + ".svg";
}

export function isProviderLogoRequest(path: string): boolean {
	return path.startsWith(LOGO_PATH);
}

async function edgeCache(): Promise<Cache | undefined> {
	try {
		return caches.default;
	} catch {
		return undefined;
	}
}

async function fetchLogo(base: string, id: string): Promise<string | undefined> {
	const response = await fetch(base + encodeURIComponent(id) + ".svg", {
		headers: { accept: "image/svg+xml" },
	});

	if (!response.ok) return undefined;
	const text = await response.text();

	if (text.length > MAX_LOGO_BYTES || !text.includes("<svg")) return undefined;

	return text;
}

/** Answer one provider logo request. */
export async function providerLogoResponse(request: Request): Promise<Response> {
	const path = new URL(request.url).pathname;
	const rest = path.slice(LOGO_PATH.length);
	let decoded: string;

	try {
		decoded = decodeURIComponent(rest);
	} catch {
		return new Response("Not found", { status: 404 });
	}

	if (!decoded.endsWith(".svg")) return new Response("Not found", { status: 404 });
	const id = decoded.slice(0, -4);

	if (!PROVIDER_ID.test(id)) return new Response("Not found", { status: 404 });

	const cache = await edgeCache();
	const cacheKey = new Request(LOGO_BASE + encodeURIComponent(id) + ".svg");
	const hit = await cache?.match(cacheKey);

	if (hit) return new Response(hit.body, { headers: LOGO_HEADERS });

	try {
		const logo = (await fetchLogo(LOGO_BASE, id)) ?? (await fetchLogo(FALLBACK_LOGO_BASE, id));

		if (logo) {
			const response = new Response(logo, { headers: LOGO_HEADERS });

			await cache?.put(cacheKey, response.clone()).catch(() => undefined);

			return response;
		}
	} catch {
		// Fall through to the generic mark when the index cannot be reached.
	}

	return new Response(FALLBACK_SVG, {
		headers: { ...LOGO_HEADERS, "cache-control": "public, max-age=3600" },
	});
}
