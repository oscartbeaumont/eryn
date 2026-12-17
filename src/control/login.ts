/**
 * Who may sign in to this deployment.
 *
 * The hosted deployment is open: a first login creates the account. A
 * self-hosted deployment is private: only its configured admin address may
 * sign in. There are no email invitations; other people reach the agent
 * through the server's connections.
 */

import { normaliseEmail } from "../auth/crypto.ts";
import { isCloud, optional } from "../config.ts";

/** Shown when an address may not sign in to this deployment. */
export const PRIVATE_LOGIN_ERROR = "This deployment only accepts the admin email address.";

/** Whether an address may request a login code and finish signing in. */
export function loginAllowed(env: Env, email: string, _hasAccount: boolean): boolean {
	if (isCloud(env)) return true;

	const admin = optional(env, "ADMIN_EMAIL");

	return admin !== undefined && normaliseEmail(admin) === normaliseEmail(email);
}
