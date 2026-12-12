/** Timezone names and the fallback used when nothing has been chosen. */

export const DEFAULT_TIME_ZONE = "UTC";

/** Whether a timezone name is one Intl accepts. */
export function isTimeZone(value: string): boolean {
	try {
		new Intl.DateTimeFormat("en", { timeZone: value });

		return true;
	} catch {
		return false;
	}
}

/** A timezone name, or UTC when the stored value is missing or invalid. */
export function validTimeZone(value: string | undefined): string {
	return value && isTimeZone(value) ? value : DEFAULT_TIME_ZONE;
}
