import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { HomeViewProps, OutsideKind } from '../model';
import type { Look } from '../look';
import { layoutHouse, type Rect, type Scene } from './layout';
import { paletteOf, type Palette } from './palette';
import { RoomDrawing } from './Rooms';
import './house.css';

const box = (r: Rect): CSSProperties => ({ left: r.x, top: r.y, width: r.w, height: r.h });

/** A cutaway house that only has the rooms people use. */
export function HouseScene({ rooms, names, tags, cars, outside, roof, look, day, mail, onOpen, children }: HomeViewProps) {
	const ref = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState({ width: 0, height: 0 });
	useLayoutEffect(() => {
		const el = ref.current!;
		const read = () => setSize({ width: el.clientWidth, height: el.clientHeight });
		read();
		const watch = new ResizeObserver(read);
		watch.observe(el);
		return () => watch.disconnect();
	}, []);
	const kinds = outside.map((o) => o.kind).join();
	const scene = useMemo(
		() => (size.width ? layoutHouse({ ...size, rooms, cars: cars.length, outside: kinds ? (kinds.split(',') as OutsideKind[]) : [], roof }) : null),
		[size, rooms, cars.length, kinds, roof],
	);
	const palette = paletteOf(look);

	return (
		<div ref={ref} data-bar-top={palette.sky[0]} data-bar-bottom={palette.ground[1]} className="house" style={{ '--sky': palette.sky[0], '--soil': palette.ground[1], '--ink': palette.ink } as CSSProperties}>
			{scene && (
				<div className="house-in" style={{ height: scene.height }}>
					<svg width={scene.width} height={scene.height} aria-hidden="true">
						<Landscape scene={scene} palette={palette} look={look} />
						<Roof scene={scene} palette={palette} snow={look.season === 'winter'} />
						{scene.rooms.map((room) => <RoomDrawing key={room.id} room={room} day={day} cars={cars} palette={palette} />)}
						<Door hall={scene.hall} palette={palette} />
						<Frame scene={scene} palette={palette} />
						<Outdoors scene={scene} palette={palette} todo={rooms.includes('todo')} mail={mail} />
					</svg>
					{scene.rooms.map((room) => {
						const tag = tags[room.id] ?? { title: names[room.id] };
						return (
							<button key={room.id} type="button" className={`house-room${room.attic ? ' attic' : ''}`} style={box(room)} onClick={() => onOpen(room.id)}>
								<span className="sr">{names[room.id]} : </span>
								<span className={`house-tag${tag.hot ? ' hot' : ''}`}><b>{tag.title}</b>{tag.sub && <small>{tag.sub}</small>}</span>
							</button>
						);
					})}
					<button type="button" className="house-room" style={box(scene.hall)} onClick={() => onOpen('door')} aria-label={names.door} />
					{scene.outside.map((spot) => {
						const label = outside.find((o) => o.kind === spot.kind)?.label;
						return (
							<button key={spot.kind} type="button" className={`house-room out ${spot.kind}`} style={box(spot)} onClick={() => onOpen('outside')} aria-label={`${names.outside}${label ? ` : ${label}` : ''}`}>
								{label && <span className="house-tag"><b>{label}</b></span>}
							</button>
						);
					})}
					<button type="button" className="house-room" style={box(scene.mailbox)} onClick={() => onOpen('mail')} aria-label={`${names.mail}${mail ? ` : ${mail}` : ''}`}>
						{mail > 0 && <span className="house-badge">{mail > 9 ? '9+' : mail}</span>}
					</button>
				</div>
			)}
			<div className="house-top">{children}</div>
		</div>
	);
}

const SPOTS = [[0.08, 0.1], [0.2, 0.2], [0.33, 0.07], [0.47, 0.16], [0.62, 0.06], [0.78, 0.18], [0.91, 0.09], [0.04, 0.32], [0.95, 0.3], [0.03, 0.5], [0.97, 0.52]];

function Landscape({ scene: { width: w, height: h, ground, house, roof }, palette: p, look }: { scene: Scene; palette: Palette; look: Look }) {
	const sun = { x: Math.min(w - 44, house.x + house.w + 4), y: 92 };
	const tree = { x: house.x + 4, y: roof.base - 6 };
	return (
		<>
			<defs>
				<linearGradient id="house-sky" x2="0" y2="1"><stop stopColor={p.sky[0]} /><stop offset="1" stopColor={p.sky[1]} /></linearGradient>
			</defs>
			<rect width={w} height={h} fill="url(#house-sky)" />
			{look.night && SPOTS.map(([x, y], i) => <circle key={i} cx={x * w} cy={y * ground + 30} r={i % 3 ? 1.3 : 2} fill="#fff" />)}
			<circle cx={sun.x} cy={sun.y} r={look.night ? 15 : 20} fill={look.night ? '#ffeeb0' : '#fff3c4'} />
			{look.night && <circle cx={sun.x + 7} cy={sun.y - 5} r="13" fill={p.sky[0]} />}
			{!look.night && <path d={`M${house.x - 6} 104c3-9 15-9 18-2 7-5 16 0 15 7h-35Z`} fill="#fff" opacity=".9" />}
			<path d={`M0 ${ground - 12}Q${w * 0.3} ${ground - 34} ${w * 0.55} ${ground - 14}T${w} ${ground - 18}V${h}H0Z`} fill={p.ground[0]} />
			{/* Trees behind the roof slopes. */}
			{[tree.x, house.x + house.w - 2].map((x, i) => (
				<g key={i} transform={`translate(${x} ${tree.y})`}>
					<path d={`M0 ${ground - tree.y}V-14`} stroke="#6b4030" strokeWidth="5" />
					{[[-9, -10, 13], [9, -12, 14], [0, -26, 15]].map(([cx, cy, r]) => <circle key={cx} cx={cx} cy={cy} r={r} fill={p.leaves[0]} />)}
					<circle cx="-3" cy="-29" r="8" fill={p.leaves[1]} />
				</g>
			))}
			{p.falling && SPOTS.map(([x, y], i) => <ellipse key={i} cx={x * w} cy={y * ground + 60} rx={look.season === 'winter' ? 2.4 : 3.4} ry={look.season === 'winter' ? 2.4 : 2} transform={`rotate(${i * 40} ${x * w} ${y * ground + 60})`} fill={p.falling!} />)}
		</>
	);
}

function Roof({ scene: { roof, house: b }, palette: p, snow }: { scene: Scene; palette: Palette; snow: boolean }) {
	const cx = b.x + b.w / 2;
	if (roof.kind === 'flat')
		return (
			<>
				<path d={`M${b.x + 30} ${roof.top - 14}h30v20h-30Z`} fill={p.roofEdge} />
				<rect x={b.x - 8} y={roof.top + 4} width={b.w + 16} height="20" rx="3" fill={p.roof} />
				{snow && <rect x={b.x - 10} y={roof.top - 1} width={b.w + 20} height="9" rx="4.500" fill="#fff" />}
			</>
		);
	const slope = `M${b.x - 14} ${roof.base}L${cx} ${roof.top + 4} ${b.x + b.w + 14} ${roof.base}`;
	return (
		<>
			<rect x={b.x + b.w * 0.72} y={roof.top + 14} width="20" height={(roof.base - roof.top) * 0.6} fill={p.roofEdge} />
			{snow && <rect x={b.x + b.w * 0.72 - 3} y={roof.top + 10} width="26" height="8" rx="4" fill="#fff" />}
			<path d={`${slope}Z`} fill={p.roof} stroke={p.roof} strokeWidth="6" strokeLinejoin="round" />
			{snow && <path d={slope} fill="none" stroke="#fff" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />}
		</>
	);
}

function Door({ hall: r, palette: p }: { hall: Rect; palette: Palette }) {
	const h = Math.min(r.h - 18, 92);
	const y = r.y + r.h;
	return (
		<>
			<rect x={r.x} y={r.y} width={r.w} height={r.h} fill="#efe3d2" />
			<path d={`M${r.x + 8} ${y}V${y - h + 6}a6 6 0 0 1 6-6h${r.w - 24}a6 6 0 0 1 6 6V${y}Z`} fill="#2f6f64" />
			<rect x={r.x + 14} y={y - h + 9} width={r.w - 24} height="22" rx="2" fill={p.glass} />
			<circle cx={r.x + r.w - 10} cy={y - h * 0.42} r="2.600" fill="#ffd54d" />
		</>
	);
}

/** Outer walls, floors and partitions, drawn over the rooms. */
function Frame({ scene: { house: b, rooms, hall }, palette: p }: { scene: Scene; palette: Palette }) {
	const inside = rooms.filter((r) => !r.attic);
	return (
		<g fill={p.frame}>
			{[...new Set([b.y, ...inside.map((r) => r.y), b.y + b.h])].map((y) => <rect key={y} x={b.x - 4} y={y - 4} width={b.w + 8} height="8" />)}
			{inside.filter((r) => r.x > b.x + 1).map((r) => <rect key={r.id} x={r.x - 3} y={r.y} width="6" height={r.h} />)}
			<rect x={hall.x - 3} y={hall.y} width="6" height={hall.h} />
			<rect x={b.x - 4} y={b.y} width="7" height={b.h} />
			<rect x={b.x + b.w - 3} y={b.y} width="7" height={b.h} />
		</g>
	);
}

function Outdoors({ scene: { width: w, height: h, ground, house, outside, mailbox: m }, palette: p, todo, mail }: { scene: Scene; palette: Palette; todo: boolean; mail: number }) {
	return (
		<>
			<path d={`M0 ${ground + 22}Q${w * 0.4} ${ground + 8} ${w} ${ground + 20}V${h}H0Z`} fill={p.ground[1]} />
			<path d={`M${house.x + house.w - 42} ${ground + 4}h32l14 ${h - ground}h-64Z`} fill="#e8d6b4" opacity=".75" />
			{todo && (
				<g transform={`translate(${house.x - 17} ${ground + 12})`}>
					<path d="M1-24h20l-2 26H3Z" fill="#3d8b4d" />
					<rect x="-1" y="-29" width="24" height="6" rx="2" fill="#2c6a39" />
				</g>
			)}
			{outside.map((o) => <Equipment key={o.kind} spot={o} />)}
			<g transform={`translate(${m.x + 8} ${m.y + 16})`}>
				<path d="M17 38V20" stroke="#5a3a22" strokeWidth="5" />
				<path d="M0 22V9A9 9 0 0 1 9 0h20a9 9 0 0 1 9 9v13Z" fill="#1c6dd0" />
				<path d="M18 22V9a9 9 0 0 1 18 0v13Z" fill="#144f98" />
				<path d={mail ? 'M38 10V-9h11v8h-7v11Z' : 'M38 14h13v4H38Z'} fill="#e5352b" />
			</g>
		</>
	);
}

function Equipment({ spot: s }: { spot: Rect & { kind: OutsideKind } }) {
	const cx = s.x + s.w / 2;
	if (s.kind === 'pool') {
		const rx = Math.min(s.w / 2, 92);
		return (
			<>
				<ellipse cx={cx} cy={s.y + 28} rx={rx + 6} ry="25" fill="#f4e8d2" />
				<ellipse cx={cx} cy={s.y + 28} rx={rx} ry="20" fill="#35bfe8" />
				<path d={`M${cx - rx * 0.7} ${s.y + 24}q8-5 16 0t16 0M${cx + rx * 0.2} ${s.y + 35}q8-5 16 0t16 0`} stroke="#c9f4ff" strokeWidth="2.500" fill="none" strokeLinecap="round" />
			</>
		);
	}
	if (s.kind === 'garden')
		return (
			<g transform={`translate(${cx - 48} ${s.y + 14})`}>
				<rect y="20" width="96" height="20" rx="3" fill="#8a5a34" />
				<path d="M4 20h88v5H4Z" fill="#5a3a22" />
				{[14, 38, 62, 84].map((x, i) => <path key={x} d={`M${x} 20c-9-4-8-13 0-17 8 4 9 13 0 17Z`} fill={i % 2 ? '#4fa04c' : '#76c05a'} />)}
				<circle cx="38" cy="9" r="3.500" fill="#e5352b" />
				<circle cx="84" cy="10" r="3.500" fill="#e5352b" />
			</g>
		);
	if (s.kind === 'solar')
		return (
			<g transform={`translate(${s.x + 8} ${s.y + 10}) skewY(33)`}>
				<rect width="52" height="22" rx="2" fill="#1d3f7a" stroke="#dfe8f5" strokeWidth="2" />
				<path d="M17 0v22M35 0v22M0 11h52" stroke="#7fa4dc" strokeWidth="1.500" />
			</g>
		);
	return (
		<g transform={`translate(${cx} ${s.y + s.h})`} fill="none" strokeLinecap="round">
			<path d="M0 6v-32" stroke="#4a4552" strokeWidth="4" />
			<circle cy="-28" r="4.500" fill="#e5352b" />
			<path d="M-10-20a12 12 0 0 1 0-16M10-20a12 12 0 0 0 0-16" stroke="#fff" strokeWidth="3" />
		</g>
	);
}
