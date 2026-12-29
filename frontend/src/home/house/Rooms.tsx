import type { ReactNode } from 'react';
import { CarDrawing } from '../../components/CarShape';
import { ROOM_COLORS, type HomeCar } from '../model';
import type { PlacedRoom } from './layout';
import type { Palette } from './palette';

/** Height (in drawing units) of the tallest furniture. */
const TALL = 56;
/** Space kept free above the furniture for the label. */
const LABEL = 46;

/** Furniture stands on the floor (y = 0) and goes up (negative y), then is scaled to the room. */
function Standing({ room, span, children }: { room: PlacedRoom; span: number; children: ReactNode }) {
	const k = Math.min((room.h - LABEL) / TALL, (room.w - 14) / span, 1.8);
	return <g transform={`translate(${room.x + (room.w - span * k) / 2} ${room.y + room.h}) scale(${k})`}>{children}</g>;
}

function Agenda({ day }: { day: number }) {
	return (
		<>
			<path d="M4-24v24M44-24v24" stroke="#8a5a34" strokeWidth="4" />
			<rect y="-27" width="50" height="5" rx="1.500" fill="#a8672f" />
			<path d="M10-27h16l3-13H13Z" fill="#4a5568" />
			<path d="M40-27v-9l-7-7" fill="none" stroke="#33241c" strokeWidth="2" />
			<path d="M27-41l9-7 3 9Z" fill="#ffca3a" />
			<rect x="60" y="-54" width="36" height="38" rx="3" fill="#fff" />
			<path d="M60-51a3 3 0 0 1 3-3h30a3 3 0 0 1 3 3v7H60Z" fill="#e5352b" />
			<text x="78" y="-23" fontSize="20" fontWeight="800" textAnchor="middle" fill="#33241c">{day}</text>
		</>
	);
}

function Kitchen({ p }: { p: Palette }) {
	return (
		<>
			<rect width="25" height="54" y="-54" rx="4" fill="#f7f7f3" />
			<path d="M0-33h25" stroke="#c9ccc8" strokeWidth="1.500" />
			<path d="M5-45v7M5-27v11" stroke="#9aa09a" strokeWidth="2.200" strokeLinecap="round" />
			<rect x="58" y="-54" width="30" height="21" rx="1.500" fill={p.glass} stroke="#fff" strokeWidth="2.500" />
			<path d="M73-54v21" stroke="#fff" strokeWidth="2" />
			<rect x="30" y="-23" width="64" height="23" fill="#d98a4e" />
			<path d="M51-20v17M73-20v17" stroke="#b86c34" strokeWidth="1.500" />
			<rect x="28" y="-27" width="68" height="5" rx="1.500" fill="#7d4a26" />
			<path d="M36-27v-9h16v9Z" fill="#c23a33" />
			<path d="M33-33h3M52-33h3M42-39h4" stroke="#7d211c" strokeWidth="2" strokeLinecap="round" />
			<circle cx="76" cy="-30" r="3.500" fill="#f08a24" />
			<circle cx="83" cy="-30" r="3.500" fill="#6cae3e" />
		</>
	);
}

function Lounge() {
	return (
		<>
			<ellipse cx="42" cy="0" rx="46" ry="3" fill="#d9826c" />
			<rect x="26" y="-55" width="24" height="17" rx="1.500" fill="#fff" />
			<path d="M29-41l6-8 5 5 3-3 4 6Z" fill="#3f8f7d" />
			<rect x="4" y="-32" width="70" height="26" rx="8" fill="#2f7f86" />
			<rect y="-22" width="13" height="20" rx="5" fill="#25686e" />
			<rect x="65" y="-22" width="13" height="20" rx="5" fill="#25686e" />
			<rect x="11" y="-16" width="56" height="12" rx="4" fill="#46a0a6" />
			<path d="M8-2v2M70-2v2" stroke="#33241c" strokeWidth="3" />
			{/* The cat has claimed the sofa. */}
			<path d="M45-16c-1-7 3-11 9-11l1-4 3 3h4l3-3 1 5c1 2 0 5-2 6v4Z" fill="#33283f" />
			<path d="M60-24h.1M64-24h.1" stroke="#ffd84d" strokeWidth="1.800" strokeLinecap="round" />
			<path d="M91 0v-44" stroke="#6b4a2c" strokeWidth="2.500" />
			<path d="M85 0h12" stroke="#6b4a2c" strokeWidth="3" strokeLinecap="round" />
			<path d="M82-40l4-14h10l4 14Z" fill="#ffd54d" />
		</>
	);
}

function Laundry() {
	return (
		<>
			<rect y="-36" width="31" height="36" rx="3" fill="#fbfbfd" />
			<path d="M0-28h31" stroke="#c7cbdc" strokeWidth="1.500" />
			<circle cx="15.500" cy="-14" r="9.500" fill="#8fc3e8" stroke="#8a93b3" strokeWidth="2.500" />
			<path d="M7-13q4-4 8.500 0t8.500 0" fill="none" stroke="#fff" strokeWidth="2" />
			<circle cx="25" cy="-32" r="1.600" fill="#e5352b" />
			<path d="M37-17h27l-3 17H40Z" fill="#d9a05b" />
			<path d="M39-17c1-6 6-8 9-4 3-5 10-4 13 4Z" fill="#fff" />
			<path d="M52-18c2-5 8-5 10 1Z" fill="#ff7a66" />
			<rect x="37" y="-54" width="38" height="25" rx="2" fill="#b98a5a" />
			<path d="M44-49v12M41-49h7" stroke="#e8ecf5" strokeWidth="3" strokeLinecap="round" />
			<path d="M57-37v-9m-4-3a4 4 0 0 0 8 0" fill="none" stroke="#e5352b" strokeWidth="2.800" strokeLinecap="round" />
			<path d="M68-50v13" stroke="#ffd54d" strokeWidth="3" strokeLinecap="round" />
			<path d="M92-53 86-13" stroke="#8a5a34" strokeWidth="2.500" strokeLinecap="round" />
			<path d="M81-14l10 1.500L93 0H76Z" fill="#ffca3a" />
		</>
	);
}

function Library() {
	const books = ['#e5533d', '#2f7f86', '#ffca3a', '#5b4bb5', '#3f8f5d', '#d9826c'];
	return (
		<>
			<rect y="-55" width="46" height="55" rx="2" fill="#a8672f" />
			{[-52, -34, -16].map((y, row) => (
				<g key={y}>
					<rect x="3" y={y} width="40" height="15" fill="#6e4120" />
					{books.map((c, i) => <rect key={c} x={5 + i * 6} y={y + 2 + ((i + row) % 3)} width="5" height={13 - ((i + row) % 3)} fill={books[(i + row * 2) % books.length]} />)}
				</g>
			))}
			<Trunk x={54} />
		</>
	);
}

function Trunk({ x = 0 }: { x?: number }) {
	return (
		<g transform={`translate(${x} 0)`}>
			<path d="M0-13q0-13 20-13t20 13Z" fill="#8a4f20" />
			<rect y="-15" width="40" height="15" rx="1.500" fill="#b0702f" />
			<path d="M0-13h40" stroke="#6e3d17" strokeWidth="2" />
			<rect x="16.500" y="-17" width="7" height="9" rx="1.500" fill="#ffd54d" />
		</g>
	);
}

function Attic({ room, p }: { room: PlacedRoom; p: Palette }) {
	const cx = room.x + room.w / 2;
	const base = room.y + room.h;
	return (
		<>
			<path d={`M${cx} ${room.y + 26} ${room.x + 34} ${base}H${room.x + room.w - 34}Z`} fill={ROOM_COLORS.infos} />
			<g transform={`translate(${cx - 20} ${base})`}>
				<Trunk />
				<path d="M-32 0v-13h22V0Z" fill="#d9a05b" />
				<path d="M-32-8h22" stroke="#b9803e" strokeWidth="2" />
				<path d="M50 0v-9h26V0Z" fill="#5b8fa8" />
				<path d="M53-9v-7h20v7Z" fill="#e5866f" />
			</g>
			<circle cx={cx} cy={room.y + 40} r="7" fill={p.glass} stroke="#fff" strokeWidth="2.500" />
		</>
	);
}

/** Three cars stay readable; more are counted in the label. */
const MAX_CARS = 3;
function Garage({ room, cars }: { room: PlacedRoom; cars: HomeCar[] }) {
	const shown = cars.slice(0, MAX_CARS);
	const slot = (room.w - 20) / shown.length;
	const k = Math.min((slot - 6) / 89, (room.h - LABEL) / 46, 1.35);
	return (
		<>
			<path d={`M${room.x + 8} ${room.y + 8}H${room.x + room.w - 8}V${room.y + room.h}H${room.x + 8}Z`} fill="#f6f0e6" />
			<path d={`M${room.x + 8} ${room.y + 8}H${room.x + room.w - 8}v7H${room.x + 8}Z`} fill="#8d8478" />
			{shown.map((car, i) => (
				<g key={car.id} transform={`translate(${room.x + 10 + slot * i + (slot - 89 * k) / 2} ${room.y + room.h - 48.500 * k}) scale(${k})`}>
					<CarDrawing shape={car.shape} color={car.color} away={car.away} />
				</g>
			))}
		</>
	);
}

export function RoomDrawing({ room, day, cars, palette }: { room: PlacedRoom; day: number; cars: HomeCar[]; palette: Palette }) {
	if (room.attic) return <Attic room={room} p={palette} />;
	return (
		<>
			<rect x={room.x} y={room.y} width={room.w} height={room.h} fill={ROOM_COLORS[room.id]} />
			{room.id === 'cars' && <Garage room={room} cars={cars} />}
			{room.id === 'agenda' && <Standing room={room} span={96}><Agenda day={day} /></Standing>}
			{room.id === 'shopping' && <Standing room={room} span={96}><Kitchen p={palette} /></Standing>}
			{room.id === 'chat' && <Standing room={room} span={100}><Lounge /></Standing>}
			{room.id === 'todo' && <Standing room={room} span={94}><Laundry /></Standing>}
			{room.id === 'infos' && <Standing room={room} span={94}><Library /></Standing>}
		</>
	);
}
