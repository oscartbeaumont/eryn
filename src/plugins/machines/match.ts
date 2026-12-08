/**
 * Resolving the machine a speaker named.
 *
 * A machine has a stable id and a human name that is only unique for display,
 * so a name may be ambiguous. The tool then refuses and lists the candidates
 * instead of guessing, because running a prompt on the wrong computer is not
 * something the model can take back.
 */

import type { MachineView } from "./client.ts";

export type MachineMatch =
	| { readonly ok: true; readonly machine: MachineView }
	| { readonly ok: false; readonly error: string };

/** One candidate as an error message names it. */
function candidate(machine: MachineView): string {
	const state = machine.online ? "online" : "offline";

	return machine.name + " (" + machine.id + ", " + state + ")";
}

/**
 * Find a machine by exact id or by case-insensitive name.
 *
 * The id wins because it cannot collide; a name only resolves when exactly one
 * machine carries it. Every failure names what is available, so the model can
 * retry without another listing call.
 */
export function matchMachine(machines: readonly MachineView[], query: string): MachineMatch {
	const wanted = query.trim();

	if (!wanted) {
		return { ok: false, error: "Name a machine by its name or id. Use machine_list to see them." };
	}

	const byId = machines.find((machine) => machine.id === wanted);

	if (byId) return { ok: true, machine: byId };

	const folded = wanted.toLowerCase();
	const byName = machines.filter((machine) => machine.name.trim().toLowerCase() === folded);

	if (byName.length === 1) {
		const [machine] = byName;

		return { ok: true, machine };
	}

	if (byName.length > 1) {
		return {
			ok: false,
			error:
				'More than one machine is called "' +
				wanted +
				'": ' +
				byName.map(candidate).join(", ") +
				". Use the machine id instead.",
		};
	}

	if (machines.length === 0) {
		return { ok: false, error: "No machines are paired with your account yet." };
	}

	return {
		ok: false,
		error:
			'No machine matches "' +
			wanted +
			'". Paired machines: ' +
			machines.map(candidate).join(", ") +
			".",
	};
}
