import type { ReactNode } from 'react';

/** Drawn on a 48 × 48 square, over the colour of the person: head around (24, 23), shoulders at the bottom. */
interface Style {
	label: string;
	/** Behind the head. */
	back?: (tint: string) => ReactNode;
	/** Over the face. */
	front?: (tint: string) => ReactNode;
	/** What the second colour is about, hair unless said otherwise. */
	tint?: 'fabric' | 'none';
}

export const SKINS = ['#ffe0c9', '#f7c9a1', '#dfa273', '#b97a4c', '#8a5535', '#5d3926'];
export const HAIR = ['#2b2226', '#5c3a26', '#a5652f', '#e8b65c', '#cf5228', '#c4c0c2', '#e0609a'];
export const FABRIC = ['#2b2f45', '#2f7a78', '#7d3f63', '#e9b44c', '#cf5a3c', '#e9e2d6', '#4d7bd0'];

const cap = 'M13.5 21.500C13 12.5 17.5 9 24 9s11 3.5 10.5 12.500c-1.3-4-3.5-5.5-10.5-5.500s-9.2 1.5-10.5 5.500Z';
const fringe = 'M13.5 22.500C12.5 12.5 17.5 8.5 24 8.500s11.5 4 10.5 14c-4.5-.6-8-2.7-10-6.2-2 3.6-5.5 5.7-11 6.200Z';
const sweep = 'M13.5 22C12 13 16.5 8.3 23.5 8c7.5-.3 12 4.5 11 14-1.7-1.3-2.7-3.3-3.2-5.5-5 1.3-10 .8-13.3-1.5-.8 3-2.3 5.5-4.5 7Z';
const dots = (list: number[][], fill: string) => list.map(([x, y, r]) => <circle key={`${x},${y}`} cx={x} cy={y} r={r} fill={fill} />);

export const PEOPLE: Record<string, Style> = {
	short: { label: 'Cheveux courts', front: (c) => <path d={sweep} fill={c} /> },
	buzz: { label: 'Cheveux ras', front: (c) => <path d={cap} fill={c} /> },
	beard: {
		label: 'Barbe',
		front: (c) => <><path d={sweep} fill={c} /><path d="M13.7 23c.3 9 4.3 13.5 10.3 13.500S34 32 34.3 23c-1.2 2.7-2.8 3.9-5 3.5-3.2-.7-7.4-.7-10.6 0-2.2.4-3.8-.8-5-3.500Z" fill={c} /><path d="M21.5 30c1.5 1.2 3.5 1.2 5 0" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" /></>,
	},
	moustache: { label: 'Moustache', front: (c) => <><path d="M13 24c-1-4 0-7 2-8.5.4 2.7.2 5.5-.6 8.500ZM35 24c1-4 0-7-2-8.5-.4 2.7-.2 5.5.6 8.500Z" fill={c} /><path d="M24 27c2.5-1.7 5-.8 6.5 1.5-2.2.9-4.7.8-6.5-.3-1.8 1.1-4.3 1.2-6.5.3C19 26.2 21.5 25.3 24 27Z" fill={c} /></> },
	bald: { label: 'Sans cheveux', tint: 'none' },
	curly: {
		label: 'Bouclés',
		back: (c) => dots([[13.5, 19, 4], [34.5, 19, 4]], c),
		front: (c) => dots([[15, 15, 4.2], [19, 11, 4.4], [24, 9.5, 4.6], [29, 11, 4.4], [33, 15, 4.2], [21.5, 14, 3.4], [27, 14, 3.4]], c),
	},
	afro: { label: 'Afro', back: (c) => <circle cx="24" cy="18.5" r="15.5" fill={c} />, front: (c) => <path d={cap} fill={c} /> },
	bob: { label: 'Carré', back: (c) => <path d="M11 33V20C11 12 16 7.5 24 7.500S37 12 37 20v13c0 1.3-.8 2-2 2H13c-1.2 0-2-.7-2-2Z" fill={c} />, front: (c) => <path d={fringe} fill={c} /> },
	long: { label: 'Longs', back: (c) => <path d="M10.5 44c1-5 .5-9 .5-13V20C11 12 16 7.5 24 7.500S37 12 37 20v11c0 4-.5 8 .5 13Z" fill={c} />, front: (c) => <path d={fringe} fill={c} /> },
	ponytail: { label: 'Queue de cheval', back: (c) => <path d="M30 9c8-1 12 4 11.5 11-.3 5-2 9-5.5 12 .7-7-1-14-6-18Z" fill={c} />, front: (c) => <path d={sweep} fill={c} /> },
	bun: { label: 'Chignon', back: (c) => <circle cx="24" cy="7.5" r="5.5" fill={c} />, front: (c) => <path d={cap} fill={c} /> },
	pigtails: {
		label: 'Couettes',
		back: (c) => <><ellipse cx="9" cy="24" rx="4.5" ry="7" fill={c} /><ellipse cx="39" cy="24" rx="4.5" ry="7" fill={c} /><circle cx="12" cy="18.5" r="2" fill="#fff" /><circle cx="36" cy="18.5" r="2" fill="#fff" /></>,
		front: (c) => <path d={fringe} fill={c} />,
	},
	scarf: {
		label: 'Foulard', tint: 'fabric',
		back: (c) => <path d="M10 42c1.5-5 1-13 1-21C11 12 16 6.5 24 6.500S37 12 37 21c0 8-.5 16 1 21Z" fill={c} />,
		front: (c) => <path fillRule="evenodd" d="M24 7C15.5 7 12 13 12 21c0 10 4 19 12 19s12-9 12-19C36 13 32.5 7 24 7Zm0 7c5.5 0 8 3.5 8 9s-3.2 10.5-8 10.500S16 28.5 16 23s2.5-9 8-9Z" fill={c} />,
	},
	cap: { label: 'Casquette', tint: 'fabric', front: (c) => <><path d="M13.5 18C13.5 11 17.5 7.5 24 7.500S34.5 11 34.5 18Z" fill={c} /><path d="M12.5 17.500h26c2.5 0 2.5 3.3 0 3.3-9 0-17-.3-26 0Z" fill={c} /><path d="M12.5 17.500h26c2.5 0 2.5 3.3 0 3.3-9 0-17-.3-26 0Z" fill="#000" opacity=".18" /></> },
};

const eye = '#2b2226';
const Eyes = ({ y = 24, gap = 4, r = 1.6 }: { y?: number; gap?: number; r?: number }) => <>{dots([[24 - gap, y, r], [24 + gap, y, r]], eye)}</>;
const Smile = ({ y = 28.5 }: { y?: number }) => <path d={`M20.5 ${y}c1.8 2.6 5.2 2.6 7 0`} fill="none" stroke={eye} strokeWidth="1.5" strokeLinecap="round" />;
const Body = ({ fill }: { fill: string }) => <path d="M8 49c0-9 6.5-13 16-13s16 4 16 13Z" fill={fill} />;

export const CREATURES: Record<string, { label: string; draw: ReactNode }> = {
	cat: { label: 'Chat', draw: <><Body fill="#ee9b45" /><path d="m11 8 1 12 9-7ZM37 8l-1 12-9-7Z" fill="#ee9b45" /><path d="m13.5 12 .5 6 4.5-3.500ZM34.5 12l-.5 6-4.5-3.500Z" fill="#ffc9b0" /><rect x="10.5" y="12.5" width="27" height="25" rx="12.5" fill="#f5ab58" /><path d="M24 13v5M19.5 13.500l.8 4M28.5 13.500l-.8 4" stroke="#d17c2b" strokeWidth="1.8" strokeLinecap="round" /><Eyes y={24} gap={5.5} r={1.9} /><path d="M22.3 27.500h3.400L24 29.400Z" fill="#d9614c" /><path d="M21 31c1.2 1 2.5.8 3-.8.5 1.6 1.8 1.8 3 .8" fill="none" stroke={eye} strokeWidth="1.3" strokeLinecap="round" /></> },
	dog: { label: 'Chien', draw: <><Body fill="#d69a62" /><rect x="11.5" y="10" width="25" height="28" rx="12" fill="#e0aa74" /><path d="M14 11c-6-1-7.5 6-6.5 14 .3 3 5 3 6 0 1-4 2-8 .5-14ZM34 11c6-1 7.5 6 6.5 14-.3 3-5 3-6 0-1-4-2-8-.5-14Z" fill="#7a4a2d" /><ellipse cx="24" cy="30" rx="7.5" ry="6" fill="#fff3e2" /><Eyes y={22.5} gap={5} r={1.9} /><ellipse cx="24" cy="27" rx="2.7" ry="2" fill={eye} /><path d="M24 29v2m-3 .3c1.5 1.6 4.5 1.6 6 0" fill="none" stroke={eye} strokeWidth="1.3" strokeLinecap="round" /></> },
	fox: { label: 'Renard', draw: <><Body fill="#e06a28" /><path d="m9.5 6 1.5 15 11-9ZM38.5 6 37 21l-11-9Z" fill="#e06a28" /><path d="m12 10.5.8 7 5-4.500ZM36 10.500l-.8 7-5-4.500Z" fill="#5b2f22" /><path d="M10 20c0-6 6-9.5 14-9.500S38 14 38 20c0 8-7 18-14 18S10 28 10 20Z" fill="#f07f37" /><path d="M10.2 22c4.3-1 9.3 2 13.8 9 4.5-7 9.5-10 13.8-9C36.5 30 30.5 38 24 38s-12.5-8-13.8-16Z" fill="#fff6ea" /><Eyes y={24} gap={6} r={1.8} /><ellipse cx="24" cy="34.5" rx="2.6" ry="2" fill={eye} /></> },
	bear: { label: 'Ours', draw: <><Body fill="#8c5a3b" />{dots([[13, 13, 5], [35, 13, 5]], '#8c5a3b')}{dots([[13, 13, 2.5], [35, 13, 2.5]], '#e3b98d')}<rect x="10" y="11" width="28" height="27" rx="13" fill="#a26c49" /><ellipse cx="24" cy="30" rx="7" ry="5.5" fill="#ecccaa" /><Eyes y={22.5} gap={5.5} r={1.8} /><ellipse cx="24" cy="27.8" rx="2.6" ry="1.8" fill={eye} /><path d="M21.5 31.500c1.5 1.3 3.5 1.3 5 0" fill="none" stroke={eye} strokeWidth="1.3" strokeLinecap="round" /></> },
	rabbit: { label: 'Lapin', draw: <><Body fill="#e9e4ea" /><ellipse cx="18" cy="10" rx="4" ry="9.5" fill="#f8f5f8" /><ellipse cx="30" cy="10" rx="4" ry="9.5" fill="#f8f5f8" /><ellipse cx="18" cy="11" rx="1.8" ry="6.5" fill="#ffb3bd" /><ellipse cx="30" cy="11" rx="1.8" ry="6.5" fill="#ffb3bd" /><rect x="11.5" y="16" width="25" height="22" rx="11" fill="#fff" />{dots([[16, 29.5, 2.3], [32, 29.5, 2.3]], '#ffd0d4')}<Eyes y={25.5} gap={5} r={1.8} /><path d="M22.6 28.500h2.800L24 30Z" fill="#e8788a" /><path d="M22.5 32h3v2.300h-3Z" fill="#fff" stroke="#cfc8d0" strokeWidth=".8" /></> },
	panda: { label: 'Panda', draw: <><Body fill="#2f2b33" />{dots([[13, 12.5, 5], [35, 12.5, 5]], '#2f2b33')}<rect x="10" y="11" width="28" height="27" rx="13" fill="#fff" /><ellipse cx="18" cy="24" rx="3.8" ry="4.6" transform="rotate(25 18 24)" fill="#2f2b33" /><ellipse cx="30" cy="24" rx="3.8" ry="4.6" transform="rotate(-25 30 24)" fill="#2f2b33" />{dots([[18.6, 23.5, 1.5], [29.4, 23.5, 1.5]], '#fff')}<ellipse cx="24" cy="28.8" rx="2.3" ry="1.6" fill="#2f2b33" /><path d="M21.5 32c1.5 1.3 3.5 1.3 5 0" fill="none" stroke="#2f2b33" strokeWidth="1.3" strokeLinecap="round" /></> },
	frog: { label: 'Grenouille', draw: <><Body fill="#5aa843" />{dots([[15, 14.5, 6], [33, 14.5, 6]], '#74c354')}<rect x="9" y="15" width="30" height="22" rx="11" fill="#74c354" />{dots([[15, 14.5, 3.8], [33, 14.5, 3.8]], '#fff')}{dots([[15, 14.5, 1.9], [33, 14.5, 1.9]], eye)}<path d="M16 27c4 5 12 5 16 0" fill="none" stroke="#2d6323" strokeWidth="1.8" strokeLinecap="round" />{dots([[13.5, 25, 2], [34.5, 25, 2]], '#ff9d8a')}</> },
	owl: { label: 'Hibou', draw: <><Body fill="#6f5140" /><path d="m11 8 4 8 6-3ZM37 8l-4 8-6-3Z" fill="#6f5140" /><rect x="10.5" y="10.5" width="27" height="28" rx="13" fill="#8c6a54" />{dots([[17.7, 22.5, 6.3], [30.3, 22.5, 6.3]], '#fff4df')}{dots([[17.7, 22.5, 3], [30.3, 22.5, 3]], eye)}{dots([[18.7, 21.5, 1], [31.3, 21.5, 1]], '#fff')}<path d="M21.5 26.500h5L24 31.500Z" fill="#f2a93b" /></> },
	ghost: { label: 'Fantôme', draw: <><path d="M10 48V22C10 13 16 7.5 24 7.500S38 13 38 22v26l-4.7-4-4.6 4L24 44l-4.7 4-4.6-4Z" fill="#fff" />{dots([[15.5, 28, 2.2], [32.5, 28, 2.2]], '#ffc9cf')}<Eyes y={23} gap={5} r={2.2} /><ellipse cx="24" cy="29.5" rx="2.3" ry="2.9" fill={eye} /></> },
	robot: { label: 'Robot', draw: <><Body fill="#7d8fa3" /><path d="M24 11V6" stroke="#7d8fa3" strokeWidth="2" /><circle cx="24" cy="5" r="2.6" fill="#ffcf4a" /><rect x="7.5" y="20" width="4" height="8" rx="2" fill="#7d8fa3" /><rect x="36.5" y="20" width="4" height="8" rx="2" fill="#7d8fa3" /><rect x="10.5" y="10.5" width="27" height="25" rx="6" fill="#c3d0dc" /><rect x="14" y="15.5" width="20" height="10" rx="5" fill="#26324a" />{dots([[19.5, 20.5, 2], [28.5, 20.5, 2]], '#6ff0d8')}<path d="M19 30.500h10" stroke="#7d8fa3" strokeWidth="2" strokeLinecap="round" strokeDasharray="1.5 2.8" /></> },
};

export interface Person { style: string; skin: number; tint: number; glasses: boolean }
const letter = (i: number) => String.fromCharCode(97 + i);

/** « bob-bc-glasses »: hairstyle, second skin tone, third hair colour. */
export const personName = (p: Person) => `${p.style}-${letter(p.skin)}${letter(p.tint)}${p.glasses ? '-glasses' : ''}`;
export function parsePerson(face: string): Person | null {
	const [style, tones, extra] = face.split('-');
	if (!style || !(style in PEOPLE) || tones?.length !== 2) return null;
	const skin = tones.charCodeAt(0) - 97;
	const tint = tones.charCodeAt(1) - 97;
	return skin in SKINS && tint in HAIR ? { style, skin, tint, glasses: extra === 'glasses' } : null;
}
export const knownFace = (face: string | null | undefined): face is string => !!face && (face in CREATURES || !!parsePerson(face));

export function Face({ face }: { face: string }) {
	const person = parsePerson(face);
	let drawing: ReactNode = CREATURES[face]?.draw;
	if (person) {
		const style = PEOPLE[person.style]!;
		const tint = (style.tint === 'fabric' ? FABRIC : HAIR)[person.tint]!;
		const skin = SKINS[person.skin]!;
		drawing = (
			<>
				{style.back?.(tint)}
				<Body fill="#fff6e6" />
				<path d="M20 31h8v6a4 4 0 0 1-8 0Z" fill={skin} />
				<path d="M20 34c2.5 1.8 5.5 1.8 8 0v1.500c-2.5 2-5.5 2-8 0Z" fill="#000" opacity=".12" />
				{dots([[13.8, 24, 2.4], [34.2, 24, 2.4]], skin)}
				<rect x="14" y="11" width="20" height="24.5" rx="10" fill={skin} />
				{dots([[17.8, 27.5, 1.9], [30.2, 27.5, 1.9]], '#ff5b4a33')}
				<Eyes />
				{person.style !== 'moustache' && person.style !== 'beard' && <Smile />}
				{person.style === 'moustache' && <path d="M22 31c1.2.9 2.8.9 4 0" fill="none" stroke={eye} strokeWidth="1.3" strokeLinecap="round" />}
				{style.front?.(tint)}
				{person.glasses && <g fill="#ffffff40" stroke="#26324a" strokeWidth="1.4"><circle cx="19.5" cy="24" r="3.7" /><circle cx="28.5" cy="24" r="3.7" /><path d="M23.2 23.500q.8-.6 1.6 0M15.8 23.500l-2-.6M32.2 23.500l2-.6" fill="none" /></g>}
			</>
		);
	}
	return <svg viewBox="0 0 48 48" className="size-full" aria-hidden="true">{drawing}</svg>;
}
