import type { CSSProperties } from 'react';
import type { Look } from '../look';

const spread = (n: number, step: number) => Array.from({ length: n }, (_, i) => ((i * step + 7) % 100) / 100);
const vars = (style: CSSProperties & Record<`--${string}`, string>) => style as CSSProperties;

/** Three sheets of flakes at different speeds look like depth, for the price of three moving layers. */
const FLAKES = [
	{ t: '15s', r: [1.3, 1.6, 1.1], n: 14, opacity: 0.75 },
	{ t: '10s', r: [2.2, 1.8, 2.6], n: 10, opacity: 0.95 },
	{ t: '6.5s', r: [3.4, 2.9, 3.9], n: 4, opacity: 0.95 },
].map(({ t, r, n, opacity }, k) => {
	const flakes = spread(n, 61 + k * 12).map((x, i) => `<circle cx='${Math.round(8 + x * 224)}' cy='${Math.round(8 + ((i * 89 + k * 31) % 100) * 2.24)}' r='${r[i % 3]}'/>`).join('');
	return { t, opacity, image: `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240' fill='#fff'>${flakes}</svg>`)}")` };
});

function Snow({ sheets }: { sheets: number[] }) {
	return sheets.map((i) => (
		<div key={i} className="snow-sway" style={{ animationDelay: `${-i * 2.3}s` }}>
			<div className="snow" style={vars({ '--t': FLAKES[i]!.t, backgroundImage: FLAKES[i]!.image, opacity: FLAKES[i]!.opacity })} />
		</div>
	));
}

const PETALS = { spring: ['#ff9cbf', '#ffc6da', '#fff'], autumn: ['#e8742a', '#ffa53d', '#c8452b'] };

/** What falls or flies around the house. `front` passes before the house, the rest behind. */
export function Weather({ look: { season, night }, front = false }: { look: Look; front?: boolean }) {
	return (
		<div className="sky-sheet" style={{ containerType: 'size' }} aria-hidden="true">
			{season === 'winter' && <Snow sheets={front ? [2] : [0, 1]} />}
			{(season === 'spring' || season === 'autumn') && spread(front ? 4 : 8, 37).map((x, i) => (
				<i key={i} className="drop" style={vars({ left: `${x * 100}%`, background: PETALS[season][i % 3], '--t': `${9 + ((i * 3) % 7)}s`, animationDelay: `${-i * 2.7 - (front ? 1.3 : 0)}s`, opacity: night ? 0.7 : 1, scale: front ? '1.15' : '.85' })} />
			))}
			{season === 'summer' && night && spread(front ? 5 : 4, 43).map((x, i) => (
				<i key={i} className="firefly" style={vars({ left: `${x * 92 + 2}%`, top: `${front ? 78 + ((i * 7) % 16) : 52 + ((i * 11) % 24)}%`, '--t': `${5 + (i % 4)}s`, animationDelay: `${-i * 1.7}s` })} />
			))}
			{season === 'summer' && !night && front && ['#ff9a3d', '#7a6cf0'].map((c, i) => (
				<i key={c} className="butterfly" style={vars({ left: `${8 + i * 46}%`, top: `${84 - i * 5}%`, '--t': `${11 + i * 4}s`, animationDelay: `${-i * 5}s` })}>
					<svg width="20" height="16" viewBox="0 0 20 16"><path d="M10 8C6-1 0 0 1 5c0 4 4 4 9 3-6 0-7 7-3 7 3 0 3-4 3-7ZM10 8c4-9 10-8 9-3 0 4-4 4-9 3 6 0 7 7 3 7-3 0-3-4-3-7Z" fill={c} /><path d="M10 4v8" stroke="#33241c" strokeWidth="1.600" strokeLinecap="round" /></svg>
				</i>
			))}
			{season === 'summer' && !night && !front && [0, 1].map((i) => (
				<i key={i} className="bird" style={vars({ top: `${11 + i * 6}%`, '--t': `${19 + i * 3}s`, animationDelay: `${-4 - i}s` })}>
					<svg width="22" height="10" viewBox="0 0 22 10"><path d="M1 3c4-3 8-1 10 4 2-5 6-7 10-4" fill="none" stroke="#33506b" strokeWidth="2" strokeLinecap="round" /></svg>
				</i>
			))}
		</div>
	);
}
