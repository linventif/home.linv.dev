import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { carShape } from '../src/components/CarShape';
import { FABRIC, HAIR, knownFace, parsePerson, PEOPLE, personName, SKINS } from '../src/components/Face';
import { iconOn } from '../src/home/look';
import { homeStyle } from '../src/home/styles';
import { homeTags } from '../src/home/tags';
import { APP_ICONS, chosenIcon } from '../src/lib/appIcon';
import { buildFeed, splitLinks } from '../src/lib/feed';
import { openRooms } from '../src/lib/rooms';
import type { Activity, ChatMessage, Dashboard, HouseConfig } from '../src/lib/types';

const house: HouseConfig = { rooms: ['agenda', 'shopping', 'todo', 'chat', 'cars', 'infos'], roof: 'pitched', style: 'house', equipment: [], has_cars: true, ready: true, icon: '' };
const me = { id: 'me' };
const now = new Date(2026, 4, 14, 15, 0);
const at = (h: number, day = 14) => new Date(2026, 4, day, h).toISOString();

describe('icon of the app', () => {
	test('season, Halloween and Christmas', () => {
		const on = (month: number, day: number) => iconOn(new Date(2026, month - 1, day, 12));
		expect([on(1, 1), on(1, 2), on(3, 1), on(6, 1), on(9, 1), on(10, 19), on(10, 20), on(11, 1), on(11, 2), on(12, 9), on(12, 10), on(12, 31)])
			.toEqual(['gingerbread', 'snow', 'spring', 'summer', 'autumn', 'autumn', 'haunted', 'haunted', 'autumn', 'snow', 'gingerbread', 'gingerbread']);
	});
	test('own choice, then the house, then automatic', () => {
		expect(chosenIcon({ icon: 'cat', house: { ...house, icon: 'pixel' } })).toBe('cat');
		expect(chosenIcon({ icon: null, house: { ...house, icon: 'pixel' } })).toBe('pixel');
		expect(chosenIcon({ icon: 'from-the-future', house })).toBe('auto');
	});
	test('Android knows every icon on offer, and its calendar is the same', () => {
		const xml = readFileSync('../android/app/src/main/res/values/icons.xml', 'utf8');
		expect([...xml.matchAll(/<item>(\w+)<\/item>/g)].map((m) => m[1]!).sort()).toEqual(Object.keys(APP_ICONS).sort());
	});
});

describe('labels on the house', () => {
	const rooms = openRooms({ features: ['agenda', 'issues', 'chat', 'vault'], house });
	const empty = { cars: [], events: [], shopping: [], expiring: [], open_issues: [], pinned_notes: [], chat: null } as unknown as Dashboard;
	const tags = (d: object) => homeTags(rooms, { ...empty, ...d } as Dashboard, undefined, me, now);

	test('nothing going on', () => {
		const t = tags({});
		expect([t.agenda, t.shopping, t.todo]).toEqual([{ title: 'Rien de prévu' }, { title: 'Rien à acheter', sub: undefined }, { title: 'Tout est fait' }]);
	});
	test('my late car lights up', () => {
		const t = tags({ cars: [{ name: 'Twingo', current: { user_id: 'me', end_at: at(14) } }] });
		expect(t.cars).toMatchObject({ title: 'Tu as la Twingo', hot: true });
	});
	test('new messages light up the living room', () => {
		const last = { user_id: 'lea', user_name: 'Léa', body: 'Salut' };
		expect(tags({ chat: { unread: 2, last } }).chat).toEqual({ title: 'Léa', sub: 'Salut', hot: true });
		expect(tags({ chat: { unread: 0, last } }).chat).toMatchObject({ hot: false });
	});
});

describe('chat', () => {
	const message = (id: number, user_id: string, h: number, day?: number) => ({ id, user_id, body: '', created_at: at(h, day) }) as ChatMessage;
	const news = (id: number, h: number, day?: number) => ({ id, kind: 'car', created_at: at(h, day) }) as unknown as Activity;

	test('messages and news by day, news grouped', () => {
		const feed = buildFeed([message(1, 'a', 9, 13), message(2, 'a', 10), message(3, 'a', 11), message(4, 'b', 14)], [news(9, 13), news(8, 12)], false);
		expect(feed.map((f) => f.type)).toEqual(['day', 'message', 'day', 'message', 'message', 'news', 'message']);
		expect(feed.flatMap((f) => (f.type === 'message' ? [f.first] : []))).toEqual([true, true, false, true]);
		expect(feed.flatMap((f) => (f.type === 'news' ? f.news.map((n) => String(n.id)) : []))).toEqual(['8', '9']);
	});
	test('no news older than the messages loaded', () => {
		expect(buildFeed([message(1, 'a', 9)], [news(1, 8)], true).some((f) => f.type === 'news')).toBe(false);
	});
	test('links', () => {
		expect(splitLinks('Va voir https://example.com/a. Ok')).toEqual([{ text: 'Va voir ' }, { text: 'https://example.com/a', href: 'https://example.com/a' }, { text: '. Ok' }]);
		expect(splitLinks('rien')).toEqual([{ text: 'rien' }]);
	});
});

test('unknown choices fall back instead of breaking', () => {
	expect(carShape({ shape: 'spaceship', is_electric: true })).toBe('electric');
	expect(carShape({ shape: null, is_electric: false })).toBe('city');
	expect(homeStyle('castle')).toBe(homeStyle('house'));
});

describe('faces', () => {
	test('a person survives the trip to the server', () => {
		for (const style of Object.keys(PEOPLE)) for (const glasses of [false, true]) {
			const person = { style, skin: SKINS.length - 1, tint: HAIR.length - 1, glasses };
			const name = personName(person);
			expect(name).toMatch(/^[a-z-]{1,30}$/);
			expect(parsePerson(name)).toEqual(person);
		}
	});
	test('a name from another version falls back to the photo or the initials', () => {
		expect(['', null, 'dragon', 'bob', 'bob-zz', 'bob-b', 'cat'].map(knownFace)).toEqual([false, false, false, false, false, false, true]);
	});
	test('hair and fabric offer the same number of colours', () => expect(FABRIC.length).toBe(HAIR.length));
});
