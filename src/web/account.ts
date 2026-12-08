/**
 * The account pages: a console user's linked identities and their machines.
 *
 * These belong to the person, not to a server, so they live outside the
 * server console under `/console/account`.
 */

export async function handleAccount(_request: Request, _env: Env, _url: URL): Promise<Response> {
	return new Response("Not implemented", { status: 501 });
}
