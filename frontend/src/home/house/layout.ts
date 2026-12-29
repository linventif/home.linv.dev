/** Works out where every room of the house goes. Pure geometry, in CSS pixels: no drawing here. */

import type { OutsideKind, RoofKind, RoomId } from '../model';

export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}
export interface PlacedRoom extends Rect {
	id: RoomId;
	attic?: boolean;
}
export interface SceneInput {
	width: number;
	height: number;
	/** Rooms switched on by the admin, most important first. */
	rooms: RoomId[];
	/** Number of cars. Without any car there is no garage. */
	cars: number;
	outside: OutsideKind[];
	roof: RoofKind;
}
export interface Scene {
	width: number;
	/** Can exceed the requested height: the page then scrolls. */
	height: number;
	house: Rect;
	roof: { kind: RoofKind; top: number; base: number };
	rooms: PlacedRoom[];
	hall: Rect;
	/** Y of the ground line. */
	ground: number;
	outside: (Rect & { kind: OutsideKind })[];
	mailbox: Rect;
}

const SIDE = 26;
const MAX_HOUSE = 420;
const HALL = 50;
const HEADER = 70;
/** Below this height a room can't show both its label and its furniture. */
export const MIN_FLOOR = 98;
const MAX_FLOOR = 196;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Pairs of rooms; with an odd count the most important one gets a whole floor. */
function floorsOf(rooms: RoomId[]): RoomId[][] {
	const floors: RoomId[][] = [];
	let rest = rooms;
	if (rest.length % 2) {
		floors.push([rest[0]]);
		rest = rest.slice(1);
	}
	for (let i = 0; i < rest.length; i += 2) floors.push(rest.slice(i, i + 2));
	return floors;
}

export function layoutHouse({ width, height, rooms, cars, outside, roof }: SceneInput): Scene {
	const garage = rooms.includes('cars') && cars > 0;
	const living = rooms.filter((r) => r !== 'cars');
	const attic = roof === 'pitched' && living.includes('infos') && (living.length > 1 || garage);
	const floors = floorsOf(attic ? living.filter((r) => r !== 'infos') : living);
	if (garage) floors.push(['cars']);
	if (floors.length === 0) floors.push([]);

	const w = Math.min(width - SIDE * 2, MAX_HOUSE);
	const x = (width - w) / 2;
	const roofH = roof === 'flat' ? 24 : attic ? clamp(height * 0.18, 104, 132) : 74;
	const lawn: OutsideKind[] = outside.filter((o) => o === 'pool' || o === 'garden');
	const garden = lawn.length ? 112 : 66;
	const free = height - HEADER - roofH - garden;
	const floorH = clamp(free / floors.length, MIN_FLOOR, MAX_FLOOR);
	const total = Math.max(height, Math.ceil(HEADER + roofH + floors.length * floorH + garden));
	const ground = total - garden;
	const top = ground - floors.length * floorH;

	const placed: PlacedRoom[] = attic ? [{ id: 'infos', attic: true, x, y: top - roofH, w, h: roofH }] : [];
	floors.forEach((floor, i) => {
		// The front door is always on the ground floor, on the right.
		const usable = i === floors.length - 1 ? w - HALL : w;
		floor.forEach((id, k) => placed.push({ id, x: x + (usable / floor.length) * k, y: top + i * floorH, w: usable / floor.length, h: floorH }));
	});

	const slot = (width - SIDE) / Math.max(1, lawn.length);
	return {
		width,
		height: total,
		house: { x, y: top, w, h: ground - top },
		roof: { kind: roof, top: top - roofH, base: top },
		rooms: placed,
		hall: { x: x + w - HALL, y: ground - floorH, w: HALL, h: floorH },
		ground,
		outside: outside.map((kind) => {
			const i = lawn.indexOf(kind);
			if (i >= 0) return { kind, x: 14 + slot * i, y: ground + 44, w: slot - 14, h: 56 };
			// Fixed to the roof: panels on the right slope, sensor on the left one.
			return kind === 'solar' ? { kind, x: x + w * 0.62, y: top - roofH * 0.78, w: 76, h: 48 } : { kind, x: x + w * 0.1, y: top - roofH * 0.5 - 34, w: 52, h: 48 };
		}),
		mailbox: { x: Math.min(x + w - 24, width - 66), y: ground - 8, w: 60, h: 60 },
	};
}
