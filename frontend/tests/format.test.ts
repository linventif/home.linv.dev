import { expect, test } from 'bun:test';
import { dailyTimeRange } from '../src/lib/format';

const cases: [string, string, string | null, string, string][] = [
	['réservation sur un seul jour', '2026-12-02T08:00', '2026-12-02T20:00', '2026-12-02', '08:00 – 20:00'],
	['premier jour', '2026-12-02T08:00', '2026-12-04T02:00', '2026-12-02', '08:00 – 24:00'],
	['jour intermédiaire', '2026-12-02T08:00', '2026-12-04T02:00', '2026-12-03', 'Journée entière'],
	['dernier jour', '2026-12-02T08:00', '2026-12-04T02:00', '2026-12-04', '00:00 – 02:00'],
	['fin à minuit', '2026-12-02T08:00', '2026-12-03T00:00', '2026-12-02', '08:00 – 24:00'],
	['début avant la semaine affichée', '2026-11-29T08:00', '2026-12-01T10:00', '2026-11-30', 'Journée entière'],
	['sortie sans retour prévu', '2026-12-02T08:00', null, '2026-12-02', '08:00 – ?'],
	['sortie commencée la veille sans retour prévu', '2026-12-02T08:00', null, '2026-12-03', '00:00 – ?'],
	['horaires UTC affichés dans le jour local', '2026-12-02T23:30:00Z', '2026-12-03T02:00:00Z', '2026-12-03', '00:30 – 03:00'],
	['journée de 23 h au changement d’heure', '2026-03-28T08:00', '2026-03-30T00:00', '2026-03-29', 'Journée entière'],
	['journée de 25 h au changement d’heure', '2026-10-24T08:00', '2026-10-26T00:00', '2026-10-25', 'Journée entière'],
	['retour avant minuit sur une journée de 25 h', '2026-10-24T08:00', '2026-10-25T23:30', '2026-10-25', '00:00 – 23:30'],
];

for (const [label, start, end, day, expected] of cases) {
	test(label, () => {
		expect(dailyTimeRange(new Date(start), end ? new Date(end) : null, new Date(`${day}T12:00`))).toBe(expected);
	});
}
