/**
 * Who may sign in to this deployment.
 *
 * The hosted deployment is deprecated and closed to new accounts: only an
 * address that already has one may sign in. A self-hosted deployment is
 * private: only its configured admin address may sign in. There are no email invitations; other people reach the agent
 * through the server's connections.
 */

import { normaliseEmail } from "../auth/crypto.ts";
import { isCloud, optional } from "../config.ts";

/** Shown when an address may not sign in to a self-hosted deployment. */
export const PRIVATE_LOGIN_ERROR = "This deployment only accepts the admin email address.";

/** Shown when a new address tries to sign in to the hosted deployment. */
export const CLOSED_LOGIN_ERROR = "Eryn is no longer accepting new accounts. Existing accounts can still sign in.";

/** Why an address may not sign in to this deployment. */
export function loginError(env: Env): string {
	return isCloud(env) ? CLOSED_LOGIN_ERROR : PRIVATE_LOGIN_ERROR;
}

/** Whether an address may request a login code and finish signing in. */
export function loginAllowed(env: Env, email: string, hasAccount: boolean): boolean {
	if (isCloud(env)) return hasAccount;

	const admin = optional(env, "ADMIN_EMAIL");

	return admin !== undefined && normaliseEmail(admin) === normaliseEmail(email);
}
