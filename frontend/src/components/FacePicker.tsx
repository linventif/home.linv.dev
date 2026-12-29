import { Glasses } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { CREATURES, FABRIC, Face, HAIR, parsePerson, PEOPLE, personName, SKINS, type Person } from './Face';

/** The tones apply to every person at once: what you see in the grid is what you get. */
export function FacePicker({ value, color, onChange }: { value: string | null; color: string; onChange: (face: string) => void }) {
	const chosen = value ? parsePerson(value) : null;
	const [last, setTones] = useState<Omit<Person, 'style'>>({ skin: 1, tint: 1, glasses: false });
	const { skin, tint, glasses } = chosen ?? last;
	const setTone = (tone: Partial<Omit<Person, 'style'>>) => {
		setTones({ skin, tint, glasses, ...tone });
		if (chosen) onChange(personName({ ...chosen, ...tone }));
	};
	const tile = (face: string, label: string) => (
		<button key={label} type="button" onClick={() => onChange(face)} aria-label={label} title={label} aria-pressed={value === face} className={`aspect-square rounded-full overflow-hidden ${value === face ? 'outline-4 outline-offset-2 outline-primary' : ''}`} style={{ backgroundColor: color }}>
			<Face face={face} />
		</button>
	);
	const kind = (chosen && PEOPLE[chosen.style]!.tint) ?? 'hair';
	const grid = 'grid grid-cols-[repeat(auto-fill,minmax(3.75rem,1fr))] gap-3 p-1';
	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<Tones label="Peau" colors={SKINS} value={skin} onChange={(i) => setTone({ skin: i })} />
				{kind !== 'none' && <Tones label={kind === 'fabric' ? 'Tissu' : 'Cheveux'} colors={kind === 'fabric' ? FABRIC : HAIR} value={tint} onChange={(i) => setTone({ tint: i })} />}
				<Row label="Lunettes"><button type="button" aria-pressed={glasses} aria-label="Lunettes" className={`btn btn-sm h-10 rounded-full ${glasses ? 'btn-primary' : ''}`} onClick={() => setTone({ glasses: !glasses })}><Glasses size={20} /> {glasses ? 'Oui' : 'Non'}</button></Row>
			</div>
			<div className={grid}>{Object.entries(PEOPLE).map(([style, p]) => tile(personName({ style, skin, tint, glasses }), p.label))}</div>
			<div className={grid}>{Object.entries(CREATURES).map(([id, c]) => tile(id, c.label))}</div>
		</div>
	);
}

function Row({ label, children }: { label: string; children: ReactNode }) {
	return <div className="flex items-center gap-2 min-h-11"><span className="w-20 shrink-0 text-base-content/75">{label}</span>{children}</div>;
}

function Tones({ label, colors, value, onChange }: { label: string; colors: string[]; value: number; onChange: (index: number) => void }) {
	return (
		<Row label={label}>
			<div className="flex flex-1 max-w-72">
				{colors.map((c, i) => (
					<button key={c} type="button" aria-label={`${label} ${i + 1}`} aria-pressed={value === i} onClick={() => onChange(i)} className="flex-1 h-11 grid place-items-center">
						<span className={`size-7 rounded-full border border-black/15 ${value === i ? 'outline-3 outline-offset-2 outline-primary' : ''}`} style={{ backgroundColor: c }} />
					</button>
				))}
			</div>
		</Row>
	);
}
