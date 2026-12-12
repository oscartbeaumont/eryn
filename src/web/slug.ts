/**
 * Console paths carry the part of an id after its type prefix.
 *
 * The route already says "servers" or "connections", so repeating `srv_` or
 * `con_` in the address bar adds noise without adding information.
 */

/** The part of an id after its type prefix, for a console URL. */
export function publicId(id: string): string {
	const separator = id.indexOf("_");

	return separator === -1 ? id : id.slice(separator + 1);
}
