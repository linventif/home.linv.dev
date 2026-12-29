import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { BookOpen, Pencil, Trash2 } from 'lucide-react';
import { useConfirm } from '../components/confirm';
import { del, get, patch, post } from '../lib/api';
import { ago } from '../lib/format';
import { useAction } from '../lib/hooks';
import type { HouseRule } from '../lib/types';
import { Empty, ErrorBox, Fab, Field, Loading, Modal, PageHeader } from '../components/ui';

export const RULE_CATEGORIES: Record<HouseRule['category'], string> = { house: 'Maison', cars: 'Voitures', animals: 'Animaux', other: 'Autre' };

export default function Rules() {
	const rules = useQuery({ queryKey: ['rules'], queryFn: () => get<HouseRule[]>('/rules'), refetchInterval: 60_000 });
	const [searchParams, setSearchParams] = useSearchParams();
	const selected = searchParams.get('category');
	const category = selected && Object.hasOwn(RULE_CATEGORIES, selected) ? selected : '';
	const [editing, setEditing] = useState<HouseRule | 'new' | null>(null);
	const visible = rules.data?.filter((rule) => !category || rule.category === category) ?? [];
	const filter = (value: string) => setSearchParams((current) => {
		const next = new URLSearchParams(current);
		if (value) next.set('category', value);
		else next.delete('category');
		return next;
	}, { replace: true });
	return (
		<>
			<PageHeader title="Règles de la maison" subtitle="Les habitudes à partager et à retrouver facilement" />
			<div className="flex flex-wrap gap-2 mb-4" aria-label="Filtrer les règles">
				{[['', 'Toutes'], ...Object.entries(RULE_CATEGORIES)].map(([value, label]) => (
					<button key={value} className={`btn btn-sm ${category === value ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={category === value} onClick={() => filter(value!)}>{label}</button>
				))}
			</div>
			{rules.isPending && <Loading />}
			{rules.isError && <ErrorBox error={rules.error} retry={() => rules.refetch()} />}
			{rules.isSuccess && visible.length === 0 && <Empty icon={<BookOpen size={32} />} title="Aucune règle ici"><p className="text-sm">Ajoute les habitudes utiles à toute la maison.</p></Empty>}
			<div className="flex flex-col gap-3">
				{visible.map((rule) => (
					<article key={rule.id} className="card bg-base-100 border border-base-300">
						<div className="card-body p-4 gap-2">
							<div className="flex items-start justify-between gap-3">
								<div className="min-w-0"><span className="badge badge-ghost badge-sm mb-2">{RULE_CATEGORIES[rule.category]}</span><h2 className="text-lg font-semibold break-words">{rule.title}</h2></div>
								<button className="btn btn-ghost btn-sm btn-square shrink-0" onClick={() => setEditing(rule)} aria-label={`Modifier la règle ${rule.title}`}><Pencil size={17} /></button>
							</div>
							{rule.body && <p className="whitespace-pre-wrap break-words">{rule.body}</p>}
							{rule.updated_by_name && <p className="text-xs text-base-content/50 mt-1">{rule.updated_by_name} · {ago(rule.updated_at)}</p>}
						</div>
					</article>
				))}
			</div>
			<Fab label="Ajouter une règle" onClick={() => setEditing('new')} />
			{editing && <RuleForm rule={editing === 'new' ? null : editing} defaultCategory={(category || 'house') as HouseRule['category']} onClose={() => setEditing(null)} />}
		</>
	);
}

function RuleForm({ rule, defaultCategory, onClose }: { rule: HouseRule | null; defaultCategory: HouseRule['category']; onClose: () => void }) {
	const ask = useConfirm();
	const [title, setTitle] = useState(rule?.title ?? '');
	const [body, setBody] = useState(rule?.body ?? '');
	const [category, setCategory] = useState(rule?.category ?? defaultCategory);
	const save = useAction(() => rule ? patch(`/rules/${rule.id}`, { title, body, category }) : post('/rules', { title, body, category }), {
		invalidate: [['rules'], ['activity'], ['dashboard']], success: 'Règle enregistrée', onSuccess: onClose,
	});
	const remove = useAction(() => del(`/rules/${rule!.id}`), { invalidate: [['rules'], ['activity'], ['dashboard']], success: 'Règle supprimée', onSuccess: onClose });
	const busy = save.isPending || remove.isPending;
	return (
		<Modal open onClose={onClose} title={rule ? 'Modifier la règle' : 'Nouvelle règle'}>
			<form className="flex flex-col gap-1" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
				<Field label="Règle"><input className="input w-full" aria-label="Règle" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Se garer en marche arrière…" required maxLength={100} autoFocus /></Field>
				<Field label="Précisions (facultatif)"><textarea className="textarea w-full min-h-28" aria-label="Précisions" value={body} onChange={(event) => setBody(event.target.value)} placeholder="Comment faire, où ranger, ce qu'il faut savoir…" maxLength={4000} /></Field>
				<Field label="Catégorie"><select className="select w-full" aria-label="Catégorie" value={category} onChange={(event) => setCategory(event.target.value as HouseRule['category'])}>{Object.entries(RULE_CATEGORIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
				<button className="btn btn-primary mt-4" disabled={busy}>{save.isPending && <span className="loading loading-spinner loading-sm" />} Enregistrer</button>
				{rule && <button type="button" className="btn btn-ghost text-error mt-1" disabled={busy} onClick={() => ask(`Supprimer la règle « ${rule.title} » ?`, () => remove.mutate())}><Trash2 size={16} /> Supprimer la règle</button>}
			</form>
		</Modal>
	);
}
