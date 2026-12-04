import { Link } from 'react-router';
import { CheckCheck } from 'lucide-react';
import { choreIsDue, sortChores, useChores } from '../lib/chores';
import { useMe } from '../lib/hooks';
import { ChoreList } from './ChoreList';
import { ErrorBox } from './ui';

/** Le quotidien reste accessible en un geste depuis l'accueil. */
export function TodayChores() {
	const allowed = useMe().data?.features.includes('chores') ?? false;
	const chores = useChores(allowed);
	if (!allowed) return null;
	if (chores.isPending) return null;
	if (chores.isError) return <ErrorBox error={chores.error} retry={() => chores.refetch()} />;
	const { today } = chores.data;
	const due = sortChores(chores.data.chores.filter((chore) => choreIsDue(chore, today)));
	const done = chores.data.chores.filter((chore) => !chore.paused && chore.completed_today)
		.sort((a, b) => (b.last_completion?.completed_at ?? '').localeCompare(a.last_completion?.completed_at ?? ''));
	return (
		<section className="flex flex-col gap-2">
			<div className="flex items-center justify-between gap-3">
				<h2 className="font-semibold text-lg">À faire aujourd'hui</h2>
				<Link to="/chores" className="btn btn-ghost btn-sm">{chores.data.chores.length === 0 ? 'Ajouter une tâche' : 'Toutes les tâches'}</Link>
			</div>
			{due.length > 0 ? <ChoreList chores={due.slice(0, 5)} today={today} /> : <p className="text-sm text-base-content/60 flex items-center gap-2"><CheckCheck size={18} /> {chores.data.chores.length === 0 ? 'Les tâches récurrentes de la maison apparaîtront ici.' : "Rien en attente pour aujourd'hui."}</p>}
			{due.length > 5 && <Link to="/chores" className="link text-sm self-start">{due.length - 5} autre{due.length - 5 > 1 ? 's' : ''} tâche{due.length - 5 > 1 ? 's' : ''} à faire</Link>}
			{done.length > 0 && <ChoreList chores={done.slice(0, 1)} today={today} />}
			{done.length > 1 && <details><summary className="cursor-pointer text-sm text-base-content/65 py-2">{done.length - 1} autre{done.length > 2 ? 's' : ''} tâche{done.length > 2 ? 's' : ''} faite{done.length > 2 ? 's' : ''} aujourd'hui</summary><ChoreList chores={done.slice(1)} today={today} /></details>}
		</section>
	);
}
