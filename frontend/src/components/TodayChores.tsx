import { useState } from 'react';
import { Link } from 'react-router';
import { CheckCheck } from 'lucide-react';
import { choreIsDue, sortChores, useChores } from '../lib/chores';
import { useMe } from '../lib/hooks';
import { ChoreList } from './ChoreList';
import { ChoreJournal } from './ChoreJournal';
import { QuickLogModal } from './QuickLogModal';
import { ErrorBox, Loading } from './ui';

/** Le quotidien reste accessible en un geste depuis l'accueil. */
export function TodayChores() {
	const allowed = useMe().data?.features.includes('chores') ?? false;
	const chores = useChores(allowed);
	const [logging, setLogging] = useState(false);
	if (!allowed) return null;
	const today = chores.data?.today ?? '';
	const due = sortChores(chores.data?.chores.filter((chore) => choreIsDue(chore, today)) ?? []);
	return (
		<section className="flex flex-col gap-2">
			<div className="flex items-center justify-between gap-3 flex-wrap">
				<h2 className="font-semibold text-lg">À faire aujourd'hui</h2>
				<div className="flex items-center gap-1"><button className="btn btn-primary btn-sm" onClick={() => setLogging(true)}>J'ai fait…</button><Link to="/chores" className="btn btn-ghost btn-sm">Tâches</Link></div>
			</div>
			{chores.isPending && <Loading label="Chargement des tâches…" />}
			{chores.isError && <ErrorBox error={chores.error} retry={() => chores.refetch()} />}
			{chores.data && (due.length > 0 ? <ChoreList chores={due.slice(0, 5)} today={today} /> : <p className="text-sm text-base-content/60 flex items-center gap-2"><CheckCheck size={18} /> {chores.data.chores.length === 0 ? 'Ajoute une tâche à répéter, ou note ce que tu as fait.' : "Rien en attente pour aujourd'hui."}</p>)}
			{due.length > 5 && <Link to="/chores" className="link text-sm self-start">{due.length - 5} autre{due.length - 5 > 1 ? 's' : ''} tâche{due.length - 5 > 1 ? 's' : ''} à faire</Link>}
			<ChoreJournal compact />
			{logging && <QuickLogModal onClose={() => setLogging(false)} />}
		</section>
	);
}
