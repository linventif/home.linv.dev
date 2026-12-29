import type { ReactNode } from 'react';
import { ART } from '../home/house/furniture';
import { paletteOf, type Palette } from '../home/house/palette';
import { Weather } from '../home/house/Weather';
import type { Look } from '../home/look';
import type { Dashboard, Me } from '../lib/types';
import { CarBolts, CarDrawing, CarPlug, PLUG, carShape } from './CarShape';
import { Face, knownFace } from './Face';
import '../home/house/motion.css';

type Cars = Dashboard['cars'];

function Garage({ cars }: { cars: Cars }) {
	const plugged = (car: Cars[number]) => !car.current && !!car.charge;
	let x = 6;
	const slots = cars.slice(0, 3).map((car) => {
		const at = x + (plugged(car) ? PLUG : 0);
		x = at + 89 + 10;
		return at;
	});
	return (
		<svg viewBox={`0 -12 ${Math.max(x, 110)} 62`} preserveAspectRatio="xMaxYMax meet" className="room-art wide">
			{cars.slice(0, 3).map((car, i) => (
				<g key={car.id} transform={`translate(${slots[i]} 0)`}>
					{plugged(car) && <CarPlug charge={car.charge!} />}
					<g className={car.current ? undefined : 'mo-drive'} style={{ animationDelay: `${i * 0.15}s` }}><CarDrawing shape={carShape(car)} color={car.color} away={!!car.current} /></g>
					{plugged(car) && car.charge === 'charging' && <CarBolts />}
				</g>
			))}
		</svg>
	);
}

/** A view of the garden, with the weather of the season. */
function Pane({ palette, look }: { palette: Palette; look: Look }) {
	return (
		<div className="room-pane" style={{ background: `linear-gradient(${palette.sky[0]}, ${palette.sky[1]} 62%, ${palette.ground[0]} 63%)` }}>
			<Weather look={look} />
		</div>
	);
}

/** The room of the page: its furniture stands on the floor, and the page says its first words in it. */
export function RoomTop({ place, me, cars, look, mail, say }: { place: string; me: Me; cars: Cars; look: Look; mail: number; say: (el: HTMLElement | null) => void }) {
	const art = ART[place] ?? ART.rules!;
	const palette = paletteOf(look);
	const mirror: ReactNode = knownFace(me.face) && <Face face={me.face} />;
	return (
		<div className={`room-scene ${art.outdoor && place !== 'cars' ? 'outdoor' : ''}`} style={art.outdoor ? { background: `linear-gradient(${palette.sky[0]}, ${palette.sky[1]})` } : undefined}>
			{art.outdoor ? <Weather look={look} /> : <Pane palette={palette} look={look} />}
			{place === 'cars' && cars.length > 0 ? <Garage cars={cars} /> : (
				<svg viewBox={`-4 -60 ${art.width + 8} 61`} preserveAspectRatio="xMaxYMax meet" className="room-art" aria-hidden="true">
					{art.draw({ day: new Date().getDate(), glass: palette.glass, mirror, flag: mail > 0, pool: me.house.equipment.includes('pool') })}
				</svg>
			)}
			<div className="room-say" ref={say} />
			<div className="room-floor" style={art.outdoor ? { background: palette.ground[0] } : undefined} />
		</div>
	);
}
