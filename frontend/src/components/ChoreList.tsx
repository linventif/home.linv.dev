import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Check, Pause, Pencil, Undo2 } from 'lucide-react';
import { ApiError, post } from '../lib/api';
import { CHORE_KEYS, choreDate, choreIsDue, choreSchedule } from '../lib/chores';
import { useAction, useMe } from '../lib/hooks';
import type { Chore, ChoreList as ChoreListData } from '../lib/types';
import { Avatar } from './ui';
import { party } from './confetti';

export function ChoreList({ chores, today, onEdit }: { chores: Chore[]; today: string; onEdit?: (chore: Chore) => void }) {
	return (
		<ul className="paper rows">
			{chores.map((chore) => <ChoreRow key={chore.id} chore={chore} today={today} onEdit={onEdit} />)}
		</ul>
	);
}

function ChoreRow({ chore, today, onEdit }: { chore: Chore; today: string; onEdit?: (chore: Chore) => void }) {
	const me = useMe().data!;
	const qc = useQueryClient();
	const update = (updated: Chore) => qc.setQueryData<ChoreListData>(['chores'], (old) => old && ({ ...old, chores: old.chores.map((item) => item.id === updated.id ? updated : item) }));
	const complete = useAction(() => post<Chore>(`/chores/${chore.id}/complete`, { due_date: chore.next_due }), {
		invalidate: CHORE_KEYS, success: 'Tâche faite, merci !', onSuccess: update,
	});
	const undo = useAction(() => post<Chore>(`/chores/${chore.id}/undo`, { completion_id: chore.last_completion?.id }), {
		invalidate: CHORE_KEYS, success: 'Validation annulée', onSuccess: update,
	});
	const refreshIfStale = (error: Error) => {
		if (error instanceof ApiError && error.status === 409) {
			for (const queryKey of CHORE_KEYS) qc.invalidateQueries({ queryKey });
		}
	};
	const due = choreIsDue(chore, today);
	const overdue = due && chore.next_due < today;
	const canUndo = chore.undo_available && chore.completed_today && chore.last_completion && (chore.last_completion.user_id === me.id || me.role === 'admin');
	const pending = complete.isPending || undo.isPending;
	return (
		<li className={`flex items-start gap-3 p-3 ${chore.paused ? 'opacity-65' : ''}`}>
			{due ? (
				<button className="tick shrink-0" disabled={pending} onClick={(e) => { party(e.currentTarget); complete.mutate(undefined, { onError: refreshIfStale }); }} aria-label={`Marquer « ${chore.title} » comme faite`} title="C'est fait">
					{complete.isPending ? <span className="loading loading-spinner loading-sm" /> : <Check size={24} strokeWidth={3.5} />}
				</button>
			) : (
				<span className={`size-11 rounded-full grid place-items-center shrink-0 ${chore.completed_today ? 'bg-success text-white' : 'bg-base-200 text-base-content/40'}`}>
					{chore.paused ? <Pause size={18} aria-hidden="true" /> : chore.completed_today ? <Check size={24} strokeWidth={3.5} aria-hidden="true" /> : <CalendarClock size={19} aria-hidden="true" />}
				</span>
			)}
			<div className="flex-1 min-w-0">
				{onEdit ? <button className="text-left text-lg font-bold leading-tight break-words hover:text-primary" onClick={() => onEdit(chore)}>{chore.title}</button> : <p className="text-lg font-bold leading-tight break-words">{chore.title}</p>}
				{chore.paused && chore.completed_today && <p className="text-sm text-base-content/70 mt-0.5">En pause</p>}
				{chore.completed_today && chore.last_completion ? (
					<>
						<p className="text-sm text-success mt-0.5">Fait par {chore.last_completion.user_name ?? 'un membre'} aujourd'hui</p>
						<p className="text-sm text-base-content/70">Prochaine fois : {choreDate(chore.next_due)}{chore.due_time && ` à ${chore.due_time}`}</p>
					</>
				) : (
					<p className={`text-sm mt-0.5 ${overdue ? 'text-secondary font-bold' : 'text-base-content/70'}`}>
						{chore.paused ? 'En pause' : overdue ? `En retard · prévu ${choreDate(chore.next_due)}` : chore.next_due === today ? "Aujourd'hui" : `Prévu ${choreDate(chore.next_due)}`}
						{!chore.paused && chore.due_time && ` à ${chore.due_time}`}
					</p>
				)}
				<div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-base-content/70 mt-1">
					<span>{choreSchedule(chore)}</span>
					{chore.assigned_to && <span className="flex items-center gap-1.5"><Avatar size="xs" name={chore.assigned_to_name} color={chore.assigned_to_color} userId={chore.assigned_to} /> {chore.assigned_to === me.id ? 'Pour toi' : chore.assigned_to_name ?? 'Membre'}</span>}
				</div>
				{canUndo && <button className="btn btn-ghost btn-sm mt-1 -ml-2" disabled={pending} onClick={() => undo.mutate(undefined, { onError: refreshIfStale })} aria-label={`Annuler la validation de « ${chore.title} »`}><Undo2 size={15} /> Annuler</button>}
			</div>
			{onEdit && <button className="btn btn-ghost btn-circle shrink-0" onClick={() => onEdit(chore)} aria-label={`Modifier « ${chore.title} »`}><Pencil size={19} /></button>}
		</li>
	);
}
