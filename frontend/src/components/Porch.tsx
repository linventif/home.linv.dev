import { useEffect, type ReactNode } from 'react';
import { paletteOf } from '../home/house/palette';
import { Weather } from '../home/house/Weather';
import { lookAt } from '../home/look';
import { syncBars } from '../lib/bars';
import '../home/house/motion.css';

const LIGHTS = ['#ff5a4d', '#ffd54d', '#57c274', '#6db7ff'];

/** The house seen from the street: the screens before coming in. `lit` when somebody waits behind the door. */
export function Porch({ children, open = true }: { children: ReactNode; open?: boolean }) {
	useEffect(syncBars);
	const look = lookAt(new Date());
	const p = paletteOf(look);
	const window = look.night ? '#ffd97a' : p.glass;
	return (
		<div data-bar-top={p.sky[0]} data-bar-bottom={p.ground[1]} className="porch" style={{ background: `linear-gradient(${p.sky[0]}, ${p.sky[1]} 19rem, ${p.ground[0]} 19rem, ${p.ground[1]})`, color: p.ink }}>
			<Weather look={look} />
			<svg viewBox="0 0 320 190" className="porch-house" aria-hidden="true">
				<g className="mo-cloud"><path d="M34 40c3-9 15-9 18-2 7-5 16 0 15 7H32Z" fill="#fff" opacity={look.night ? 0.16 : 0.9} /></g>
				{[0, 1, 2].map((i) => <circle key={i} className="mo-smoke" style={{ animationDelay: `${-i * 2}s` }} cx="203" cy="34" r="9" fill="#fff" opacity="0" />)}
				{[42, 280].map((x, i) => (
					<g key={x} transform={`translate(${x} 128)`}>
						<path d="M0 62V-14" stroke="#6b4030" strokeWidth="6" />
						<g className={i ? 'mo-sway later' : 'mo-sway'}>{[[-13, -14, 18], [13, -17, 19], [0, -36, 20]].map(([cx, cy, r]) => <circle key={cx} cx={cx} cy={cy} r={r} fill={p.leaves[0]} />)}<circle cx="-4" cy="-40" r="11" fill={p.leaves[1]} /></g>
					</g>
				))}
				<path d="M194 42h18v46h-18Z" fill={p.roofEdge} />
				<path d="M88 96h144v94H88Z" fill={look.night ? '#c9b6c2' : '#fff7e8'} />
				<path d="M72 98 160 30l88 68Z" fill={p.roof} stroke={p.roof} strokeWidth="8" strokeLinejoin="round" />
				{look.season === 'winter' && <><path d="M72 97 160 29l88 68" fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" /><rect x="191" y="36" width="24" height="9" rx="4.500" fill="#fff" /></>}
				<circle cx="160" cy="72" r="11" fill={window} stroke="#fff" strokeWidth="4" />
				{[102, 190].map((x) => <g key={x}><rect x={x} y="116" width="28" height="30" rx="3" fill={window} stroke="#fff" strokeWidth="4" /><path d={`M${x + 14} 116v30M${x} 131h28`} stroke="#fff" strokeWidth="3" /><path d={`M${x - 4} 150h36v8h-36Z`} fill="#a8672f" />{[4, 14, 24].map((d, i) => <circle key={d} className="mo-sway" cx={x + d} cy="148" r="5" fill={['#e5533d', '#ffca3a', '#ff9cbf'][i]} />)}</g>)}
				{open && <path d="M143 190v-52a4 4 0 0 1 4-4h26a4 4 0 0 1 4 4v52Z" fill="#ffd97a" />}
				<path className={open ? 'porch-door' : undefined} d="M143 190v-52a4 4 0 0 1 4-4h26a4 4 0 0 1 4 4v52Z" fill="#2f6f64" />
				{!open && <circle cx="170" cy="165" r="2.800" fill="#ffd54d" />}
				{look.feast === 'christmas' && Array.from({ length: 8 }, (_, i) => <circle key={i} className="mo-light" style={{ animationDelay: `${-(i % 4) * 0.45}s` }} cx={97 + i * 18} cy={104 + (i % 2) * 3} r="4" fill={LIGHTS[i % 4]} />)}
			</svg>
			<Weather look={look} front />
			<div className="porch-sheet">{children}</div>
		</div>
	);
}
