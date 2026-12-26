/**
 * One Durable Object alarm shared by several deadlines.
 *
 * A Durable Object has exactly one alarm. The Server needs several: closing an
 * idle host, waking for a scheduled automation, and OpenCode's own workspace
 * suspend, which the workerd profile schedules through `storage.setAlarm`.
 * Each of those would overwrite the others, so they register a named slot here
 * instead, and the real alarm is always set to the earliest one.
 *
 * Slots live in storage, so they survive hibernation, eviction, and a restart
 * into a new deploy. A restart sets the raw alarm itself (see `RpcObject`);
 * the next `due` call re-arms the alarm from the slots, so nothing is lost.
 */

/**
 * - `idle`: check whether the live host can be closed.
 * - `wake`: start the host, for a scheduled automation or after a restart.
 * - `workspace`: OpenCode's own workspace suspend.
 */
export type AlarmSlot = "idle" | "wake" | "workspace";

const SLOTS_KEY = "alarm:slots";

type Slots = Partial<Record<AlarmSlot, number>>;

/** The storage calls the schedule needs, so a test can pass a double. */
export interface AlarmStorage {
	get<T>(key: string): Promise<T | undefined>;
	put<T>(key: string, value: T): Promise<void>;
	setAlarm(scheduledTime: number | Date): Promise<void>;
	deleteAlarm(): Promise<void>;
}

export class AlarmSchedule {
	private slots: Slots | undefined;

	private readonly storage: AlarmStorage;

	constructor(storage: AlarmStorage) {
		this.storage = storage;
	}

	private async load(): Promise<Slots> {
		this.slots ??= (await this.storage.get<Slots>(SLOTS_KEY)) ?? {};

		return this.slots;
	}

	/** When a slot is due, or undefined when it is not set. */
	async get(slot: AlarmSlot): Promise<number | undefined> {
		return (await this.load())[slot];
	}

	/** Set or clear one slot, then point the alarm at the earliest. */
	async set(slot: AlarmSlot, at: number | undefined): Promise<void> {
		const slots = await this.load();

		if (slots[slot] === at) return;
		if (at === undefined) delete slots[slot];
		else slots[slot] = at;
		await this.storage.put(SLOTS_KEY, slots);
		await this.arm();
	}

	/** Whether no slot is set, so an alarm that fires was set by something else. */
	async empty(): Promise<boolean> {
		return Object.keys(await this.load()).length === 0;
	}

	/** Take every slot due by `now`, and re-arm the alarm for what remains. */
	async due(now: number): Promise<AlarmSlot[]> {
		const slots = await this.load();
		const due = (Object.keys(slots) as AlarmSlot[]).filter((slot) => (slots[slot] ?? Infinity) <= now);

		for (const slot of due) delete slots[slot];
		if (due.length > 0) await this.storage.put(SLOTS_KEY, slots);
		await this.arm();

		return due;
	}

	/** Set the alarm to the earliest slot. A missed deadline fires at once. */
	private async arm(): Promise<void> {
		const times = Object.values(this.slots ?? {}).filter((at): at is number => typeof at === "number");

		if (times.length === 0) return await this.storage.deleteAlarm();
		await this.storage.setAlarm(Math.min(...times));
	}
}

/**
 * Storage for the OpenCode host whose alarm calls land in the `workspace` slot.
 *
 * The workerd profile schedules workspace suspend with `storage.setAlarm` and
 * clears it with `deleteAlarm`. Passed through unchanged, those calls would
 * replace the Server's own alarm, and the Server's alarm would replace them.
 */
export function hostStorage(storage: DurableObjectStorage, schedule: AlarmSchedule): DurableObjectStorage {
	const setAlarm = async (scheduledTime: number | Date): Promise<void> => {
		await schedule.set("workspace", typeof scheduledTime === "number" ? scheduledTime : scheduledTime.getTime());
	};
	const deleteAlarm = async (): Promise<void> => {
		await schedule.set("workspace", undefined);
	};
	const getAlarm = async (): Promise<number | null> => (await schedule.get("workspace")) ?? null;

	// Everything else is the object's own storage. Its methods are native and
	// must be called on the real storage object, hence the bind.
	return new Proxy(storage, {
		// oxlint-disable-next-line quality/no-unknown-returns -- A proxy trap forwards whatever the storage property is.
		get(target, property): unknown {
			if (property === "setAlarm") return setAlarm;
			if (property === "deleteAlarm") return deleteAlarm;
			if (property === "getAlarm") return getAlarm;
			const value: unknown = target[property as keyof DurableObjectStorage];

			// oxlint-disable-next-line quality/no-unknown-returns -- Same: the native method keeps its own signature.
			return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
		},
	});
}
