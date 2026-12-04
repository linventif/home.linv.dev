import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Plus } from 'lucide-react';
import { ApiError, post } from '../lib/api';
import { JOURNAL_KEYS, normalizeActionTitle } from '../lib/choreJournal';
import { choreIsDue, sortChores, useChores } from '../lib/chores';
import { useAction, useMe } from '../lib/hooks';
import type { Chore, ChoreLogEntry } from '../lib/types';
import { Field, Modal } from './ui';

const SUGGESTIONS = ['Sortir les poubelles', 'Vider le lave-vaisselle', 'Promener le chien'];
type LogAction = { source: 'quick'; title: string; request_id: string } | { source: 'chore'; chore: Chore };

/** Deux gestes suffisent pour noter une action courante, sans préparer une récurrence. */
export function QuickLogModal({ onClose, onRecorded }: { onClose: () => void; onRecorded?: () => void }) {
	const allowed = useMe().data?.features.includes('chores') ?? false;
	const chores = useChores(allowed);
	const qc = useQueryClient();
	const [title, setTitle] = useState('');
	const inFlight = useRef(false);
	const intention = useRef<{ title: string; request_id: string } | null>(null);
	const save = useAction<LogAction, ChoreLogEntry | Chore>(
		(action: LogAction) => action.source === 'quick'
			? post<ChoreLogEntry>('/chores/journal', { title: action.title, request_id: action.request_id })
			: post<Chore>(`/chores/${encodeURIComponent(action.chore.id)}/complete`, { due_date: action.chore.next_due }),
		{ invalidate: JOURNAL_KEYS, success: 'C’est noté, merci !', onSuccess: () => { intention.current = null; onRecorded?.(); onClose(); } },
	);
	const data = chores.data;
	const due = data ? sortChores(data.chores.filter((chore) => choreIsDue(chore, data.today))) : [];
	const dueTitles = new Set(due.map((chore) => normalizeActionTitle(chore.title)));
	const suggestions = SUGGESTIONS.filter((suggestion) => !dueTitles.has(normalizeActionTitle(suggestion)));
	const submit = (action: LogAction) => {
		// Le verrou agit avant le rendu suivant ; le request_id protège aussi le réessai réseau.
		if (inFlight.current || !allowed) return;
		inFlight.current = true;
		save.mutate(action, {
			onError: (error) => {
				if (error instanceof ApiError && error.status === 409) {
					if (action.source === 'quick') intention.current = null;
					for (const queryKey of JOURNAL_KEYS) qc.invalidateQueries({ queryKey });
				}
			},
			onSettled: () => { inFlight.current = false; },
		});
	};
	const logQuick = (value: string) => {
		if (inFlight.current) return;
		const text = value.trim();
		if (!text) return;
		let intent = intention.current;
		if (!intent || intent.title !== text) {
			intent = { title: text, request_id: crypto.randomUUID() };
			intention.current = intent;
		}
		submit({ source: 'quick', title: intent.title, request_id: intent.request_id });
	};
	const formSubmit = (event: FormEvent) => { event.preventDefault(); logQuick(title); };
	return (
		<Modal open onClose={onClose} title="J’ai fait…">
			<p className="text-sm text-base-content/65 mb-4">Touche une action pour l’enregistrer maintenant, avec ton nom et l’heure.</p>
			{suggestions.length > 0 && <div className="mb-4"><h4 className="font-medium text-sm mb-2">Autres actions</h4><div className="flex flex-wrap gap-2">{suggestions.map((suggestion) => <button key={suggestion} type="button" className="btn btn-sm btn-soft h-auto min-h-10 py-2" disabled={save.isPending || !allowed} onClick={() => logQuick(suggestion)} aria-label={`Enregistrer « ${suggestion} » maintenant`}>{suggestion}</button>)}</div></div>}
			<form onSubmit={formSubmit} className="flex flex-col gap-2 border-t border-base-300 pt-3">
				<Field label="Qu’as-tu fait ?"><input className="input w-full" aria-label="Action effectuée" value={title} onChange={(event) => { const next = event.target.value; if (next.trim() !== title.trim()) intention.current = null; setTitle(next); }} placeholder="Passé l’aspirateur, nourri les poules…" required pattern=".*\S.*" maxLength={160} disabled={save.isPending || !allowed} /></Field>
				<button className="btn btn-primary" disabled={save.isPending || !allowed}>{save.isPending ? <span className="loading loading-spinner loading-sm" /> : <Plus size={17} />} Enregistrer</button>
			</form>
			{due.length > 0 && (
				<div className="mt-4 border-t border-base-300 pt-3">
					<h4 className="font-medium text-sm mb-2">Tâches prévues aujourd’hui</h4>
					<div className="flex flex-col gap-2">
						{due.slice(0, 3).map((chore) => <button key={chore.id} type="button" className="btn btn-soft justify-start h-auto min-h-11 py-3 text-left" disabled={save.isPending || !allowed} onClick={() => submit({ source: 'chore', chore })} aria-label={`Marquer « ${chore.title} » comme faite`}><Check size={17} className="shrink-0" /><span className="break-words">{chore.title}{chore.due_time && <span className="font-normal text-base-content/60"> · {chore.due_time}</span>}</span></button>)}
					</div>
					{due.length > 3 && <p className="text-sm text-base-content/60 mt-2">Les autres tâches restent accessibles dans la page Tâches.</p>}
				</div>
			)}
			<p className="text-sm text-base-content/60 mt-3">Tu peux noter une action plusieurs fois dans la journée. Tu pourras l’annuler dans le journal en cas d’erreur.</p>
		</Modal>
	);
}
