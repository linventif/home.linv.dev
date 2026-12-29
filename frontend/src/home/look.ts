export type Season = 'winter' | 'spring' | 'summer' | 'autumn';
export interface Look {
	season: Season;
	night: boolean;
	/** Decorations of the season. */
	feast?: 'halloween' | 'christmas';
}

/** Meteorological seasons of the northern hemisphere, same calendar as the app icon. */
export function seasonOf(date: Date): Season {
	return (['winter', 'spring', 'summer', 'autumn'] as const)[Math.floor(((date.getMonth() + 1) % 12) / 3)];
}

/** Icon of the app when nobody chose one: the season, or the holiday. Same calendar as AppIcon.kt on Android. */
export function iconOn(date: Date): string {
	const day = (date.getMonth() + 1) * 100 + date.getDate();
	if (day >= 1020 && day <= 1101) return 'haunted';
	if (day >= 1210 || day === 101) return 'gingerbread';
	return { winter: 'snow', spring: 'spring', summer: 'summer', autumn: 'autumn' }[seasonOf(date)];
}

const NIGHT: Record<Season, [from: number, to: number]> = { winter: [18, 8], spring: [21, 7], summer: [22, 6], autumn: [19, 8] };
export function lookAt(date: Date): Look {
	const season = seasonOf(date);
	const [from, to] = NIGHT[season];
	const h = date.getHours();
	const icon = iconOn(date);
	return { season, night: h >= from || h < to, feast: icon === 'haunted' ? 'halloween' : icon === 'gingerbread' ? 'christmas' : undefined };
}
