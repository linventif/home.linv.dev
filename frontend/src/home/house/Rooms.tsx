import type { ReactNode } from 'react';
import { CarBolts, CarDrawing, CarPlug, PLUG } from '../../components/CarShape';
import { ROOM_COLORS, type HomeCar } from '../model';
import type { PlacedRoom } from './layout';
import { Desk, Kitchen, Laundry, Library, Lounge, Trunk } from './furniture';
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
	const plugged = (car: HomeCar) => !car.away && !!car.charge;
	const k = Math.min(...shown.map((car) => (slot - 6) / (89 + (plugged(car) ? PLUG : 0))), (room.h - LABEL) / 46, 1.35);
	return (
		<>
			<clipPath id="garage"><rect x={room.x + 8} y={room.y + 8} width={room.w - 16} height={room.h - 8} /></clipPath>
			<path d={`M${room.x + 8} ${room.y + 8}H${room.x + room.w - 8}V${room.y + room.h}H${room.x + 8}Z`} fill="#f6f0e6" />
			<path d={`M${room.x + 8} ${room.y + 8}H${room.x + room.w - 8}v7H${room.x + 8}Z`} fill="#8d8478" />
			<g clipPath="url(#garage)">
				{shown.map((car, i) => {
					const wide = 89 + (plugged(car) ? PLUG * 2 : 0);
					return (
						<g key={car.id} transform={`translate(${room.x + 10 + slot * i + (slot - wide * k) / 2 + (wide - 89) * k * 0.75} ${room.y + room.h - 4 - 48.500 * k}) scale(${k})`}>
							{plugged(car) && <CarPlug charge={car.charge!} />}
							<g className={car.away ? undefined : 'mo-drive'} style={{ animationDelay: `${i * 0.18}s` }}><CarDrawing shape={car.shape} color={car.color} away={car.away} /></g>
							{plugged(car) && car.charge === 'charging' && <CarBolts />}
						</g>
					);
				})}
			</g>
		</>
	);
}

export function RoomDrawing({ room, day, cars, palette }: { room: PlacedRoom; day: number; cars: HomeCar[]; palette: Palette }) {
	if (room.attic) return <Attic room={room} p={palette} />;
	return (
		<>
			<rect x={room.x} y={room.y} width={room.w} height={room.h} fill={ROOM_COLORS[room.id]} />
			{room.id === 'cars' && <Garage room={room} cars={cars} />}
			{room.id === 'agenda' && <Standing room={room} span={96}><Desk day={day} /></Standing>}
			{room.id === 'shopping' && <Standing room={room} span={96}><Kitchen glass={palette.glass} /></Standing>}
			{room.id === 'chat' && <Standing room={room} span={100}><Lounge /></Standing>}
			{room.id === 'todo' && <Standing room={room} span={94}><Laundry /></Standing>}
			{room.id === 'infos' && <Standing room={room} span={94}><Library /></Standing>}
		</>
	);
}
