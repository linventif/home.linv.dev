/** What a home screen shows, whatever the way it is drawn. */
import type { ReactNode } from 'react';
import type { Look } from './look';

export type RoomId = 'agenda' | 'shopping' | 'todo' | 'chat' | 'infos' | 'cars';
export type OutsideKind = 'pool' | 'solar' | 'garden' | 'sensor';
export type RoofKind = 'pitched' | 'flat';

/** The same colour on the wall of a room and at the top of its page. */
export const ROOM_COLORS: Record<RoomId, string> = { agenda: '#ffd9a0', shopping: '#bfe5da', todo: '#cdd6f4', chat: '#f8c6b6', infos: '#f6e3c5', cars: '#e4dccf' };

/** Everything that can be opened from the home screen. */
export type Place = RoomId | 'mail' | 'door' | 'outside';

export interface Tag {
	title: string;
	sub?: string;
	/** Something is waiting for this person. */
	hot?: boolean;
}
export interface HomeCar {
	id: string;
	name: string;
	color: string;
	shape: string;
	away: boolean;
	charge?: 'charging' | 'charged' | null;
}
export interface HomeModel {
	/** Rooms open to this person, most important first. */
	rooms: RoomId[];
	/** Name of each room, read by screen readers and shown when there is nothing to say. */
	names: Record<Place, string>;
	tags: Partial<Record<RoomId, Tag>>;
	cars: HomeCar[];
	outside: { kind: OutsideKind; label?: string }[];
	roof: RoofKind;
	look: Look;
	/** Day of the month. */
	day: number;
	/** Things waiting in the mailbox. */
	mail: number;
}

/** A home style is a component with these props: see styles.ts to add one. */
export interface HomeViewProps extends HomeModel {
	/** `from`: where it is on the screen, to walk into it. */
	onOpen: (place: Place, from?: DOMRect) => void;
	/** Date, avatar and alerts, laid over the top of the drawing. */
	children?: ReactNode;
}
