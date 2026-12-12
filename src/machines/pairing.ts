/**
 * Pairing a machine with a console account: one-time codes and the device flow.
 *
 * A code is minted by a signed-in person and redeemed by a machine that knows
 * nothing about whose it is, so the lookup has to be global. It used to be a
 * singleton object every pairing queued behind; it is a pair of D1 tables now.
 * Redeeming burns the code first and then asks that person's own machines
 * object for the credential, so a used code cannot mint anything by itself.
 */

import { Option, Schema } from "effect";

import type { Credential, DeviceStart, DeviceTokenResponse } from "../../packages/opencode-eryn/src/protocol.ts";
import { configuredOrigin } from "../config.ts";
import { randomToken } from "../crypto.ts";
import { database } from "../db/index.ts";
import { botError } from "../errors.ts";
import { machinesClient } from "./binding.ts";
import { pairingCode, parseCode } from "./codes.ts";
import { MachineInfoInputSchema } from "./schema.ts";
import type { MachineInfoInput } from "./schema.ts";

const PAIRING_TTL_MS = 60 * 60 * 1000;

const DEVICE_TTL_MS = 10 * 60 * 1000;

const DEVICE_INTERVAL_SECONDS = 5;

/** Codes are random; a clash is retried, and five clashes in a row is a fault. */
const ALLOCATE_ATTEMPTS = 5;

interface DeviceRow {
	device_code: string;
	user_code: string;
	machine: string;
	status: "pending" | "approved" | "denied";
	user_id: string | null;
	expires_at: number;
}

const decodeMachine = Schema.decodeUnknownOption(Schema.fromJsonString(MachineInfoInputSchema));

/** Mint a one-time code for the signed-in person. */
export async function createPairingCode(env: Env, userId: string): Promise<{ code: string; expiresAt: number }> {
	const db = await database(env);
	const now = Date.now();
	const expiresAt = now + PAIRING_TTL_MS;

	for (let attempt = 0; attempt < ALLOCATE_ATTEMPTS; attempt++) {
		const code = pairingCode();
		// An expired code with the same value is reused; a live one is not.
		const stored = await db
			.prepare(
				`INSERT INTO machine_pairing (code, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)
				 ON CONFLICT (code) DO UPDATE SET user_id = ?2, created_at = ?3, expires_at = ?4 WHERE machine_pairing.expires_at <= ?3
				 RETURNING code`,
			)
			.bind(code, userId, now, expiresAt)
			.first();

		if (stored) return { code, expiresAt };
	}

	throw botError("Could not allocate a pairing code. Try again.");
}

/** Redeem a pairing code for a credential. */
export async function pair(env: Env, code: string, machine: MachineInfoInput, origin?: string): Promise<Credential> {
	const normalized = parseCode(code);

	if (!normalized) throw botError("That pairing code is not valid.");
	// Single use, burned before minting: a replayed code must not create a
	// second credential even if minting below fails.
	const row = await (await database(env))
		.prepare("DELETE FROM machine_pairing WHERE code = ? RETURNING user_id, expires_at")
		.bind(normalized)
		.first<{ user_id: string; expires_at: number }>();

	if (!row || row.expires_at <= Date.now()) {
		throw botError("That pairing code has expired. Create a new one in the console.");
	}

	return await machinesClient(env, row.user_id, origin).mintMachine(machine);
}

/** Start a device flow. The person opens the URL and approves the code. */
export async function deviceStart(env: Env, machine: MachineInfoInput, requestOrigin?: string): Promise<DeviceStart> {
	const origin = configuredOrigin(env) ?? requestOrigin;

	if (!origin) throw botError("This deployment does not know its public address, so it cannot show a device link.");
	const db = await database(env);
	const now = Date.now();
	const expiresAt = now + DEVICE_TTL_MS;

	for (let attempt = 0; attempt < ALLOCATE_ATTEMPTS; attempt++) {
		const userCode = pairingCode();
		const deviceCode = randomToken(32);
		// Device start is unauthenticated, so a stale row is cleared on the way
		// in rather than by a scan; the cron sweeps the rest.
		const [, inserted] = await db.batch([
			db.prepare("DELETE FROM machine_device WHERE user_code = ? AND expires_at <= ?").bind(userCode, now),
			db
				.prepare(
					`INSERT INTO machine_device (device_code, user_code, machine, status, created_at, expires_at)
					 VALUES (?, ?, ?, 'pending', ?, ?) ON CONFLICT DO NOTHING RETURNING device_code`,
				)
				.bind(deviceCode, userCode, JSON.stringify(machine), now, expiresAt),
		]);

		if (!inserted?.results.length) continue;

		return {
			deviceCode,
			userCode,
			verificationUrl: origin + "/console/account/machines?code=" + encodeURIComponent(userCode),
			interval: DEVICE_INTERVAL_SECONDS,
			expiresIn: Math.round(DEVICE_TTL_MS / 1000),
		};
	}

	throw botError("Could not allocate a device code. Try again.");
}

/** Poll a device flow. The credential is returned exactly once. */
export async function deviceToken(env: Env, deviceCode: string, origin?: string): Promise<DeviceTokenResponse> {
	const db = await database(env);
	const row = await db
		.prepare("SELECT * FROM machine_device WHERE device_code = ?")
		.bind(deviceCode.trim())
		.first<DeviceRow>();

	if (!row) return { status: "expired" };
	if (row.status === "pending" && row.expires_at > Date.now()) return { status: "pending" };

	// Every other answer is final, and only the poll that deletes the row gets it.
	const taken = await db.prepare("DELETE FROM machine_device WHERE device_code = ? RETURNING device_code").bind(row.device_code).first();

	if (!taken || row.expires_at <= Date.now()) return { status: "expired" };
	if (row.status === "denied") return { status: "denied" };

	const machine = Option.getOrUndefined(decodeMachine(row.machine));

	if (!row.user_id || !machine) return { status: "expired" };
	const credential = await machinesClient(env, row.user_id, origin).mintMachine(machine);

	return { status: "approved", ...credential };
}

/** The live device flow for a code a person typed, if there is one. */
async function deviceForCode(db: D1Database, userCode: string): Promise<DeviceRow | undefined> {
	const normalized = parseCode(userCode);

	if (!normalized) return undefined;
	const row = await db
		.prepare("SELECT * FROM machine_device WHERE user_code = ? AND expires_at > ?")
		.bind(normalized, Date.now())
		.first<DeviceRow>();

	return row ?? undefined;
}

/** Approve a device code from the console, binding it to that person. */
export async function deviceApprove(env: Env, userCode: string, userId: string): Promise<void> {
	const approver = userId.trim();

	if (!approver) throw botError("Sign in before approving a machine.");
	const db = await database(env);
	const record = await deviceForCode(db, userCode);

	if (!record) throw botError("That device code is not valid or has expired.");
	if (record.status === "approved") {
		if (record.user_id === approver) return;
		throw botError("Another account already approved that code.");
	}

	if (record.status === "denied") throw botError("That device code was denied. Start again on the machine.");
	// Only a pending code changes hands, so two approvers cannot both win.
	const approved = await db
		.prepare("UPDATE machine_device SET status = 'approved', user_id = ? WHERE device_code = ? AND status = 'pending' RETURNING user_id")
		.bind(approver, record.device_code)
		.first<{ user_id: string }>();

	if (approved?.user_id !== approver) throw botError("Another account already approved that code.");
}

/** Refuse a device code. The plugin stops polling with `denied`. */
export async function deviceDeny(env: Env, userCode: string): Promise<void> {
	const db = await database(env);
	const record = await deviceForCode(db, userCode);

	if (!record) throw botError("That device code is not valid or has expired.");
	await db
		.prepare("UPDATE machine_device SET status = 'denied', user_id = NULL WHERE device_code = ?")
		.bind(record.device_code)
		.run();
}