import { describe, expect, test } from 'bun:test';
import { layoutHouse, MIN_FLOOR } from '../src/home/house/layout';
import { lookAt, seasonOf } from '../src/home/look';
import type { OutsideKind, RoomId } from '../src/home/model';

const ALL: RoomId[] = ['agenda', 'shopping', 'todo', 'chat', 'infos', 'cars'];
const base = { width: 360, height: 740, cars: 1, outside: [] as OutsideKind[], roof: 'pitched' as const };
const subsets = Array.from({ length: 2 ** ALL.length }, (_, n) => ALL.filter((_, i) => n & (1 << i)));

describe('house layout', () => {
	test('every combination of rooms stays inside the house, without overlap', () => {
		for (const rooms of subsets)
			for (const roof of ['pitched', 'flat'] as const)
				for (const [width, height] of [[320, 480], [360, 740], [1200, 800]]) {
					const s = layoutHouse({ ...base, width, height, rooms, roof });
					expect(s.rooms.map((r) => r.id).sort()).toEqual([...rooms].sort());
					expect(s.house.x).toBeGreaterThanOrEqual(0);
					expect(s.house.y + s.house.h).toBeCloseTo(s.ground);
					const inside = [...s.rooms.filter((r) => !r.attic), s.hall];
					for (const r of inside) {
						expect(r.h).toBeGreaterThanOrEqual(MIN_FLOOR);
						expect(r.x).toBeGreaterThanOrEqual(s.house.x - 0.01);
						expect(r.x + r.w).toBeLessThanOrEqual(s.house.x + s.house.w + 0.01);
					}
					inside.forEach((a, i) => inside.slice(i + 1).forEach((b) => {
						const apart = a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01;
						expect(apart).toBe(true);
					}));
				}
	});

	test('no car means no garage', () => {
		const s = layoutHouse({ ...base, rooms: ['agenda', 'cars'], cars: 0 });
		expect(s.rooms.map((r) => r.id)).toEqual(['agenda']);
	});

	test('the first room gets a whole floor when the count is odd', () => {
		const s = layoutHouse({ ...base, rooms: ['chat', 'agenda', 'shopping'] });
		expect(s.rooms[0]).toMatchObject({ id: 'chat', w: s.house.w });
	});

	test('fits the screen when it can, scrolls when it cannot', () => {
		expect(layoutHouse({ ...base, rooms: ALL }).height).toBe(740);
		expect(layoutHouse({ ...base, rooms: ALL, height: 420 }).height).toBeGreaterThan(420);
	});
});

test('seasons and night', () => {
	expect([0, 2, 5, 8, 11].map((m) => seasonOf(new Date(2026, m, 15)))).toEqual(['winter', 'spring', 'summer', 'autumn', 'winter']);
	expect(lookAt(new Date(2026, 6, 1, 21)).night).toBe(false);
	expect(lookAt(new Date(2026, 0, 1, 19)).night).toBe(true);
});
