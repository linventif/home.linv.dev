import type { ReactNode } from 'react';

/** Cars face right, on an 89 × 49 canvas, wheels on the ground. */
interface Shape {
	label: string;
	body: string;
	glass: string;
	/** Centres of the wheels. */
	wheels: [number, number];
	light: ReactNode;
	/** Under or over the body. */
	back?: ReactNode;
	front?: ReactNode;
	/** Smooth covers instead of open rims. */
	covers?: boolean;
	/** Hub caps. */
	chrome?: boolean;
}

export const CAR_SHAPES: Record<string, Shape> = {
	city: {
		label: 'Citadine',
		body: 'M9 38V26c0-4 1-6 3-9l6-9c2-3 5-4 9-4h18c5 0 8 1 11 5l9 12c9 1 14 5 14 12v5Z',
		glass: 'M17 22l5-9c1-2 3-3 5-3h9v12ZM41 10h5c3 0 5 1 7 3l6 9H41Z',
		wheels: [23, 64],
		light: <ellipse cx="75" cy="27" rx="3" ry="2.600" fill="#ffe28a" />,
	},
	classic: {
		label: 'Ancienne',
		body: 'M4 38c0-9 4-15 13-16C21 11 31 5 44 5c12 0 21 6 25 17 10 1 16 7 16 16Z',
		glass: 'M23 21c3-7 9-11 17-11v11ZM45 10c8 1 14 5 17 11H45Z',
		wheels: [20, 68],
		light: <circle cx="79" cy="27" r="4" fill="#ffe28a" stroke="#e8ecf0" strokeWidth="1.500" />,
		front: (
			<>
				<path d="M7 36a13.500 13.500 0 0 1 26 0M55 36a13.500 13.500 0 0 1 26 0" fill="none" stroke="#0003" strokeWidth="3" />
				<path d="M1 37h7M81 37h7" stroke="#dfe5ea" strokeWidth="3.500" strokeLinecap="round" />
			</>
		),
		chrome: true,
	},
	electric: {
		label: 'Électrique',
		body: 'M3 38v-6c0-5 2-8 8-10C21 13 31 8 44 8c14 0 24 6 32 14 7 1 10 4 10 10v6Z',
		glass: 'M19 21c7-6 14-9 23-9v9ZM46 12c9 0 17 4 23 9H46Z',
		wheels: [21, 68],
		light: <path d="M77 26l7 2" stroke="#fff6cf" strokeWidth="2.400" strokeLinecap="round" />,
		front: (
			<>
				<path d="M4 27l6 1" stroke="#ff5a4d" strokeWidth="2.200" strokeLinecap="round" />
				<path d="M46 24l-6 7h5l-2 6 7-8h-5l2-5Z" fill="#fff" />
			</>
		),
		covers: true,
	},
	family: {
		label: 'Familiale',
		body: 'M4 38V20c0-3 1-5 2-7l4-7c1-2 3-2 5-2h40c4 0 6 1 8 4l8 12c10 1 15 4 15 12v6Z',
		glass: 'M10 19l4-9h10v9ZM28 10h13v9H28ZM45 10h9c3 0 4 1 5 3l5 6H45Z',
		wheels: [21, 69],
		light: <rect x="80" y="24" width="5" height="4" rx="1.500" fill="#ffe28a" />,
		back: <path d="M16 4V1h38l2 3" fill="none" stroke="#59616b" strokeWidth="2.200" strokeLinejoin="round" />,
	},
	van: {
		label: 'Utilitaire',
		body: 'M4 38V5c0-3 1-4 4-4h46c5 0 7 1 10 5l9 13c9 1 13 4 13 11v8Z',
		glass: 'M52 7h3c3 0 4 1 6 3l6 9H52Z',
		wheels: [21, 69],
		light: <rect x="80" y="23" width="5" height="5" rx="1.500" fill="#ffe28a" />,
		front: (
			<>
				<path d="M28 5v29M47 5v29" stroke="#0002" strokeWidth="1.800" />
				<path d="M31 21h6" stroke="#0005" strokeWidth="2" strokeLinecap="round" />
			</>
		),
	},
	cabriolet: {
		label: 'Cabriolet',
		body: 'M3 38v-9c0-5 2-7 7-7h47c4 0 8 0 13 1 11 1 16 4 16 10v5Z',
		glass: 'M50 22l9-13 2 1-4 12Z',
		wheels: [21, 69],
		light: <ellipse cx="80" cy="28" rx="3.200" ry="2.200" fill="#ffe28a" />,
		front: <path d="M49 23l10-15" stroke="#59616b" strokeWidth="2.200" strokeLinecap="round" />,
		back: <path d="M22 23V13a3.500 3.500 0 0 1 7 0v10ZM37 23V13a3.500 3.500 0 0 1 7 0v10ZM8 23c1-5 5-6 10-6v6Z" fill="#4a3428" />,
	},
};

/** The chosen drawing, or one that suits the engine. An unknown name can come from another version. */
export function carShape(car: { shape?: string | null; is_electric: boolean }): string {
	return car.shape && car.shape in CAR_SHAPES ? car.shape : car.is_electric ? 'electric' : 'city';
}

/** To place inside an existing SVG. `away`: only the outline of the empty parking spot. */
export function CarDrawing({ shape, color, away = false }: { shape: string; color: string; away?: boolean }) {
	const s = CAR_SHAPES[shape] ?? CAR_SHAPES.city!;
	if (away) return <path d={s.body} fill="none" stroke="#8d8174" strokeWidth="2.500" strokeDasharray="6 5" strokeLinejoin="round" />;
	return (
		<>
			{s.back}
			<path d={s.body} fill={color} />
			<path d={s.glass} fill="#dff3fb" />
			<path d={`M${s.wheels[0]} 34H${s.wheels[1]}v4H${s.wheels[0]}Z`} fill="#0002" />
			{s.front}
			{s.light}
			{s.wheels.map((cx) => (
				<g key={cx}>
					<circle cx={cx} cy="40" r="8.500" fill="#22262e" />
					<circle cx={cx} cy="40" r={s.covers ? 6 : s.chrome ? 5 : 3.5} fill="#cfd4da" />
					{s.covers && <path d={`M${cx - 4.200} 40h8.400M${cx} 35.800v8.400`} stroke="#8b939c" strokeWidth="1.500" />}
					{s.chrome && <circle cx={cx} cy="40" r="2" fill="#8b939c" />}
				</g>
			))}
		</>
	);
}

/** Room taken on the left of a car by its wall box. */
export const PLUG = 15;
/** Wall box and cable of a plugged car, drawn before the car on the same canvas. */
export function CarPlug({ charge }: { charge: 'charging' | 'charged' }) {
	const busy = charge === 'charging';
	return (
		<>
			<rect x="-14" y="-3" width="13" height="19" rx="3" fill="#fbfbfd" stroke="#8d8478" strokeWidth="1.200" />
			<path d="M-6.500 0l-4 6h3l-1 4.500 4.500-6.500h-3l1.500-4Z" fill={busy ? '#f0a500' : '#2f9e58'} />
			<circle className={busy ? 'mo-light' : undefined} cx="-7.500" cy="13" r="1.500" fill={busy ? '#3dbb6a' : '#2f9e58'} />
			<path d="M-7.500 16v13c0 15 13 14 20 2" fill="none" stroke="#33241c" strokeWidth="3" strokeLinecap="round" />
			{busy && <path className="mo-flow" d="M-7.500 16v13c0 15 13 14 20 2" fill="none" stroke="#7ee08a" strokeWidth="1.500" strokeDasharray="4 6" strokeLinecap="round" />}
		</>
	);
}
/** Little bolts over a car that is filling up. */
export function CarBolts() {
	return [28, 45, 60].map((x, i) => (
		<g key={x} className="mo-bolt" style={{ animationDelay: `${-i * 0.8}s` }}><path d={`M${x} ${-9 + (i % 2) * 3}l-5 7.500h3.700l-1.600 6 6-8.500h-3.700l1.900-5Z`} fill="#ffca3a" stroke="#fff" strokeWidth="1.200" strokeLinejoin="round" paintOrder="stroke" /></g>
	));
}

export function CarPicture({ shape, color, className }: { shape: string; color: string; className?: string }) {
	return <svg viewBox="0 -1 89 51" className={className} aria-hidden="true"><CarDrawing shape={shape} color={color} /></svg>;
}
