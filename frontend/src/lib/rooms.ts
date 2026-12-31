import type { ThingName } from '../components/Thing';
import type { RoomId } from '../home/model';
import type { Me } from './types';

interface Part {
	feature: string;
	to: string;
	label: string;
}
export interface Room {
	label: string;
	/** Where it is in the house. */
	place: string;
	art: ThingName;
	parts: Part[];
}

export const ROOMS: Record<RoomId, Room> = {
	agenda: { label: 'Agenda', place: 'le bureau', art: 'calendar', parts: [{ feature: 'agenda', to: '/agenda', label: 'Agenda' }] },
	shopping: { label: 'Courses', place: 'la cuisine', art: 'basket', parts: [{ feature: 'shopping', to: '/shopping', label: 'À acheter' }, { feature: 'inventory', to: '/inventory', label: 'Placards' }] },
	todo: { label: 'À faire', place: 'la buanderie', art: 'broom', parts: [{ feature: 'chores', to: '/chores', label: 'Tâches' }, { feature: 'issues', to: '/issues', label: 'Soucis' }] },
	chat: { label: 'Salon', place: 'le salon', art: 'sofa', parts: [{ feature: 'chat', to: '/chat', label: 'Salon' }] },
	infos: {
		label: 'Infos', place: 'le grenier', art: 'trunk', parts: [
			{ feature: 'notes', to: '/notes', label: 'Notes' },
			{ feature: 'vault', to: '/vault', label: 'Codes' },
			{ feature: 'rules', to: '/rules', label: 'Règles' },
			{ feature: 'share', to: '/share', label: 'Partage' },
		],
	},
	cars: { label: 'Voitures', place: 'le garage', art: 'car', parts: [{ feature: 'cars', to: '/cars', label: 'Voitures' }] },
};

export type OpenRoom = Room & { id: RoomId };

/** Rooms this person can enter, in the order chosen by the admin, with only the parts open to them. */
export function openRooms(me: Pick<Me, 'features' | 'house'> & Partial<Pick<Me, 'plugins'>>): OpenRoom[] {
	const exists = (id: RoomId) => me.house.rooms.includes(id) && (id !== 'cars' || me.house.has_cars);
	return me.house.rooms.flatMap((id) => {
		const room = ROOMS[id];
		// A newer server may know rooms that this version doesn't. Without any car, there is no garage.
		if (!room || !exists(id)) return [];
		const plugins = (me.plugins ?? []).filter((p) => (exists(p.room) ? p.room : 'infos') === id);
		const parts = [...room.parts.filter((p) => me.features.includes(p.feature)), ...plugins.map((p) => ({ feature: 'plugins', to: `/plugins/${p.id}`, label: p.name }))];
		return parts.length ? [{ ...room, id, parts }] : [];
	});
}

export const isIn = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`);

export interface Stop {
	to: string;
	label: string;
	art: ThingName;
	room: RoomId | null;
}
/** Every page from the house to the last room, in the order chosen by the admin: what a swipe goes through. */
export const stops = (rooms: OpenRoom[]): Stop[] => [
	{ to: '/', label: 'Maison', art: 'house', room: null },
	...rooms.flatMap((r) => r.parts.map((p) => ({ to: p.to, label: p.label, art: r.art, room: r.id }))),
];
