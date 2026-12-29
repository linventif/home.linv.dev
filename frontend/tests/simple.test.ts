import { describe, expect, test } from 'bun:test';
import { returnTimes } from '../src/lib/carTimes';
import { openRooms } from '../src/lib/rooms';

describe('return times', () => {
	const labels = (h: number, m = 0) => returnTimes(new Date(2026, 4, 14, h, m)).map((t) => t.label);
	test('afternoon', () => expect(labels(15, 42)).toEqual(['17 h', '18 h', 'Ce soir', 'Demain midi', 'Demain soir']));
	test('late evening only offers what is left of the day', () => {
		expect(labels(20, 30)).toEqual(['22 h', '23 h', 'Demain midi', 'Demain soir']);
		expect(labels(23, 30)).toEqual(['Demain midi', 'Demain soir']);
	});
	test('always in the future', () => {
		for (let h = 0; h < 24; h++) for (const m of [0, 14, 15, 16, 59]) {
			const now = new Date(2026, 4, 14, h, m);
			for (const t of returnTimes(now)) expect(t.at.getTime()).toBeGreaterThan(now.getTime());
		}
	});
});

test('rooms follow the order of the admin and hide what is closed', () => {
	const rooms = openRooms({ features: ['agenda', 'issues', 'vault'], house: { rooms: ['todo', 'cars', 'infos', 'agenda', 'shopping'], roof: 'pitched', style: 'house', equipment: [], has_cars: false, ready: true, icon: '' } });
	expect(rooms.map((r) => [r.label, r.parts.map((p) => p.label)])).toEqual([['À faire', ['Soucis']], ['Infos', ['Codes']], ['Agenda', ['Agenda']]]);
});
