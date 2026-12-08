/**
 * Tiny HTML builder for the server-rendered console.
 *
 * Every interpolation is escaped unless it is already {@link Markup}, which is
 * only produced by this module. Arrays are joined, and `undefined`, `null` and
 * `false` render nothing so conditional fragments stay readable.
 */

export class Markup {
	readonly value: string;

	constructor(value: string) {
		this.value = value;
	}

	toString(): string {
		return this.value;
	}
}

export function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

function render(value: unknown): string {
	if (value instanceof Markup) return value.value;
	if (Array.isArray(value)) return value.map(render).join("");
	if (value === undefined || value === null || value === false) return "";

	return escapeHtml(String(value));
}

/** Build escaped HTML from a template literal. */
export function h(strings: TemplateStringsArray, ...values: ReadonlyArray<unknown>): Markup {
	let out = strings[0] ?? "";

	for (const [index, value] of values.entries()) {
		out += render(value) + (strings[index + 1] ?? "");
	}

	return new Markup(out);
}

/** Mark a string as trusted HTML. Only use this for static markup. */
export function raw(value: string): Markup {
	return new Markup(value);
}
