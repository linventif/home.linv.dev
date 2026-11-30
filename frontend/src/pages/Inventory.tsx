import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Minus, Pencil, Plus, Search, ShoppingCart, Trash2 } from 'lucide-react';
import { del, errorMessage, get, patch, post } from '../lib/api';
import { LOCATIONS, SHOPPING_CATEGORIES, daysLeft, fmt, qty } from '../lib/format';
import { useAction } from '../lib/hooks';
import type { InventoryItem } from '../lib/types';
import { useToast } from '../components/toast';
import { Empty, ErrorBox, Fab, Field, Loading, Modal, PageHeader } from '../components/ui';

const KEY = ['inventory'];

export function ExpiryBadge({ date }: { date: string | null }) {
	if (!date) return null;
	const d = daysLeft(date);
	if (d < 0) return <span className="badge badge-sm badge-error">Périmé</span>;
	if (d === 0) return <span className="badge badge-sm badge-error badge-soft">Aujourd'hui</span>;
	if (d <= 3) return <span className="badge badge-sm badge-warning badge-soft">J-{d}</span>;
	return <span className="badge badge-sm badge-ghost">{fmt(date, 'd MMM')}</span>;
}

export default function Inventory() {
	const qc = useQueryClient();
	const toast = useToast();
	const items = useQuery({ queryKey: KEY, queryFn: () => get<InventoryItem[]>('/inventory'), refetchInterval: 30_000 });
	const [location, setLocation] = useState<string | null>(null);
	const [search, setSearch] = useState('');
	const [editing, setEditing] = useState<InventoryItem | 'new' | null>(null);

	// − / + instantanés (on est souvent devant le frigo).
	const adjust = async (it: InventoryItem, delta: number) => {
		qc.setQueryData<InventoryItem[]>(KEY, (old) => old?.map((x) => (x.id === it.id ? { ...x, quantity: Math.max(0, x.quantity + delta) } : x)));
		try {
			await patch(`/inventory/${it.id}`, { adjust: delta });
		} catch (e) {
			toast(errorMessage(e), 'error');
		}
		qc.invalidateQueries({ queryKey: KEY });
		qc.invalidateQueries({ queryKey: ['dashboard'] });
	};
	const toShopping = useAction((it: InventoryItem) => post<{ name: string; duplicate: boolean }>(`/inventory/${it.id}/to-shopping`), {
		invalidate: [['shopping'], ['dashboard']],
		success: (r) => (r.duplicate ? `${r.name} est déjà sur la liste` : `${r.name} ajouté aux courses 🛒`),
	});

	const groups = useMemo(() => {
		const q = search.trim().toLowerCase();
		const list = (items.data ?? []).filter((i) => (!location || i.location === location) && (!q || i.name.toLowerCase().includes(q)));
		return Object.keys(LOCATIONS)
			.map((loc) => ({ loc, items: list.filter((i) => i.location === loc) }))
			.filter((g) => g.items.length > 0);
	}, [items.data, location, search]);

	const counts = useMemo(() => {
		const c: Record<string, number> = {};
		for (const i of items.data ?? []) c[i.location] = (c[i.location] ?? 0) + 1;
		return c;
	}, [items.data]);

	return (
		<>
			<PageHeader title="Inventaire" subtitle="Ce qu'on a déjà à la maison" />

			<label className="input w-full mb-3">
				<Search size={16} className="opacity-50" />
				<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Chercher (ex. riz, piles…)" type="search" />
			</label>

			<div className="flex gap-1.5 overflow-x-auto pb-2 mb-3 -mx-4 px-4">
				<button className={`btn btn-xs rounded-full ${location === null ? 'btn-primary' : ''}`} onClick={() => setLocation(null)}>
					Tout ({items.data?.length ?? 0})
				</button>
				{Object.entries(LOCATIONS)
					.filter(([k]) => counts[k])
					.map(([k, v]) => (
						<button key={k} className={`btn btn-xs rounded-full whitespace-nowrap ${location === k ? 'btn-primary' : ''}`} onClick={() => setLocation(location === k ? null : k)}>
							{v.emoji} {v.label} ({counts[k]})
						</button>
					))}
			</div>

			{items.isPending && <Loading />}
			{items.isError && <ErrorBox error={items.error} retry={() => items.refetch()} />}
			{items.data?.length === 0 && (
				<Empty icon="📦" title="L'inventaire est vide">
					<p className="text-sm">Ajoute ce que vous avez, ou coche « Ranger dans l'inventaire » à la fin des courses.</p>
				</Empty>
			)}
			{items.data && items.data.length > 0 && groups.length === 0 && <p className="text-sm text-base-content/50">Rien ne correspond.</p>}

			<div className="flex flex-col gap-4">
				{groups.map((g) => (
					<section key={g.loc}>
						<h2 className="text-sm font-semibold text-base-content/60 mb-1.5">
							{LOCATIONS[g.loc]?.emoji} {LOCATIONS[g.loc]?.label}
						</h2>
						<ul className="list bg-base-100 rounded-box border border-base-300">
							{g.items.map((it) => {
								const low = it.min_quantity != null && it.quantity <= it.min_quantity;
								return (
									<li key={it.id} className={`list-row items-center py-2 ${it.quantity === 0 ? 'opacity-50' : ''}`}>
										<div className="text-xl">{SHOPPING_CATEGORIES[it.category]?.emoji ?? '📦'}</div>
										<button className="min-w-0 text-left" onClick={() => setEditing(it)}>
											<div className="font-medium break-words flex items-center gap-1.5 flex-wrap">
												{it.name}
												<ExpiryBadge date={it.expires_on} />
												{low && <span className="badge badge-sm badge-warning">Il en reste peu</span>}
											</div>
											{it.note && <div className="text-xs text-base-content/60">{it.note}</div>}
										</button>
										<div className="flex items-center gap-1">
											<button className="btn btn-sm btn-circle btn-ghost" onClick={() => adjust(it, -1)} disabled={it.quantity <= 0} aria-label="Retirer un">
												<Minus size={16} />
											</button>
											<span className="min-w-10 text-center font-mono text-sm">{qty(it.quantity, it.unit)}</span>
											<button className="btn btn-sm btn-circle btn-ghost" onClick={() => adjust(it, 1)} aria-label="Ajouter un">
												<Plus size={16} />
											</button>
											<button
												className={`btn btn-sm btn-circle ${low || it.quantity === 0 ? 'btn-secondary' : 'btn-ghost'}`}
												onClick={() => toShopping.mutate(it)}
												aria-label="Ajouter aux courses"
												title="Ajouter aux courses"
											>
												<ShoppingCart size={15} />
											</button>
										</div>
									</li>
								);
							})}
						</ul>
					</section>
				))}
			</div>

			<Fab onClick={() => setEditing('new')} label="Ajouter à l'inventaire" />
			{editing && <ItemModal item={editing === 'new' ? null : editing} defaultLocation={location} onClose={() => setEditing(null)} />}
		</>
	);
}

function ItemModal({ item, defaultLocation, onClose }: { item: InventoryItem | null; defaultLocation: string | null; onClose: () => void }) {
	const [name, setName] = useState(item?.name ?? '');
	const [quantity, setQuantity] = useState(String(item?.quantity ?? 1));
	const [unit, setUnit] = useState(item?.unit ?? '');
	const [location, setLocation] = useState(item?.location ?? defaultLocation ?? 'pantry');
	const [category, setCategory] = useState(item?.category ?? 'grocery');
	const [expires, setExpires] = useState(item?.expires_on ?? '');
	const [minQ, setMinQ] = useState(item?.min_quantity != null ? String(item.min_quantity) : '');
	const [note, setNote] = useState(item?.note ?? '');

	const save = useAction(
		() => {
			const body = {
				name,
				quantity: Number(quantity.replace(',', '.')) || 0,
				unit,
				location,
				category,
				expires_on: expires,
				min_quantity: minQ.trim() ? Number(minQ.replace(',', '.')) : -1,
				note,
			};
			return item ? patch(`/inventory/${item.id}`, body) : post<{ merged: boolean }>('/inventory', body);
		},
		{
			invalidate: [KEY, ['dashboard']],
			success: (r) => (r && typeof r === 'object' && 'merged' in r && r.merged ? 'Déjà présent : quantité ajoutée' : 'Enregistré'),
			onSuccess: onClose,
		},
	);
	const remove = useAction(() => del(`/inventory/${item!.id}`), { invalidate: [KEY, ['dashboard']], success: 'Retiré', onSuccess: onClose });

	return (
		<Modal open onClose={onClose} title={item ? 'Modifier' : "Ajouter à l'inventaire"}>
			<form
				className="flex flex-col gap-1"
				onSubmit={(e) => {
					e.preventDefault();
					save.mutate();
				}}
			>
				<Field label="Quoi ?">
					<input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="Riz, piles AA, lessive…" required autoFocus={!item} />
				</Field>
				<div className="grid grid-cols-2 gap-3">
					<Field label="Quantité">
						<input className="input w-full" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
					</Field>
					<Field label="Unité (facultatif)">
						<input className="input w-full" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="kg, L, paquet…" list="units" />
						<datalist id="units">
							{['g', 'kg', 'L', 'cl', 'paquet', 'boîte', 'bouteille', 'rouleau', 'sachet'].map((u) => (
								<option key={u} value={u} />
							))}
						</datalist>
					</Field>
				</div>
				<div className="grid grid-cols-2 gap-3">
					<Field label="Où ?">
						<select className="select w-full" value={location} onChange={(e) => setLocation(e.target.value)}>
							{Object.entries(LOCATIONS).map(([k, v]) => (
								<option key={k} value={k}>
									{v.emoji} {v.label}
								</option>
							))}
						</select>
					</Field>
					<Field label="Rayon">
						<select className="select w-full" value={category} onChange={(e) => setCategory(e.target.value)}>
							{Object.entries(SHOPPING_CATEGORIES).map(([k, v]) => (
								<option key={k} value={k}>
									{v.emoji} {v.label}
								</option>
							))}
						</select>
					</Field>
				</div>
				<div className="grid grid-cols-2 gap-3">
					<Field label="Périme le (facultatif)">
						<input type="date" className="input w-full" value={expires} onChange={(e) => setExpires(e.target.value)} />
					</Field>
					<Field label="Alerte si ≤ (facultatif)" hint="« Il en reste peu »">
						<input className="input w-full" inputMode="decimal" value={minQ} onChange={(e) => setMinQ(e.target.value)} placeholder="ex. 1" />
					</Field>
				</div>
				<Field label="Précision (facultatif)">
					<input className="input w-full" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Étagère du haut, entamé…" />
				</Field>
				<div className="flex gap-2 mt-4">
					{item && (
						<button type="button" className="btn btn-error btn-soft" onClick={() => confirm(`Retirer ${item.name} de l'inventaire ?`) && remove.mutate()} aria-label="Retirer">
							<Trash2 size={16} />
						</button>
					)}
					<button className="btn btn-primary flex-1" disabled={save.isPending}>
						{item ? <Pencil size={16} /> : <Plus size={16} />} Enregistrer
					</button>
				</div>
			</form>
		</Modal>
	);
}
