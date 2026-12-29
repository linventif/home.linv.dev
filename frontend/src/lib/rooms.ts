import { BookOpen, CalendarDays, Car, ListChecks, MessageCircle, ShoppingCart, type LucideIcon } from 'lucide-react';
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
	icon: LucideIcon;
	parts: Part[];
}

export const ROOMS: Record<RoomId, Room> = {
	agenda: { label: 'Agenda', place: 'le bureau', icon: CalendarDays, parts: [{ feature: 'agenda', to: '/agenda', label: 'Agenda' }] },
	shopping: { label: 'Courses', place: 'la cuisine', icon: ShoppingCart, parts: [{ feature: 'shopping', to: '/shopping', label: 'À acheter' }, { feature: 'inventory', to: '/inventory', label: 'Placards' }] },
	todo: { label: 'À faire', place: 'la buanderie', icon: ListChecks, parts: [{ feature: 'chores', to: '/chores', label: 'Tâches' }, { feature: 'issues', to: '/issues', label: 'Soucis' }] },
	chat: { label: 'Salon', place: 'le salon', icon: MessageCircle, parts: [{ feature: 'chat', to: '/chat', label: 'Salon' }] },
	infos: {
		label: 'Infos', place: 'le grenier', icon: BookOpen, parts: [
			{ feature: 'notes', to: '/notes', label: 'Notes' },
			{ feature: 'vault', to: '/vault', label: 'Codes' },
			{ feature: 'rules', to: '/rules', label: 'Règles' },
			{ feature: 'share', to: '/share', label: 'Partage' },
		],
	},
	cars: { label: 'Voitures', place: 'le garage', icon: Car, parts: [{ feature: 'cars', to: '/cars', label: 'Voitures' }] },
};

export type OpenRoom = Room & { id: RoomId };

/** Rooms this person can enter, in the order chosen by the admin, with only the parts open to them. */
export function openRooms(me: Pick<Me, 'features' | 'house'>): OpenRoom[] {
	return me.house.rooms.flatMap((id) => {
		const room = ROOMS[id];
		// A newer server may know rooms that this version doesn't. Without any car, there is no garage.
		if (!room || (id === 'cars' && !me.house.has_cars)) return [];
		const parts = room.parts.filter((p) => me.features.includes(p.feature));
		return parts.length ? [{ ...room, id, parts }] : [];
	});
}

export const isIn = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`);
