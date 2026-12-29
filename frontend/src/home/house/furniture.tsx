import type { ReactNode } from 'react';

/**
 * Everything that furnishes the house and the top of the pages.
 * A piece stands on the floor (y = 0) and goes up (negative y), 56 units at most.
 * Classes starting with « mo- » move: see motion.css.
 */

export function Desk({ day }: { day: number }) {
	return (
		<>
			<path d="M4-24v24M44-24v24" stroke="#8a5a34" strokeWidth="4" />
			<rect y="-27" width="50" height="5" rx="1.500" fill="#a8672f" />
			<path d="M10-27h16l3-13H13Z" fill="#4a5568" />
			<path className="mo-blink" d="M15.500-37h10M15-33.500h7" stroke="#9fe3d6" strokeWidth="1.400" strokeLinecap="round" />
			<path d="M40-27v-9l-7-7" fill="none" stroke="#33241c" strokeWidth="2" />
			<path d="M27-41l9-7 3 9Z" fill="#ffca3a" />
			<rect x="60" y="-54" width="36" height="38" rx="3" fill="#fff" />
			<path d="M60-51a3 3 0 0 1 3-3h30a3 3 0 0 1 3 3v7H60Z" fill="#e5352b" />
			<text x="78" y="-23" fontSize="20" fontWeight="800" textAnchor="middle" fill="#33241c">{day}</text>
			<g className="mo-leaf"><path d="M96-28v12H84c7-1 11-5 12-12Z" fill="#e4dccf" /></g>
		</>
	);
}

export function Kitchen({ glass }: { glass: string }) {
	return (
		<>
			<rect width="25" height="54" y="-54" rx="4" fill="#f7f7f3" />
			<path d="M0-33h25" stroke="#c9ccc8" strokeWidth="1.500" />
			<path d="M5-45v7M5-27v11" stroke="#9aa09a" strokeWidth="2.200" strokeLinecap="round" />
			<path d="M13-47h7v6h-7Z" fill="#ffd54d" />
			<rect x="58" y="-54" width="30" height="21" rx="1.500" fill={glass} stroke="#fff" strokeWidth="2.500" />
			<path d="M73-54v21" stroke="#fff" strokeWidth="2" />
			<rect x="30" y="-23" width="64" height="23" fill="#d98a4e" />
			<path d="M51-20v17M73-20v17" stroke="#b86c34" strokeWidth="1.500" />
			<rect x="28" y="-27" width="68" height="5" rx="1.500" fill="#7d4a26" />
			<g fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".85">
				<path className="mo-steam" d="M40-42c-3-3 3-5 0-9" />
				<path className="mo-steam later" d="M47-42c-3-3 3-5 0-9" />
			</g>
			<path d="M36-27v-9h16v9Z" fill="#c23a33" />
			<path d="M33-33h3M52-33h3" stroke="#7d211c" strokeWidth="2" strokeLinecap="round" />
			<path className="mo-lid" d="M35.500-36.500h17M42-39h4" stroke="#7d211c" strokeWidth="2" strokeLinecap="round" />
			<circle cx="76" cy="-30" r="3.500" fill="#f08a24" />
			<circle cx="83" cy="-30" r="3.500" fill="#6cae3e" />
		</>
	);
}

export function Lounge() {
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
			<path className="mo-tail" d="M46-17.500c-6 1-10-1-9-6" fill="none" stroke="#33283f" strokeWidth="3" strokeLinecap="round" />
			<path className="mo-breath" d="M45-16c-1-7 3-11 9-11l1-4 3 3h4l3-3 1 5c1 2 0 5-2 6v4Z" fill="#33283f" />
			<path className="mo-eyes" d="M60-24h.1M64-24h.1" stroke="#ffd84d" strokeWidth="2" strokeLinecap="round" />
			<path d="M91 0v-44" stroke="#6b4a2c" strokeWidth="2.500" />
			<path d="M85 0h12" stroke="#6b4a2c" strokeWidth="3" strokeLinecap="round" />
			<path className="mo-glow" d="M82-40 72 0h38L100-40Z" fill="#ffe9a8" opacity=".35" />
			<path d="M82-40l4-14h10l4 14Z" fill="#ffd54d" />
		</>
	);
}

export function Laundry() {
	return (
		<>
			<g className="mo-hum">
				<rect y="-36" width="31" height="36" rx="3" fill="#fbfbfd" />
				<path d="M0-28h31" stroke="#c7cbdc" strokeWidth="1.500" />
				<circle cx="15.500" cy="-14" r="9.500" fill="#8fc3e8" stroke="#8a93b3" strokeWidth="2.500" />
				<g className="mo-drum">
					<path d="M8.500-14q3.500-5 7-1t7 0a7 7 0 0 1-14 1Z" fill="#fff" opacity=".85" />
					<circle cx="12" cy="-17.500" r="2" fill="#ff7a66" />
					<circle cx="19" cy="-9.500" r="2" fill="#ffca3a" />
				</g>
				<circle className="mo-blink" cx="25" cy="-32" r="1.600" fill="#e5352b" />
			</g>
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

const BOOKS = ['#e5533d', '#2f7f86', '#ffca3a', '#5b4bb5', '#3f8f5d', '#d9826c'];

export function Library() {
	return (
		<>
			<rect y="-55" width="46" height="55" rx="2" fill="#a8672f" />
			{[-52, -34, -16].map((y, row) => (
				<g key={y}>
					<rect x="3" y={y} width="40" height="15" fill="#6e4120" />
					{BOOKS.map((c, i) => <rect key={c} className={row === 1 && i === 3 ? 'mo-nudge' : undefined} x={5 + i * 6} y={y + 2 + ((i + row) % 3)} width="5" height={13 - ((i + row) % 3)} fill={BOOKS[(i + row * 2) % BOOKS.length]} />)}
				</g>
			))}
			<Trunk x={54} />
		</>
	);
}

export function Trunk({ x = 0 }: { x?: number }) {
	return (
		<g transform={`translate(${x} 0)`}>
			<path d="M0-13q0-13 20-13t20 13Z" fill="#8a4f20" />
			<rect y="-15" width="40" height="15" rx="1.500" fill="#b0702f" />
			<path d="M0-13h40" stroke="#6e3d17" strokeWidth="2" />
			<rect x="16.500" y="-17" width="7" height="9" rx="1.500" fill="#ffd54d" />
		</g>
	);
}

/* The pieces below are only seen inside the rooms, at the top of the pages. */

function Pantry() {
	return (
		<>
			<rect y="-56" width="74" height="56" rx="2" fill="#a8672f" />
			{[-53, -35, -17].map((y) => <rect key={y} x="3" y={y} width="68" height="15" fill="#6e4120" />)}
			<path d="M7-38v-9h8v9ZM19-38v-11h7v11Z" fill="#e6f1ee" />
			<path d="M7-43h8v5H7ZM19-44h7v6h-7Z" fill="#e5533d" />
			<path d="M7-48h8M19-50h7" stroke="#ffca3a" strokeWidth="2.500" />
			<rect x="31" y="-50" width="10" height="12" rx="1" fill="#3f8f5d" /><path d="M31-46h10v4H31Z" fill="#fff" />
			<path d="M46-38v-8l2-3v-3h4v3l2 3v8Z" fill="#5b8fa8" />
			<rect x="58" y="-47" width="10" height="9" rx="4" fill="#ffca3a" />
			<ellipse cx="13" cy="-24" rx="8" ry="4" fill="#d9a05b" /><path d="M8-26l2 3M13-27l1 3M17-26l1 3" stroke="#b97a3a" strokeWidth="1.400" strokeLinecap="round" />
			<rect x="26" y="-31" width="9" height="11" rx="1.500" fill="#fbfbfd" /><path d="M26-27h9" stroke="#e5533d" strokeWidth="3" />
			<rect x="37" y="-31" width="9" height="11" rx="1.500" fill="#fbfbfd" /><path d="M37-27h9" stroke="#2f7f86" strokeWidth="3" />
			<g className="mo-nudge"><path d="M52-20v-10h11v10Z" fill="#ffe9c2" /><path d="M52-30l2-3h7l2 3Z" fill="#c23a33" /></g>
			<path d="M6-2v-11h20v11Z" fill="#d9a05b" /><path d="M6-7.500h20" stroke="#b9803e" strokeWidth="1.500" />
			<circle cx="36" cy="-6" r="4" fill="#e5533d" /><circle cx="44" cy="-6" r="4" fill="#f08a24" /><circle cx="40" cy="-11" r="4" fill="#6cae3e" />
			<path d="M54-2v-9l2-3h7l2 3v9Z" fill="#8fc3e8" />
			<path d="M80 0v-16h20V0Z" fill="#c98f52" /><path d="M80-11h20M80-6h20" stroke="#9c6a35" strokeWidth="1.500" />
			<path d="M83-16c0-6 5-6 5-2 1-6 7-5 6 0l4-1-2 3Z" fill="#76c05a" /><path d="M88-16l1-6 3 6Z" fill="#f08a24" />
		</>
	);
}

function Workshop() {
	return (
		<>
			<rect x="4" y="-55" width="58" height="27" rx="2" fill="#b98a5a" />
			<path d="M13-50v14M8-50h10v4H8Z" stroke="#e8ecf5" strokeWidth="2.500" fill="#e8ecf5" strokeLinejoin="round" />
			<path d="M29-34v-10m-4.500-4a4.500 4.500 0 0 0 9 0" fill="none" stroke="#e5352b" strokeWidth="3" strokeLinecap="round" />
			<path d="M41-50h15l-3 10H42Z" fill="#dfe5ee" /><path d="M41-50v12" stroke="#8a5a34" strokeWidth="4" strokeLinecap="round" />
			<path d="M6-20V0M58-20V0" stroke="#8a5a34" strokeWidth="5" />
			<rect y="-24" width="64" height="6" rx="1.500" fill="#7d4a26" />
			<path d="M10-24v-3h12v3Z" fill="#4a5568" /><path d="M38-24v-5h15v5Z" fill="#c23a33" /><path d="M43-29v-2h5v2" fill="none" stroke="#7d211c" strokeWidth="1.500" />
			{/* The leak that somebody will report. */}
			<path d="M100-44H88c-4 0-5 2-5 6v3" fill="none" stroke="#a9b4c4" strokeWidth="5" strokeLinecap="round" />
			<path d="M91-50v5M87-50h8" stroke="#e5352b" strokeWidth="2.500" strokeLinecap="round" />
			<path className="mo-drip" d="M83-31c3 4 2.500 6 0 6s-3-2 0-6Z" fill="#4fb8ec" />
			<path d="M74-14h18l-2.500 14h-13Z" fill="#5b8fa8" /><ellipse cx="83" cy="-14" rx="9" ry="2.200" fill="#8bdcf5" />
			<path className="mo-ripple" d="M79-14h8" stroke="#fff" strokeWidth="1.400" strokeLinecap="round" />
		</>
	);
}

function Corkboard() {
	return (
		<>
			<rect y="-56" width="68" height="42" rx="2.500" fill="#8a5a34" />
			<rect x="3.500" y="-52.500" width="61" height="35" rx="1" fill="#d9a968" />
			<g className="mo-flutter"><path d="M8-48h16v15H8Z" fill="#fff0a3" /><path d="M11-43h10M11-39.500h7" stroke="#b79a2e" strokeWidth="1.400" strokeLinecap="round" /></g>
			<path d="M29-47l14-2 2 14-14 2Z" fill="#bfe5da" /><path d="M32-42.500l8-1M32.500-39l6-.8" stroke="#4b8f7d" strokeWidth="1.400" strokeLinecap="round" />
			<g className="mo-flutter later"><path d="M49-48h12v17H49Z" fill="#ffc6da" /><path d="M52-43h6M52-39.500h6M52-36h4" stroke="#b65b80" strokeWidth="1.400" strokeLinecap="round" /></g>
			<path d="M12-29h15v9H12Z" fill="#cfe4f5" /><path d="M34-30h12v10H34Z" fill="#fff" /><path d="M35-21l4-5 3 3 2-2 1 4Z" fill="#6cae3e" />
			{[[16, -48, '#e5352b'], [36.500, -48.500, '#1c6dd0'], [55, -48, '#2f7f6f'], [19, -29, '#e5352b'], [40, -30, '#ffca3a']].map(([x, y, c]) => <circle key={`${x}`} cx={x} cy={y} r="1.800" fill={c as string} />)}
			<path d="M80 0h14l2-13H78Z" fill="#c8643f" />
			<g className="mo-sway"><path d="M87-13c-9-3-11-12-8-20 7 4 9 12 8 20Z" fill="#4fa04c" /><path d="M87-13c1-12 5-18 12-20 1 9-3 17-12 20Z" fill="#76c05a" /><path d="M87-13c-3-13-1-22 2-28 4 8 3 19-2 28Z" fill="#3d8b4d" /></g>
		</>
	);
}

function Strongbox() {
	return (
		<>
			<path d="M2 0h6M38 0h6" stroke="#33241c" strokeWidth="4" />
			<rect y="-47" width="46" height="46" rx="4" fill="#4a5a78" />
			<rect x="5" y="-42" width="36" height="36" rx="2.500" fill="#61749a" />
			<circle cx="23" cy="-24" r="10" fill="#e8ecf5" />
			<g className="mo-dial"><circle cx="23" cy="-24" r="7" fill="#c3ccdd" /><path d="M23-31v5M23-17v-3M16-24h3M30-24h-3" stroke="#33415c" strokeWidth="1.800" strokeLinecap="round" /></g>
			<path d="M37-33v5M37-20v5" stroke="#ffd54d" strokeWidth="2.500" strokeLinecap="round" />
			{/* The router keeps blinking on top. */}
			<rect x="10" y="-53" width="26" height="6" rx="2" fill="#fbfbfd" /><path d="M14-53v-5M32-53v-5" stroke="#fbfbfd" strokeWidth="1.800" strokeLinecap="round" />
			<circle className="mo-blink" cx="16" cy="-50" r="1.200" fill="#3dbb6a" /><circle className="mo-blink later" cx="21" cy="-50" r="1.200" fill="#3dbb6a" />
			<rect x="56" y="-50" width="42" height="9" rx="2" fill="#a8672f" />
			{[[64, '#ffca3a'], [77, '#e5533d'], [90, '#bfc7d6']].map(([x, c], i) => (
				<g key={x} className={`mo-swing${i % 2 ? ' later' : ''}`} style={{ transformOrigin: `${x}px -43px` }}>
					<circle cx={x} cy="-35" r="4.500" fill="none" stroke={c as string} strokeWidth="3" />
					<path d={`M${x}-31v13m0-3h4m-4-5h3`} stroke={c as string} strokeWidth="2.600" strokeLinecap="round" fill="none" />
				</g>
			))}
		</>
	);
}

function Frames() {
	return (
		<>
			{[[0, -54, 26, 34], [31, -56, 22, 20], [31, -32, 22, 16]].map(([x, y, w, h], i) => (
				<g key={i}>
					<rect x={x} y={y} width={w} height={h} rx="1.500" fill={['#8a5a34', '#33415c', '#a8672f'][i]} />
					<rect x={x! + 3} y={y! + 3} width={w! - 6} height={h! - 6} fill="#fffdf6" />
					{i === 1 ? <path d={`M${x! + 11} ${y! + 14}c-8-5-4-10 0-6 4-4 8 1 0 6Z`} fill="#e5533d" /> : <path d={`M${x! + 7} ${y! + 8}h${w! - 14}M${x! + 7} ${y! + 12}h${w! - 16}${h! > 20 ? `M${x! + 7} ${y! + 16}h${w! - 14}M${x! + 7} ${y! + 20}h${w! - 18}M${x! + 7} ${y! + 24}h${w! - 15}` : ''}`} stroke="#a59584" strokeWidth="1.600" strokeLinecap="round" />}
				</g>
			))}
			<path d="M66 0v-50c0-4 4-7 11-7s11 3 11 7V0Z" fill="#7d4a26" />
			<circle cx="77" cy="-45" r="7.500" fill="#fffdf6" stroke="#ffd54d" strokeWidth="1.600" />
			<path d="M77-49v4l3 2" fill="none" stroke="#33241c" strokeWidth="1.600" strokeLinecap="round" />
			<rect x="70" y="-33" width="14" height="27" rx="2" fill="#4f2c14" />
			<g className="mo-swing" style={{ transformOrigin: '77px -33px' }}><path d="M77-33v17" stroke="#ffd54d" strokeWidth="1.600" /><circle cx="77" cy="-14" r="3.600" fill="#ffd54d" /></g>
		</>
	);
}

function Parcels() {
	return (
		<>
			<path d="M0 0v-24h36V0Z" fill="#d9a05b" /><path d="M15-24h7V0h-7Z" fill="#e9c38c" /><path d="M4-5h6M4-8h4" stroke="#b9803e" strokeWidth="1.500" />
			<g className="mo-nudge"><path d="M7-24v-17h24v17Z" fill="#e5866f" /><path d="M17-41h4v17h-4ZM7-34h24v3H7Z" fill="#fff" /><path d="M19-41c-7-6-9 2 0 0 9 2 7-6 0 0Z" fill="none" stroke="#fff" strokeWidth="2" /></g>
			<path d="M42 0v-13h18V0Z" fill="#5b8fa8" /><path d="M42-13l9 6 9-6" fill="none" stroke="#fff" strokeWidth="1.600" />
			<path d="M80-26 70 0M80-26 92 0M81-26V0" stroke="#33241c" strokeWidth="2.200" strokeLinecap="round" />
			<rect x="67" y="-46" width="28" height="20" rx="4" fill="#33415c" /><path d="M74-46l2-4h10l2 4Z" fill="#33415c" />
			<circle cx="81" cy="-36" r="7" fill="#e8ecf5" /><circle cx="81" cy="-36" r="4.500" fill="#4fb8ec" />
			<circle className="mo-flash" cx="91" cy="-42" r="2" fill="#fff6cf" />
		</>
	);
}

/** The hall. The mirror shows the person who looks at it. */
function Hall({ mirror }: { mirror?: ReactNode }) {
	return (
		<>
			<path d="M10 0v-52M2 0h16M10-50l-7-5M10-50l7-5M10-42l-6-4M10-42l6-4" stroke="#7d4a26" strokeWidth="2.800" strokeLinecap="round" fill="none" />
			<g className="mo-sway" style={{ transformOrigin: '10px -46px' }}><path d="M3-46c5-3 9-3 14 0l3 29H0Z" fill="#c93a20" /><path d="M10-46v29" stroke="#8f2512" strokeWidth="1.400" /><path d="M6-46c1 6 7 6 8 0l3 12-4 1-3-8-3 8-4-1Z" fill="#ffca3a" /></g>
			<circle cx="46" cy="-36" r="18" fill="#ffd54d" /><circle cx="46" cy="-36" r="15.500" fill="#dff3fb" />
			<g transform="translate(30.500 -51.500) scale(.646)">{mirror}</g>
			<path d="M34 0v-10h26V0" fill="#a8672f" /><path d="M32-13h30v4H32Z" fill="#7d4a26" />
			<path d="M37-1c0-4 3-4 4-4l5 2v2ZM49-1c0-4 3-4 4-4l5 2v2Z" fill="#1c6dd0" />
			<path d="M70 0v-46a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4V0Z" fill="#2f6f64" /><rect x="76" y="-44" width="16" height="13" rx="2" fill="#cfe4f5" /><circle cx="93" cy="-22" r="1.800" fill="#ffd54d" />
		</>
	);
}

function Blueprint() {
	return (
		<>
			<path d="M8 0l8-24M56 0l-8-24" stroke="#8a5a34" strokeWidth="3.500" strokeLinecap="round" />
			<path d="M2-24 10-52h48l6 28Z" fill="#8a5a34" />
			<path d="M6-26 13-50h42l5 24Z" fill="#2c6bb8" />
			<path className="mo-draw" pathLength="1" d="M18-29v-10l15-8 15 8v10ZM18-39h30M33-39v10M38-29v-6h5v6" fill="none" stroke="#fff" strokeWidth="1.600" strokeLinejoin="round" strokeLinecap="round" />
			<path d="M72 0 80-54M96 0 88-54" stroke="#ffca3a" strokeWidth="3" strokeLinecap="round" /><path d="M79-45h10M77.500-35h13M76-25h16M74.500-15h19M73-6h22" stroke="#d99b1f" strokeWidth="2.400" strokeLinecap="round" />
			<path d="M24 0v-11h14V0Z" fill="#e8ecf5" /><path d="M24-11h14v4c-2 3-4 1-5 0s-3 3-5 1-2 0-4 0Z" fill="#e5533d" /><path className="mo-sway" d="M35-11l5-10" stroke="#7d4a26" strokeWidth="2.200" strokeLinecap="round" />
		</>
	);
}

/** Outside, next to the front wall. */
function Letterbox({ flag }: { flag: boolean }) {
	return (
		<>
			<g className="mo-sway" style={{ transformOrigin: '88px 0' }}><circle cx="80" cy="-12" r="13" fill="#4fa04c" /><circle cx="95" cy="-14" r="14" fill="#3d8b4d" /><circle cx="88" cy="-24" r="11" fill="#57c274" /></g>
			<path d="M30 0v-28" stroke="#5a3a22" strokeWidth="6" />
			<path d="M4-24v-17a12 12 0 0 1 12-12h28a12 12 0 0 1 12 12v17Z" fill="#1c6dd0" />
			<path d="M29-24v-17a12 12 0 0 1 24 0v17Z" fill="#144f98" />
			<path d="M36-38h11" stroke="#0c3568" strokeWidth="2.500" strokeLinecap="round" />
			<path className={flag ? 'mo-wave' : undefined} style={{ transformOrigin: '56px -30px' }} d={flag ? 'M56-30v-24h13v9h-9v15Z' : 'M56-34h15v5H56Z'} fill="#e5352b" />
			{flag && <g className="mo-peek"><path d="M33-46h17v11H33Z" fill="#fffdf6" /><path d="M33-46l8.500 6.500L50-46" fill="none" stroke="#c9b9a0" strokeWidth="1.400" /></g>}
		</>
	);
}

function Garden({ pool }: { pool: boolean }) {
	return (
		<>
			<path d="M84 0v-46" stroke="#e9d3b3" strokeWidth="3" /><path className="mo-sway" style={{ transformOrigin: '84px -46px' }} d="M58-38c4-12 14-17 26-17s22 5 26 17Z" fill="#e5533d" /><path d="M75-38c1-9 4-15 9-17 5 2 8 8 9 17Z" fill="#fff" />
			{pool ? (
				<g transform="translate(0 -5)">
					<ellipse cx="38" cy="-6" rx="42" ry="11" fill="#f4e8d2" /><ellipse cx="38" cy="-6" rx="37" ry="8.500" fill="#35bfe8" />
					<path className="mo-waves" d="M12-8q4-3 8 0t8 0M42-4q4-3 8 0t8 0M30-10q3-2 6 0t6 0" stroke="#c9f4ff" strokeWidth="1.800" fill="none" strokeLinecap="round" />
					<g className="mo-float"><circle cx="34" cy="-9" r="5" fill="none" stroke="#ffca3a" strokeWidth="3" /></g>
				</g>
			) : (
				<>
					<rect y="-9" width="66" height="9" rx="2" fill="#8a5a34" />
					<g className="mo-sway">{[8, 24, 40, 56].map((x, i) => <path key={x} d={`M${x}-9c-7-4-6-12 0-16 6 4 7 12 0 16Z`} fill={i % 2 ? '#4fa04c' : '#76c05a'} />)}</g>
					<circle cx="24" cy="-17" r="3" fill="#e5352b" /><circle cx="56" cy="-16" r="3" fill="#e5352b" />
				</>
			)}
			<path d="M70 0l3-7h22l8-9" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
		</>
	);
}

/** What stands at the top of each page, drawn on a floor of this width. */
export const ART: Record<string, { width: number; outdoor?: boolean; draw: (p: { day: number; glass: string; mirror?: ReactNode; flag: boolean; pool: boolean }) => ReactNode }> = {
	agenda: { width: 100, draw: ({ day }) => <Desk day={day} /> },
	shopping: { width: 98, draw: ({ glass }) => <Kitchen glass={glass} /> },
	inventory: { width: 102, draw: () => <Pantry /> },
	chores: { width: 96, draw: () => <Laundry /> },
	issues: { width: 102, draw: () => <Workshop /> },
	chat: { width: 104, draw: () => <Lounge /> },
	notes: { width: 102, draw: () => <Corkboard /> },
	vault: { width: 100, draw: () => <Strongbox /> },
	rules: { width: 90, draw: () => <Frames /> },
	share: { width: 98, draw: () => <Parcels /> },
	profile: { width: 100, draw: ({ mirror }) => <Hall mirror={mirror} /> },
	admin: { width: 98, draw: () => <Blueprint /> },
	notifications: { width: 110, outdoor: true, draw: ({ flag }) => <Letterbox flag={flag} /> },
	house: { width: 112, outdoor: true, draw: ({ pool }) => <Garden pool={pool} /> },
};
