import { useState, type FormEvent } from 'react';
import { addDays, addHours, isSameDay, startOfDay } from 'date-fns';
import { Lock, MapPin, Pencil, Trash2 } from 'lucide-react';
import { del, patch, post } from '../lib/api';
import { EVENT_CATEGORIES, RECURRENCES, dayTime, fmt, fromLocalInput, toDateInput, toLocalInput } from '../lib/format';
import { useAction, useMe, useMembers } from '../lib/hooks';
import type { Occurrence } from '../lib/types';
import { Avatar, Field, Modal } from './ui';
import { DateTimeInput } from './DateTimeInput';

const KEYS = [['events'], ['dashboard'], ['activity']];

export function EventModal({ occurrence, defaultDay, onClose }: { occurrence: Occurrence | null; defaultDay: Date | null; onClose: () => void }) {
	const [editing, setEditing] = useState(false);
	if (occurrence && (!editing || !occurrence.editable)) {
		return <EventView occ={occurrence} onClose={onClose} onEdit={occurrence.editable ? () => setEditing(true) : undefined} />;
	}
	return <EventForm occ={occurrence} defaultDay={defaultDay} onClose={onClose} />;
}

function EventView({ occ, onClose, onEdit }: { occ: Occurrence; onClose: () => void; onEdit?: () => void }) {
	const lastDay = addDays(new Date(occ.occurrence_end), -1);
	const dates = occ.all_day
		? `${fmt(occ.occurrence_start, 'EEEE d MMMM yyyy')}${isSameDay(new Date(occ.occurrence_start), lastDay) ? '' : ` au ${fmt(lastDay, 'EEEE d MMMM yyyy')}`} · Toute la journée`
		: `${fmt(occ.occurrence_start, 'EEEE d MMMM yyyy à HH:mm')} — ${fmt(occ.occurrence_end, 'EEEE d MMMM yyyy à HH:mm')}`;
	return (
		<Modal open onClose={onClose} title={`${EVENT_CATEGORIES[occ.category]?.emoji ?? ''} ${occ.title}`}>
			<div className="flex flex-col gap-3">
				<div className="flex items-center gap-2">
					<Avatar name={occ.user_name} color={occ.user_color} userId={occ.user_id} />
					<span className="font-medium">{occ.user_name}</span>
					{occ.private && <Lock size={14} className="opacity-60" />}
				</div>
				<p className="text-sm">{dates}</p>
				<p className="text-sm text-base-content/70">{EVENT_CATEGORIES[occ.category]?.label ?? occ.category}</p>
				{occ.recurrence && <p className="text-sm text-base-content/70">{RECURRENCES[occ.recurrence]}</p>}
				{occ.location && (
					<p className="flex items-center gap-1 text-sm">
						<MapPin size={14} /> {occ.location}
					</p>
				)}
				{occ.description && <p className="text-sm whitespace-pre-wrap text-base-content/80">{occ.description}</p>}
				{occ.feed_id && <p className="text-xs text-base-content/50">Importé d'un calendrier externe : à modifier dans le calendrier d'origine.</p>}
				{onEdit && <button className="btn btn-primary mt-2" onClick={onEdit}><Pencil size={16} /> Modifier{occ.recurrence ? ' la série' : ' cet événement'}</button>}
			</div>
		</Modal>
	);
}

function EventForm({ occ, defaultDay, onClose }: { occ: Occurrence | null; defaultDay: Date | null; onClose: () => void }) {
	const me = useMe().data!;
	const members = useMembers();
	const base = (() => {
		const d = defaultDay ? new Date(defaultDay) : new Date();
		if (defaultDay) d.setHours(18, 0, 0, 0);
		else {
			d.setMinutes(0, 0, 0);
			d.setHours(d.getHours() + 1);
		}
		return d;
	})();
	// En édition, on modifie la série : on repart de son premier début.
	const initStart = occ ? new Date(occ.start_at) : base;
	const initEnd = occ ? new Date(occ.end_at) : addHours(base, 1);

	const [title, setTitle] = useState(occ?.title ?? '');
	const [owner, setOwner] = useState(occ?.user_id ?? me.id);
	const [category, setCategory] = useState(occ?.category ?? 'personal');
	const [allDay, setAllDay] = useState(occ?.all_day ?? false);
	const [start, setStart] = useState(toLocalInput(initStart));
	const [end, setEnd] = useState(toLocalInput(initEnd));
	const [startDate, setStartDate] = useState(toDateInput(initStart));
	const [endDate, setEndDate] = useState(toDateInput(occ?.all_day ? addDays(initEnd, -1) : initEnd));
	const [recurrence, setRecurrence] = useState<string>(occ?.recurrence ?? '');
	const [until, setUntil] = useState(occ?.recurrence_until ? toDateInput(new Date(occ.recurrence_until)) : '');
	const [location, setLocation] = useState(occ?.location ?? '');
	const [description, setDescription] = useState(occ?.description ?? '');
	const [priv, setPriv] = useState(occ?.private ?? false);

	const save = useAction(
		() => {
			let start_at: string, end_at: string;
			if (allDay) {
				start_at = startOfDay(new Date(`${startDate}T00:00`)).toISOString();
				end_at = addDays(startOfDay(new Date(`${(endDate || startDate)}T00:00`)), 1).toISOString();
			} else {
				start_at = fromLocalInput(start);
				end_at = fromLocalInput(end);
			}
			const body = {
				title,
				category,
				all_day: allDay,
				start_at,
				end_at,
				recurrence,
				recurrence_until: recurrence && until ? new Date(`${until}T23:59`).toISOString() : null,
				location,
				description,
				private: priv,
				user_id: owner,
			};
			return occ ? patch(`/events/${occ.id}`, body) : post('/events', body);
		},
		{ invalidate: KEYS, success: occ ? 'Événement modifié' : 'Ajouté à l’agenda', onSuccess: onClose },
	);
	const remove = useAction(() => del(`/events/${occ!.id}`), { invalidate: KEYS, success: 'Événement supprimé', onSuccess: onClose });

	const submit = (e: FormEvent) => {
		e.preventDefault();
		save.mutate();
	};

	return (
		<Modal open onClose={onClose} title={occ ? 'Modifier' : 'Nouvel événement'}>
			<form onSubmit={submit} className="flex flex-col gap-1">
				<Field label="Quoi ?">
					<input className="input w-full" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Foot, dentiste, boulot…" required autoFocus={!occ} />
				</Field>
				<div className="grid grid-cols-2 gap-3">
					<Field label="Pour qui ?">
						<select className="select w-full" value={owner} onChange={(e) => setOwner(e.target.value)} disabled={!!occ}>
							{members.data?.map((m) => (
								<option key={m.id} value={m.id}>
									{m.id === me.id ? 'Moi' : m.name}
								</option>
							))}
						</select>
					</Field>
					<Field label="Type">
						<select className="select w-full" value={category} onChange={(e) => setCategory(e.target.value)}>
							{Object.entries(EVENT_CATEGORIES).map(([k, v]) => (
								<option key={k} value={k}>
									{v.emoji} {v.label}
								</option>
							))}
						</select>
					</Field>
				</div>
				<label className="label cursor-pointer gap-3 mt-2">
					<input type="checkbox" className="toggle toggle-sm" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
					<span className="text-base-content">Toute la journée</span>
				</label>
				{allDay ? (
					<div className="grid grid-cols-2 gap-3">
						<Field label="Du">
							<input type="date" className="input w-full" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
						</Field>
						<Field label="Au">
							<input type="date" className="input w-full" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
						</Field>
					</div>
				) : (
					<div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
						<Field label="Début">
							<DateTimeInput
								label="Début"
								value={start}
								onChange={(v) => {
									// Décale la fin pour garder la même durée.
									const dur = new Date(end).getTime() - new Date(start).getTime();
									setStart(v);
									if (v && dur > 0) setEnd(toLocalInput(new Date(new Date(v).getTime() + dur)));
								}}
								required
							/>
						</Field>
						<Field label="Fin">
							<DateTimeInput label="Fin" value={end} min={start} onChange={setEnd} required />
						</Field>
					</div>
				)}
				<div className="grid grid-cols-2 gap-3">
					<Field label="Répéter">
						<select className="select w-full" value={recurrence} onChange={(e) => setRecurrence(e.target.value)}>
							<option value="">Jamais</option>
							{Object.entries(RECURRENCES).map(([k, v]) => (
								<option key={k} value={k}>
									{v}
								</option>
							))}
						</select>
					</Field>
					{recurrence && (
						<Field label="Jusqu'au">
							<input type="date" className="input w-full" value={until} onChange={(e) => setUntil(e.target.value)} />
						</Field>
					)}
				</div>
				{occ?.recurrence && (
					<p className="text-xs text-base-content/60">
						Les modifications s'appliquent à toute la série (depuis le {dayTime(occ.start_at)}).
					</p>
				)}
				<Field label="Où ? (facultatif)">
					<input className="input w-full" value={location} onChange={(e) => setLocation(e.target.value)} />
				</Field>
				<Field label="Détails (facultatif)">
					<textarea className="textarea w-full" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
				</Field>
				<label className="label cursor-pointer gap-3 mt-2 whitespace-normal">
					<input type="checkbox" className="toggle toggle-sm" checked={priv} onChange={(e) => setPriv(e.target.checked)} />
					<span className="text-base-content flex items-center gap-1">
						<Lock size={14} /> Privé (les autres voient « Occupé »)
					</span>
				</label>
				<div className="flex gap-2 mt-4">
					{occ && (
						<button
							type="button"
							className="btn btn-error btn-soft"
							onClick={() => confirm(occ.recurrence ? 'Supprimer toute la série ?' : 'Supprimer cet événement ?') && remove.mutate()}
						>
							<Trash2 size={16} />
						</button>
					)}
					<button className="btn btn-primary flex-1" disabled={save.isPending}>
						{save.isPending && <span className="loading loading-spinner loading-sm" />} Enregistrer
					</button>
				</div>
			</form>
		</Modal>
	);
}
