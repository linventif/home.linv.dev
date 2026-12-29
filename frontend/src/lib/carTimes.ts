import { addDays, addHours, addMinutes, isSameDay, set, startOfHour } from 'date-fns';

export interface ReturnTime {
	value: string;
	label: string;
	at: Date;
}

/** A few likely return times, so that most trips need a single tap. */
export function returnTimes(now: Date): ReturnTime[] {
	const at = (day: Date, hours: number) => set(day, { hours, minutes: 0, seconds: 0, milliseconds: 0 });
	const first = startOfHour(addHours(addMinutes(now, 45), 1));
	const hours = [first, addHours(first, 1)].filter((d) => isSameDay(d, now));
	const evening = at(now, 21);
	const tomorrow = addDays(now, 1);
	const list = hours.map((d) => ({ value: `h${d.getHours()}`, label: `${d.getHours()} h`, at: d }));
	if (addHours(first, 1) < evening) list.push({ value: 'evening', label: 'Ce soir', at: evening });
	list.push({ value: 'tomorrow', label: 'Demain midi', at: at(tomorrow, 12) }, { value: 'tomorrow-evening', label: 'Demain soir', at: at(tomorrow, 20) });
	return list;
}
