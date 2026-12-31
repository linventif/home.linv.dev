import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HouseScene } from '../../../frontend/src/home/house/HouseScene';
import { paletteOf } from '../../../frontend/src/home/house/palette';
import { lookAt, type Look, type Season } from '../../../frontend/src/home/look';
import type { HomeCar, Place, RoomId } from '../../../frontend/src/home/model';
import type { Words } from '../words';

const ROOMS: RoomId[] = ['agenda', 'shopping', 'todo', 'chat', 'infos', 'cars'];
const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
const CARS: HomeCar[] = [
	{ id: 'red', name: '', color: '#ef4444', shape: 'city', away: false },
	{ id: 'blue', name: '', color: '#0ea5e9', shape: 'electric', away: false, charge: 'charging' },
];
const OUTSIDE = [{ kind: 'pool' as const }, { kind: 'solar' as const }];

function paint(look: Look) {
	const { sky, ink, ground } = paletteOf(look);
	const hero = document.querySelector<HTMLElement>('.hero')!;
	hero.style.setProperty('--sky', sky[0]);
	hero.style.setProperty('--ink', ink);
	hero.style.setProperty('--grass', ground[1]);
}

function House({ words }: { words: Words['house'] }) {
	const today = new Date();
	const [look, setLook] = useState(() => lookAt(today));
	const [place, setPlace] = useState<Place | null>(null);
	const change = (next: Look) => {
		setLook(next);
		paint(next);
	};
	const names = Object.fromEntries(Object.entries(words.places).map(([id, p]) => [id, p.name])) as Record<Place, string>;
	return (
		<>
			<HouseScene
				rooms={ROOMS}
				names={{ ...names, mail: `${names.mail} (${words.badge})` }}
				tags={{ ...words.tags, todo: { ...words.tags.todo, hot: true } }}
				cars={CARS}
				outside={OUTSIDE}
				roof="pitched"
				look={look}
				day={today.getDate()}
				mail={1}
				onOpen={setPlace}
			/>
			<div className="house-side">
				<p className="house-card" aria-live="polite">
					{place ? <><b>{words.places[place].name}</b> {words.places[place].text}</> : words.hint}
				</p>
				<div className="house-look" role="group" aria-label={words.season}>
					{SEASONS.map((season) => (
						<button key={season} type="button" aria-pressed={look.season === season} onClick={() => change({ season, night: look.night })}>{words.seasons[season]}</button>
					))}
					<button type="button" aria-pressed={look.night} onClick={() => change({ ...look, night: !look.night })}>{words.night}</button>
				</div>
			</div>
		</>
	);
}

const mount = document.getElementById('house')!;
paint(lookAt(new Date()));
createRoot(mount).render(<House words={JSON.parse(mount.dataset.words!)} />);
