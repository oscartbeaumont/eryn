import { parseCredential } from "./credentials.ts";
import { errorMessage } from "./log.ts";
import type { Logger } from "./log.ts";
import { isRecord } from "./object.ts";
import type { JsonValue } from "./object.ts";
import type { Credential, DeviceStart, DeviceTokenResponse, MachineInfo } from "./protocol.ts";
import { sleep } from "./sleep.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** The outside world pairing needs, injected so the flow can be tested and stopped. */
export interface PairingDeps {
	readonly logger: Logger;
	readonly fetch?: FetchLike;
	readonly open?: (url: string) => void;
	readonly signal?: AbortSignal;
	readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** The machine facts posted when asking for a credential; the id may be reused. */
export type MachineRequest = Omit<MachineInfo, "machineId"> & { readonly machineId?: string };

/** Exchanges a one-time console code for a stored credential. */
export async function pairWithCode(origin: string, code: string, machine: MachineRequest, deps: PairingDeps): Promise<Credential> {
	const body = await postJson(origin + "/machines/pair", { code, machine }, deps);
	const credential = parseCredential(body) ?? parseCredential(isRecord(body) ? body.credential : undefined);
	if (credential === undefined) throw new Error("the pairing response did not contain a credential");
	return credential;
}

/** Starts a device flow and returns the code and interval the plugin shows and polls. */
export async function startDevice(origin: string, machine: MachineRequest, deps: PairingDeps): Promise<DeviceStart> {
	const body = await postJson(origin + "/machines/device", { machine }, deps);
	if (!isRecord(body)) throw new Error("the device response was not an object");
	const { deviceCode, userCode, verificationUrl, interval, expiresIn } = body;
	if (
		typeof deviceCode !== "string" ||
		typeof userCode !== "string" ||
		typeof verificationUrl !== "string" ||
		typeof interval !== "number" ||
		typeof expiresIn !== "number"
	) {
		throw new Error("the device response was missing fields");
	}
	return { deviceCode, userCode, verificationUrl, interval, expiresIn };
}

/** One poll of a device flow. */
export async function pollDevice(origin: string, deviceCode: string, deps: PairingDeps): Promise<DeviceTokenResponse> {
	const body = await postJson(origin + "/machines/device/token", { deviceCode }, deps);
	if (!isRecord(body) || typeof body.status !== "string") throw new Error("the device token response was not understood");
	switch (body.status) {
		case "pending":
		case "expired":
		case "denied":
			return { status: body.status };
		case "approved": {
			const credential = parseCredential(body);
			if (credential === undefined) throw new Error("an approved device response had no credential");
			return { status: "approved", ...credential };
		}
		default:
			throw new Error('unknown device status "' + body.status + '"');
	}
}

/**
 * Runs the out-of-band device flow: show the person a URL and code, then poll
 * until they approve it. Interval and expiry are seconds, as in RFC 8628.
 */
export async function deviceFlow(origin: string, machine: MachineRequest, deps: PairingDeps): Promise<Credential> {
	const start = await startDevice(origin, machine, deps);
	const minutes = Math.max(1, Math.round(start.expiresIn / 60));
	deps.logger.banner([
		"Pair this machine with Eryn",
		"Open " + start.verificationUrl,
		"and enter the code " + start.userCode,
		"The code expires in about " + minutes + " minutes.",
	]);
	deps.open?.(start.verificationUrl);
	const wait = deps.sleep ?? sleep;
	const deadline = Date.now() + start.expiresIn * 1000;
	const intervalMs = Math.max(1, start.interval) * 1000;
	while (true) {
		if (deps.signal?.aborted === true) deps.signal.throwIfAborted();
		const remaining = deadline - Date.now();
		if (remaining <= 0) throw new Error("the device code expired before it was approved");
		await wait(Math.min(intervalMs, remaining), deps.signal);
		const reply = await pollDevice(origin, start.deviceCode, deps);
		if (reply.status === "approved") {
			deps.logger.info("this machine is now paired as " + reply.name);
			return { userId: reply.userId, machineId: reply.machineId, token: reply.token, name: reply.name };
		}
		if (reply.status === "expired") throw new Error("the device code expired before it was approved");
		if (reply.status === "denied") throw new Error("the pairing request was denied in Eryn");
	}
}

async function postJson(url: string, body: unknown, deps: PairingDeps): Promise<JsonValue | undefined> {
	const fetchFn = deps.fetch ?? fetch;
	let response: Response;
	try {
		response = await fetchFn(url, {
			method: "POST",
			headers: { "content-type": "application/json", accept: "application/json" },
			body: JSON.stringify(body),
			signal: deps.signal,
		});
	} catch (error) {
		throw new Error("could not reach Eryn at " + url + ": " + errorMessage(error), { cause: error });
	}
	const text = await response.text();
	let parsed: JsonValue | undefined;
	try {
		parsed = text.length === 0 ? undefined : (JSON.parse(text) as JsonValue);
	} catch {
		parsed = undefined;
	}
	if (!response.ok) {
		const detail = isRecord(parsed) && typeof parsed.error === "string" ? parsed.error : response.statusText;
		throw new Error("Eryn answered " + response.status + (detail.length > 0 ? ": " + detail : ""));
	}
	return parsed;
}
