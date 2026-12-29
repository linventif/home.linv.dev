import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { CheckCheck, Pause, Play, Trash2 } from 'lucide-react';
import { useConfirm } from '../components/confirm';
import { del, get, patch, post } from '../lib/api';
import { CHORE_KEYS, choreDate, choreIsDue, sortChores, useChores } from '../lib/chores';
import { fmt } from '../lib/format';
import { useAction, useMembers } from '../lib/hooks';
import type { Chore, ChoreCompletion, ChoreFrequency } from '../lib/types';
import { ChoreList } from '../components/ChoreList';
import { ChoreJournal } from '../components/ChoreJournal';
import { QuickLogModal } from '../components/QuickLogModal';
import { Empty, ErrorBox, Fab, Field, Loading, Modal, PageHeader } from '../components/ui';

export default function Chores() {
	const chores = useChores();
	const [searchParams, setSearchParams] = useSearchParams();
	const journal = searchParams.get('view') === 'journal';
	const [logging, setLogging] = useState(false);
	const [editing, setEditing] = useState<Chore | 'new' | null>(null);
	const [showPaused, setShowPaused] = useState(false);
	const data = chores.data;
	const active = data?.chores.filter((chore) => !chore.paused) ?? [];
	const today = data?.today ?? '';
	const due = sortChores(active.filter((chore) => choreIsDue(chore, today)));
	const done = sortChores(active.filter((chore) => chore.completed_today));
	const upcoming = sortChores(active.filter((chore) => !chore.completed_today && chore.next_due > today));
	const paused = data?.chores.filter((chore) => chore.paused) ?? [];
	const showView = (view: 'today' | 'journal') => setSearchParams((current) => {
		const next = new URLSearchParams(current);
		if (view === 'journal') next.set('view', 'journal');
		else { next.delete('view'); next.delete('day'); }
		return next;
	});
	const onActionRecorded = () => {
		if (!journal) return;
		setSearchParams((current) => {
			const next = new URLSearchParams(current);
			next.delete('day');
			return next;
		}, { replace: true });
	};
	return (
		<>
			<PageHeader title="Tâches et journal" subtitle="Ce qui est prévu et ce qui a été fait" action={<button className="btn btn-primary btn-sm" onClick={() => setLogging(true)}><CheckCheck size={17} /> J'ai fait…</button>} />
			<div role="tablist" className="tabs tabs-box w-fit mb-4" aria-label="Tâches et journal">
				<button id="chores-today-tab" role="tab" aria-selected={!journal} aria-controls="chores-today-panel" className={`tab ${!journal ? 'tab-active' : ''}`} onClick={() => showView('today')}>Tâches du jour</button>
				<button id="chores-journal-tab" role="tab" aria-selected={journal} aria-controls="chores-journal-panel" className={`tab ${journal ? 'tab-active' : ''}`} onClick={() => showView('journal')}>Journal</button>
			</div>
			{journal ? <div id="chores-journal-panel" role="tabpanel" aria-labelledby="chores-journal-tab"><ChoreJournal /></div> : <div id="chores-today-panel" role="tabpanel" aria-labelledby="chores-today-tab">
			{chores.isPending && <Loading />}
			{chores.isError && <ErrorBox error={chores.error} retry={() => chores.refetch()} />}
			{data?.chores.length === 0 && <Empty icon="✅" title="Les petites habitudes de la maison"><p className="text-sm">Utilise « J'ai fait… » pour noter une action, ou ajoute une tâche à répéter.</p><button className="btn btn-primary btn-sm mt-3" onClick={() => setEditing('new')}>Ajouter une tâche</button></Empty>}
			{data && data.chores.length > 0 && (
				<div className="flex flex-col gap-5">
					<section className="space-y-2">
						<h2 className="font-semibold text-lg">À faire <span className="text-base-content/50 font-normal text-sm">{due.length}</span></h2>
						{due.length > 0 ? <ChoreList chores={due} today={data.today} onEdit={setEditing} /> : <p className="text-sm text-base-content/60 flex items-center gap-2"><CheckCheck size={18} /> Rien en attente pour aujourd'hui.</p>}
					</section>
					{done.length > 0 && <section className="space-y-2"><h2 className="font-semibold text-lg">Fait aujourd'hui</h2><ChoreList chores={done} today={data.today} onEdit={setEditing} /></section>}
					{upcoming.length > 0 && <section className="space-y-2"><h2 className="font-semibold text-lg">À venir</h2><ChoreList chores={upcoming} today={data.today} onEdit={setEditing} /></section>}
					{paused.length > 0 && <section className="space-y-2"><button className="btn btn-ghost btn-sm -ml-2" onClick={() => setShowPaused((value) => !value)} aria-expanded={showPaused}><Pause size={15} /> En pause ({paused.length})</button>{showPaused && <ChoreList chores={paused} today={data.today} onEdit={setEditing} />}</section>}
				</div>
			)}
			{data && <Fab onClick={() => setEditing('new')} label="Ajouter une tâche" />}
			</div>}
			{editing && data && <ChoreModal chore={editing === 'new' ? null : editing} today={data.today} onClose={() => setEditing(null)} />}
			{logging && <QuickLogModal onClose={() => setLogging(false)} onRecorded={onActionRecorded} />}
		</>
	);
}

const FREQUENCIES: Record<ChoreFrequency, string> = { daily: 'Tous les jours', weekly: 'Toutes les semaines', monthly: 'Tous les mois' };

function ChoreModal({ chore, today, onClose }: { chore: Chore | null; today: string; onClose: () => void }) {
	const ask = useConfirm();
	const members = useMembers();
	const [title, setTitle] = useState(chore?.title ?? '');
	const [frequency, setFrequency] = useState<ChoreFrequency>(chore?.frequency ?? 'daily');
	const [startDate, setStartDate] = useState(chore?.start_date ?? today);
	const [interval, setIntervalValue] = useState(String(chore?.interval ?? 1));
	const [description, setDescription] = useState(chore?.description ?? '');
	const [dueTime, setDueTime] = useState(chore?.due_time ?? '');
	const [assignedTo, setAssignedTo] = useState(chore?.assigned_to ?? '');
	const [history, setHistory] = useState(false);
	const save = useAction(() => {
		const body = { title: title.trim(), frequency, interval: Number(interval), start_date: startDate, description, due_time: dueTime, assigned_to: assignedTo };
		return chore ? patch(`/chores/${chore.id}`, body) : post('/chores', body);
	}, { invalidate: CHORE_KEYS, success: chore ? 'Tâche mise à jour' : 'Tâche ajoutée', onSuccess: onClose });
	const pause = useAction(() => patch(`/chores/${chore!.id}`, { paused: !chore!.paused }), { invalidate: CHORE_KEYS, success: chore?.paused ? 'Tâche reprise' : 'Tâche mise en pause', onSuccess: onClose });
	const remove = useAction(() => del(`/chores/${chore!.id}`), { invalidate: CHORE_KEYS, success: 'Tâche supprimée', onSuccess: onClose });
	const pending = save.isPending || pause.isPending || remove.isPending;
	const applyTemplate = (name: string, repeat: ChoreFrequency) => { setTitle(name); setFrequency(repeat); setIntervalValue('1'); };
	const unavailableAssignee = chore?.assigned_to && !members.isPending && !members.data?.some((member) => member.id === chore.assigned_to);
	return (
		<Modal open onClose={onClose} title={chore ? 'Modifier la tâche' : 'Nouvelle tâche'}>
			<form className="flex flex-col gap-1" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
				{!chore && <div className="mb-3"><p className="text-sm text-base-content/60 mb-2">Exemples pour commencer</p><div className="flex flex-wrap gap-2"><button type="button" className="btn btn-sm btn-soft" onClick={() => applyTemplate('Promener le chien', 'daily')}>Balade du chien</button><button type="button" className="btn btn-sm btn-soft" onClick={() => applyTemplate('Vider les toilettes sèches', 'weekly')}>Toilettes sèches</button></div></div>}
				<Field label="Quoi ?"><input className="input w-full" aria-label="Nom de la tâche" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Promener le chien, arroser…" required maxLength={160} pattern=".*\S.*" autoFocus={!chore} /></Field>
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
					<Field label="Répétition"><select className="select w-full" aria-label="Répétition" value={frequency} onChange={(event) => setFrequency(event.target.value as ChoreFrequency)}>{Object.entries(FREQUENCIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
					<Field label="À partir du"><input type="date" className="input w-full" aria-label="Date de départ" value={startDate} onChange={(event) => setStartDate(event.target.value)} required /></Field>
				</div>
				{chore && <p className="text-sm text-base-content/60 mb-2">Prochaine échéance : {choreDate(chore.next_due)}. Modifier la date ou la fréquence recalcule les prochaines fois.</p>}
				<details className="rounded-box border border-base-300 p-3 mt-2" open={!!chore && (!!chore.description || !!chore.due_time || !!chore.assigned_to || chore.interval !== 1)}>
					<summary className="cursor-pointer text-sm font-medium">Personne, heure et précisions</summary>
					<div className="flex flex-col gap-1 mt-2">
						<Field label="Pour qui ?"><select className="select w-full" aria-label="Personne chargée de la tâche" value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)} disabled={members.isPending}><option value="">Tout le monde</option>{unavailableAssignee && <option value={chore!.assigned_to!}>{chore!.assigned_to_name ?? 'Membre'} (indisponible)</option>}{members.data?.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select>{members.isError && <ErrorBox error={members.error} retry={() => members.refetch()} />}</Field>
						<Field label="Heure souhaitée (facultatif)" hint="Un repère pour s'organiser, sans notification automatique."><input type="time" step={60} className="input w-full" aria-label="Heure souhaitée" value={dueTime} onChange={(event) => setDueTime(event.target.value)} /></Field>
						<Field label={`Tous les combien de ${frequency === 'daily' ? 'jours' : frequency === 'weekly' ? 'semaines' : 'mois'} ?`}><input type="number" inputMode="numeric" className="input w-full" aria-label="Intervalle de répétition" value={interval} onChange={(event) => setIntervalValue(event.target.value)} min={1} max={365} step={1} required /></Field>
						<Field label="Précisions (facultatif)"><textarea className="textarea w-full" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Comment faire, où trouver le matériel…" maxLength={4000} /></Field>
					</div>
				</details>
				<p className="text-sm text-base-content/60 mt-3">Quand tu coches « Fait », la prochaine échéance est calculée automatiquement. Les autres voient qui s'en est occupé.</p>
				<button className="btn btn-primary mt-3" disabled={pending}>{save.isPending && <span className="loading loading-spinner loading-sm" />} Enregistrer</button>
				{chore && <div className="flex gap-2 flex-wrap mt-3"><button type="button" className="btn btn-sm btn-soft flex-1" disabled={pending} onClick={() => pause.mutate()}>{chore.paused ? <Play size={16} /> : <Pause size={16} />}{chore.paused ? 'Reprendre' : 'Mettre en pause'}</button><button type="button" className="btn btn-sm btn-ghost text-error" disabled={pending} onClick={() => ask(`Supprimer la tâche récurrente « ${chore.title} » ? Les actions déjà notées resteront dans le journal.`, () => remove.mutate())}><Trash2 size={16} /> Supprimer</button></div>}
			</form>
			{chore && <details className="mt-4 border-t border-base-300 pt-3" onToggle={(event) => setHistory(event.currentTarget.open)}><summary className="cursor-pointer text-sm font-medium">Historique</summary>{history && <ChoreHistory id={chore.id} />}</details>}
		</Modal>
	);
}

function ChoreHistory({ id }: { id: string }) {
	const history = useQuery({ queryKey: ['chore-history', id], queryFn: () => get<ChoreCompletion[]>(`/chores/${id}/history`) });
	if (history.isPending) return <Loading />;
	if (history.isError) return <ErrorBox error={history.error} retry={() => history.refetch()} />;
	if (history.data.length === 0) return <p className="text-sm text-base-content/60 mt-3">Pas encore de validation.</p>;
	return <ul className="divide-y divide-base-300 mt-2">{history.data.map((completion) => <li key={completion.id} className="py-2 text-sm"><p>Fait par <b>{completion.user_name ?? 'un membre'}</b> · {fmt(completion.completed_at, 'd MMM yyyy à HH:mm')}</p><p className="text-base-content/60">Échéance du {choreDate(completion.due_date)}</p></li>)}</ul>;
}
