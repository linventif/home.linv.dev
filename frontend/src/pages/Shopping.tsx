import { useMemo, useState, type FormEvent, type MouseEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, ChevronUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { del, errorMessage, get, patch, post } from '../lib/api';
import { SHOPPING_CATEGORIES } from '../lib/format';
import { useAction } from '../lib/hooks';
import type { ShoppingItem, ShoppingSuggestion } from '../lib/types';
import { useToast } from '../components/toast';
import { party } from '../components/confetti';
import { Thing } from '../components/Thing';
import { Avatar, Empty, ErrorBox, Field, Heading, Loading, Modal, PageHeader } from '../components/ui';

const KEY = ['shopping'];
const ORDER = Object.keys(SHOPPING_CATEGORIES);

/** « 2 lait », « 500g farine », « lait x2 » → quantité + article. */
function parseEntry(raw: string): { name: string; quantity: string | null } {
	const v = raw.trim().replace(/\s+/g, ' ');
	const front = v.match(/^(\d+(?:[.,]\d+)?\s?(?:kg|g|l|cl|ml|x)?)\s+(.+)$/i);
	if (front) return { quantity: front[1]!, name: front[2]! };
	const back = v.match(/^(.+?)\s+x\s?(\d+)$/i);
	if (back) return { quantity: back[2]!, name: back[1]! };
	return { name: v, quantity: null };
}

export default function Shopping() {
	const qc = useQueryClient();
	const toast = useToast();
	const items = useQuery({ queryKey: KEY, queryFn: () => get<ShoppingItem[]>('/shopping'), refetchInterval: 10_000 });
	const suggestions = useQuery({ queryKey: ['shopping-suggestions'], queryFn: () => get<ShoppingSuggestion[]>('/shopping/suggestions') });
	const [entry, setEntry] = useState('');
	const [editing, setEditing] = useState<ShoppingItem | null>(null);
	const [showCart, setShowCart] = useState(true);

	const add = useAction(
		(v: { name: string; quantity: string | null; category?: string }) => post<ShoppingItem & { duplicate: boolean }>('/shopping', v),
		{
			invalidate: [KEY, ['shopping-suggestions'], ['dashboard']],
			success: (r) => (r.duplicate ? `${r.name} était déjà sur la liste` : ''),
		},
	);

	// Cocher doit être instantané en magasin : mise à jour optimiste.
	const toggle = async (it: ShoppingItem) => {
		qc.setQueryData<ShoppingItem[]>(KEY, (old) => old?.map((x) => (x.id === it.id ? { ...x, checked: !x.checked } : x)));
		try {
			await patch(`/shopping/${it.id}`, { checked: !it.checked });
		} catch (e) {
			toast(errorMessage(e), 'error');
		}
		qc.invalidateQueries({ queryKey: KEY });
		qc.invalidateQueries({ queryKey: ['dashboard'] });
	};

	const [finishing, setFinishing] = useState(false);
	const clear = useAction((toInventory: boolean) => post<{ cleared: number; stored: number }>('/shopping/clear', { to_inventory: toInventory }), {
		invalidate: [KEY, ['shopping-suggestions'], ['dashboard'], ['activity'], ['inventory']],
		success: (r) => (r.stored ? `${r.stored} article(s) rangé(s) dans les placards` : `Panier vidé, bien joué`),
		onSuccess: () => setFinishing(false),
	});

	const submit = (e: FormEvent) => {
		e.preventDefault();
		const lines = entry.split(/[\n,;]+/).map((l) => l.trim()).filter(Boolean);
		for (const l of lines) add.mutate(parseEntry(l));
		setEntry('');
	};

	const { todo, cart, groups } = useMemo(() => {
		const all = items.data ?? [];
		const todo = all.filter((i) => !i.checked);
		const cart = all.filter((i) => i.checked);
		const groups = ORDER.map((c) => ({ cat: c, items: todo.filter((i) => i.category === c) })).filter((g) => g.items.length > 0);
		return { todo, cart, groups };
	}, [items.data]);

	return (
		<>
			<PageHeader
				title="Courses"
				subtitle={items.data && (todo.length === 0 ? 'Rien à acheter' : `${todo.length} article${todo.length > 1 ? 's' : ''} à acheter`)}
			/>

			<form onSubmit={submit} className="join w-full mb-3 sticky top-[calc(var(--top)+0.5rem)] lg:top-18 z-10 rounded-2xl shadow-[0_4px_0_var(--edge)]">
				<input
					className="input input-lg join-item flex-1"
					value={entry}
					onChange={(e) => setEntry(e.target.value)}
					placeholder="Ajouter… (ex. 2 lait, pain)"
					list="shopping-history"
					enterKeyHint="done"
					autoCapitalize="sentences"
				/>
				<datalist id="shopping-history">
					{suggestions.data?.map((s) => <option key={s.name} value={s.name} />)}
				</datalist>
				<button className="btn btn-primary btn-lg join-item" disabled={!entry.trim()} aria-label="Ajouter">
					<Plus />
				</button>
			</form>

			{(suggestions.data?.length ?? 0) > 0 && (
				<div className="strip mb-3">
					{suggestions.data!.slice(0, 15).map((s) => (
						<button
							key={s.name}
							className="btn btn-sm rounded-full whitespace-nowrap pl-2"
							onClick={() => add.mutate({ name: s.name, quantity: null, category: s.category })}
						>
							<Thing name={SHOPPING_CATEGORIES[s.category]?.art ?? 'basket'} size={24} /> {s.name}
						</button>
					))}
				</div>
			)}

			{items.isPending && <Loading />}
			{items.isError && <ErrorBox error={items.error} retry={() => items.refetch()} />}
			{items.data && todo.length === 0 && cart.length === 0 && (
				<Empty art="basket" title="La liste est vide">
					<p className="text-sm">Ajoute ce qu'il manque : toute la maison voit la liste en direct.</p>
				</Empty>
			)}

			<div className="flex flex-col gap-5 deal">
				{groups.map((g) => (
					<section key={g.cat}>
						<Heading art={SHOPPING_CATEGORIES[g.cat]?.art}>{SHOPPING_CATEGORIES[g.cat]?.label}</Heading>
						<ul className="paper rows">
							{g.items.map((it) => (
								<Row key={it.id} item={it} onToggle={() => toggle(it)} onEdit={() => setEditing(it)} />
							))}
						</ul>
					</section>
				))}

				{cart.length > 0 && (
					<section>
						<div className="flex items-center justify-between gap-2 mb-2">
							<button className="text-lg font-bold flex items-center gap-2" onClick={() => setShowCart((v) => !v)}>
								<Thing name="basket" size={30} /> Panier ({cart.length}) {showCart ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
							</button>
							<button className="btn btn-sm btn-primary" onClick={() => setFinishing(true)} disabled={clear.isPending}>
								<Check size={18} /> J’ai fini
							</button>
						</div>
						{showCart && (
							<ul className="paper rows opacity-75">
								{cart.map((it) => (
									<Row key={it.id} item={it} onToggle={() => toggle(it)} onEdit={() => setEditing(it)} />
								))}
							</ul>
						)}
					</section>
				)}
			</div>

			{editing && <EditModal item={editing} onClose={() => setEditing(null)} />}
			<Modal open={finishing} onClose={() => setFinishing(false)} title={<><Thing name="party" size={34} /> Courses terminées</>}>
				<p className="text-sm text-base-content/70 mb-4">
					{cart.length} article{cart.length > 1 ? 's' : ''} dans le panier. On les range dans les placards ?
				</p>
				<div className="flex flex-col gap-2">
					<button className="btn btn-primary" onClick={() => clear.mutate(true)} disabled={clear.isPending}>
						<Thing name="box" size={26} /> Ranger dans les placards et vider
					</button>
					<button className="btn btn-soft" onClick={() => clear.mutate(false)} disabled={clear.isPending}>
						Juste vider le panier
					</button>
				</div>
			</Modal>
		</>
	);
}

function Row({ item, onToggle, onEdit }: { item: ShoppingItem; onToggle: () => void; onEdit: () => void }) {
	const toggle = (e: MouseEvent<HTMLElement>) => {
		if (!item.checked) party(e.currentTarget.querySelector('.checkbox')!, 7);
		onToggle();
	};
	return (
		<li className="flex items-center gap-3 pl-3.5 pr-1.5 py-2 cursor-pointer select-none" onClick={toggle}>
			<input type="checkbox" className="checkbox checkbox-primary checkbox-lg shrink-0" checked={item.checked} readOnly tabIndex={-1} aria-label={item.name} />
			<div className="flex-1 min-w-0 leading-tight">
				<span className={`struck text-lg font-bold break-words ${item.checked ? 'on' : ''}`}>{item.name}</span>
				{item.quantity && <span className="badge badge-ghost ml-2 align-middle">{item.quantity}</span>}
				{item.note && <div className="text-sm text-base-content/70">{item.note}</div>}
			</div>
			<Avatar userId={item.added_by} name={item.added_by_name} color={item.added_by_color} size="xs" />
			<button
				className="btn btn-ghost btn-sm btn-circle"
				onClick={(e) => {
					e.stopPropagation();
					onEdit();
				}}
				aria-label={`Modifier ${item.name}`}
			>
				<Pencil size={18} />
			</button>
		</li>
	);
}

function EditModal({ item, onClose }: { item: ShoppingItem; onClose: () => void }) {
	const [name, setName] = useState(item.name);
	const [quantity, setQuantity] = useState(item.quantity ?? '');
	const [category, setCategory] = useState(item.category);
	const [note, setNote] = useState(item.note ?? '');
	const save = useAction(() => patch(`/shopping/${item.id}`, { name, quantity, category, note }), {
		invalidate: [KEY, ['dashboard']],
		onSuccess: onClose,
	});
	const toast = useToast();
	const putBack = useAction(() => post('/shopping', { name: item.name, quantity: item.quantity, category: item.category, note: item.note }), { invalidate: [KEY, ['dashboard']] });
	const remove = useAction(() => del(`/shopping/${item.id}`), {
		invalidate: [KEY, ['dashboard']],
		onSuccess: () => {
			toast(`${item.name} : retiré de la liste`, 'success', () => putBack.mutate());
			onClose();
		},
	});
	return (
		<Modal open onClose={onClose} title="Modifier l'article">
			<form
				className="flex flex-col gap-1"
				onSubmit={(e) => {
					e.preventDefault();
					save.mutate();
				}}
			>
				<div className="grid grid-cols-3 gap-3">
					<div className="col-span-2">
						<Field label="Article">
							<input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} required />
						</Field>
					</div>
					<Field label="Quantité">
						<input className="input w-full" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="2, 500g…" />
					</Field>
				</div>
				<Field label="Rayon" hint="Retenu pour la prochaine fois">
					<select className="select w-full" value={category} onChange={(e) => setCategory(e.target.value)}>
						{Object.entries(SHOPPING_CATEGORIES).map(([k, v]) => (
							<option key={k} value={k}>
								{v.label}
							</option>
						))}
					</select>
				</Field>
				<Field label="Précision (facultatif)">
					<input className="input w-full" value={note} onChange={(e) => setNote(e.target.value)} placeholder="La marque bleue, sans lactose…" />
				</Field>
				<div className="flex gap-2 mt-4">
					<button type="button" className="btn btn-error btn-soft" onClick={() => remove.mutate()} aria-label="Retirer">
						<Trash2 size={16} />
					</button>
					<button className="btn btn-primary flex-1" disabled={save.isPending}>
						Enregistrer
					</button>
				</div>
			</form>
		</Modal>
	);
}
