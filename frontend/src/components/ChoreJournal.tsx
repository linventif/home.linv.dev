import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight, Undo2 } from 'lucide-react';
import { ApiError } from '../lib/api';
import { JOURNAL_KEYS, journalTime, shiftJournalDay, undoJournalEntry, useChoreJournal, validJournalDay } from '../lib/choreJournal';
import { useAction, useMe } from '../lib/hooks';
import type { ChoreJournalData, ChoreLogEntry } from '../lib/types';
import { Avatar, ErrorBox, Loading } from './ui';

/** Le même journal réunit les tâches prévues et les coups de main spontanés. */
export function ChoreJournal({ compact = false }: { compact?: boolean }) {
	const allowed = useMe().data?.features.includes('chores') ?? false;
	const [params, setParams] = useSearchParams();
	const requestedDay = params.get('day');
	const day = !compact && validJournalDay(requestedDay) ? requestedDay : undefined;
	const journal = useChoreJournal(day, allowed);
	const serverDay = journal.data?.day;
	const serverToday = journal.data?.today;
	const changeDay = (nextDay: string) => setParams((current) => {
		const next = new URLSearchParams(current);
		next.set('view', 'journal');
		next.set('day', nextDay);
		return next;
	}, { replace: true });
	useEffect(() => {
		if (!compact && serverDay && serverToday && serverDay > serverToday) {
			setParams((current) => { const next = new URLSearchParams(current); next.set('day', serverToday); return next; }, { replace: true });
		}
	}, [compact, serverDay, serverToday, setParams]);
	if (!allowed) return null;
	if (journal.isPending) return compact ? null : <Loading label="Chargement du journal…" />;
	if (journal.isError) return <div className="space-y-2"><ErrorBox error={journal.error} retry={() => journal.refetch()} />{day && <button className="btn btn-ghost btn-sm" onClick={() => setParams((current) => { const next = new URLSearchParams(current); next.delete('day'); return next; }, { replace: true })}>Revenir à aujourd’hui</button>}</div>;
	const { data } = journal;
	const entries = compact ? data.entries.slice(0, 3) : data.entries;
	return (
		<section className="flex flex-col gap-2">
			<div className="flex items-center justify-between gap-3">
				<h2 className="font-semibold text-lg">{data.day === data.today ? 'Fait aujourd’hui' : 'Actions du jour'}</h2>
				{compact && <Link to="/chores?view=journal" className="btn btn-ghost btn-sm">Tout le journal</Link>}
			</div>
			{!compact && (
				<div className="flex flex-wrap items-center gap-2 mb-2">
					<button type="button" className="btn btn-square btn-sm" aria-label="Jour précédent" disabled={data.day <= '0001-01-01'} onClick={() => changeDay(shiftJournalDay(data.day, -1))}><ChevronLeft size={18} /></button>
					<input type="date" className="input input-sm flex-1 min-w-36" aria-label="Date du journal" min="0001-01-01" max={data.today} value={data.day} onChange={(event) => { const value = event.target.value; if (validJournalDay(value) && value <= data.today) changeDay(value); }} />
					<button type="button" className="btn btn-square btn-sm" aria-label="Jour suivant" disabled={data.day >= data.today} onClick={() => changeDay(shiftJournalDay(data.day, 1))}><ChevronRight size={18} /></button>
					<button type="button" className="btn btn-ghost btn-sm" disabled={data.day === data.today} onClick={() => setParams((current) => { const next = new URLSearchParams(current); next.delete('day'); return next; }, { replace: true })}>Aujourd’hui</button>
				</div>
			)}
			{entries.length === 0 ? <p className="text-sm text-base-content/60">{data.day === data.today ? 'Les tâches cochées et les actions notées apparaîtront ici.' : 'Aucune action notée pour ce jour.'}</p> : (
				<ul className="divide-y divide-base-300 rounded-box border border-base-300 bg-base-100">
					{entries.map((entry) => <JournalRow key={entry.id} entry={entry} timezone={data.timezone} />)}
				</ul>
			)}
		</section>
	);
}

function JournalRow({ entry, timezone }: { entry: ChoreLogEntry; timezone: string }) {
	const qc = useQueryClient();
	const undo = useAction(() => undoJournalEntry(entry), {
		invalidate: JOURNAL_KEYS,
		success: 'Action annulée',
		onSuccess: () => qc.setQueriesData<ChoreJournalData>({ queryKey: ['chore-journal'] }, (old) => old && ({ ...old, entries: old.entries.filter((item) => item.id !== entry.id) })),
	});
	return (
		<li className="flex items-start gap-3 p-3">
			<Avatar name={entry.user_name} color={entry.user_color} userId={entry.user_id} />
			<div className="flex-1 min-w-0">
				<p className="font-medium break-words">{entry.title}</p>
				<p className="text-sm text-base-content/60 mt-0.5">{entry.user_name ?? 'Un membre'} · <time dateTime={entry.completed_at} title={timezone}>{journalTime(entry.completed_at, timezone)}</time></p>
			</div>
			{entry.undo_available && <button className="btn btn-ghost btn-sm shrink-0" disabled={undo.isPending} onClick={() => undo.mutate(undefined, { onError: (error) => { if (error instanceof ApiError && error.status === 409) for (const queryKey of JOURNAL_KEYS) qc.invalidateQueries({ queryKey }); } })} aria-label={`Annuler « ${entry.title} »`}><Undo2 size={16} /><span className="hidden sm:inline">Annuler</span></button>}
		</li>
	);
}
