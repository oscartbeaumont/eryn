/**
 * Who may sign in to this deployment.
 *
 * The hosted deployment is open: a first login creates the account. A
 * self-hosted deployment is private: the address must be its configured admin
 * or already have an account. Invitations create accounts, so inviting someone
 * is what lets them sign in. Server membership does not enter into it, because
 * an account belongs to the deployment rather than to one server.
 */

import { normaliseEmail } from "../auth/crypto.ts";
import { isCloud, optional } from "../config.ts";

/** Shown when an address may not sign in to this deployment. */
export const PRIVATE_LOGIN_ERROR = "This deployment only accepts invited email addresses.";

/** Whether an address may request a login code and finish signing in. */
export function loginAllowed(env: Env, email: string, hasAccount: boolean): boolean {
	if (isCloud(env)) return true;
	if (hasAccount) return true;

	const admin = optional(env, "ADMIN_EMAIL");

	return admin !== undefined && normaliseEmail(admin) === normaliseEmail(email);
}
