import { expect, test } from 'bun:test';
import { callFor, isAsk } from '../src/lib/plugins';
import { openRooms } from '../src/lib/rooms';
import type { HouseConfig, Plugin } from '../src/lib/types';

const pigs: Plugin = { id: 'guinea-pigs', name: 'Guinea pigs', room: 'infos', reads: ['shopping', 'agenda'], adds: ['shopping'], page: '' };
const house: HouseConfig = { rooms: ['shopping', 'cars', 'infos'], roof: 'pitched', style: 'house', equipment: [], has_cars: false, ready: true, icon: '' };

test('a plugin only reaches what its plugin.json lists', () => {
	expect(callFor(pigs, { action: 'read', section: 'shopping' })).toEqual({ method: 'GET', path: '/shopping' });
	expect(callFor(pigs, { action: 'add', section: 'shopping', content: { name: 'Hay' } })).toEqual({ method: 'POST', path: '/shopping', body: { name: 'Hay' } });
	for (const [action, section] of [['read', 'notes'], ['add', 'notes'], ['add', 'agenda'], ['read', '../vault'], ['read', 'constructor'], ['read', undefined], ['delete', 'shopping']] as const)
		expect(() => callFor(pigs, { action, section })).toThrow();
	expect(() => callFor({ ...pigs, reads: ['vault', 'constructor'] }, { action: 'read', section: 'vault' })).toThrow();
	expect(() => callFor({ ...pigs, reads: ['constructor'] }, { action: 'read', section: 'constructor' })).toThrow();
});

test('the period of the agenda cannot smuggle another address', () => {
	const { path } = callFor(pigs, { action: 'read', section: 'agenda', content: { from: '2026-05-01T00:00:00Z&user_id=x', to: '#/../vault' } });
	expect(path).toBe('/events?from=2026-05-01T00%3A00%3A00Z%26user_id%3Dx&to=%23%2F..%2Fvault');
});

test('its own notebook, and nobody else’s', () => {
	expect(callFor(pigs, { action: 'load', section: 'other' }).path).toBe('/plugins/guinea-pigs/store');
	expect(callFor(pigs, { action: 'save', content: { fed: true } })).toEqual({ method: 'PUT', path: '/plugins/guinea-pigs/store', body: { fed: true } });
});

test('other messages are ignored', () => {
	for (const data of [null, 'hello', {}, { maison: 'ask' }, { maison: 'ask', id: '1', action: 'me' }]) expect(isAsk(data)).toBe(false);
	expect(isAsk({ maison: 'ask', id: 1, action: 'me' })).toBe(true);
});

test('a plugin has its place in the house', () => {
	const place = (plugins: Plugin[], features = ['shopping', 'notes']) => openRooms({ features, house, plugins }).map((r) => [r.id, r.parts.map((p) => p.label)]);
	expect(place([pigs])).toEqual([['shopping', ['À acheter']], ['infos', ['Notes', 'Guinea pigs']]]);
	expect(place([{ ...pigs, room: 'shopping' }])[0]).toEqual(['shopping', ['À acheter', 'Guinea pigs']]);
	expect(place([{ ...pigs, room: 'cars' }])[1]).toEqual(['infos', ['Notes', 'Guinea pigs']]);
	expect(place([pigs], [])).toEqual([['infos', ['Guinea pigs']]]);
	expect(place([])).toEqual([['shopping', ['À acheter']], ['infos', ['Notes']]]);
});
