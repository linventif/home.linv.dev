import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Plus, Search, ShoppingCart, Trash2 } from 'lucide-react';
import { useConfirm } from '../components/confirm';
import { del, get, patch, post } from '../lib/api';
import { LOCATIONS, SHOPPING_CATEGORIES, daysLeft, fmt, qty } from '../lib/format';
import { useAction } from '../lib/hooks';
import type { InventoryItem } from '../lib/types';
import { Thing } from '../components/Thing';
import { Empty, ErrorBox, Fab, Field, Heading, Loading, Modal, More, PageHeader } from '../components/ui';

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
	const items = useQuery({ queryKey: KEY, queryFn: () => get<InventoryItem[]>('/inventory'), refetchInterval: 30_000 });
	const [location, setLocation] = useState<string | null>(null);
	const [search, setSearch] = useState('');
	const [editing, setEditing] = useState<InventoryItem | 'new' | null>(null);

	const toShopping = useAction((it: InventoryItem) => post<{ name: string; duplicate: boolean }>(`/inventory/${it.id}/to-shopping`), {
		invalidate: [['shopping'], KEY, ['dashboard']],
		success: (r) => (r.duplicate ? `${r.name} est déjà sur la liste` : `${r.name} ajouté aux courses`),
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
			<PageHeader title="Placards" subtitle="Ce qu’on a déjà à la maison" />

			<label className="input w-full mb-3">
				<Search size={16} className="opacity-50" />
				<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Chercher : riz, piles…" type="search" />
			</label>

			<div className="strip mb-3">
				<button className={`btn btn-sm rounded-full ${location === null ? 'btn-primary' : ''}`} onClick={() => setLocation(null)}>
					Tout ({items.data?.length ?? 0})
				</button>
				{Object.entries(LOCATIONS)
					.filter(([k]) => counts[k])
					.map(([k, v]) => (
						<button key={k} className={`btn btn-sm rounded-full whitespace-nowrap pl-2 ${location === k ? 'btn-primary' : ''}`} onClick={() => setLocation(location === k ? null : k)}>
							<Thing name={v.art} size={24} /> {v.label} ({counts[k]})
						</button>
					))}
			</div>

			{items.isPending && <Loading />}
			{items.isError && <ErrorBox error={items.error} retry={() => items.refetch()} />}
			{items.data?.length === 0 && (
				<Empty art="box" title="Les placards sont vides">
					<p className="text-sm">Ajoute ce que vous avez déjà, ou range les achats ici à la fin des courses.</p>
				</Empty>
			)}
			{items.data && items.data.length > 0 && groups.length === 0 && <p className="text-sm text-base-content/65">Rien ne correspond.</p>}

			<div className="flex flex-col gap-6 deal">
				{groups.map((g) => (
					<section key={g.loc}>
						<Heading art={LOCATIONS[g.loc]?.art}>{LOCATIONS[g.loc]?.label}</Heading>
						<ul className="shelf rows">
							{g.items.map((it) => {
								const low = it.quantity === 0 || (it.min_quantity != null && it.quantity <= it.min_quantity);
								return (
									<li key={it.id} className="flex items-center gap-3 px-3 py-2">
										<Thing name={SHOPPING_CATEGORIES[it.category]?.art ?? 'box'} size={34} className={it.quantity === 0 ? 'opacity-35' : ''} />
										<button className="flex-1 min-w-0 text-left leading-tight" onClick={() => setEditing(it)}>
											<div className="text-lg font-bold break-words flex items-center gap-1.5 flex-wrap">
												{it.name}
												<ExpiryBadge date={it.expires_on} />
											</div>
											<div className="text-sm text-base-content/70 break-words">{it.quantity === 0 ? 'Il n’y en a plus' : qty(it.quantity, it.unit)}{it.note && ` · ${it.note}`}</div>
										</button>
										<button className={`btn btn-sm h-auto min-h-10 ${low ? 'btn-secondary' : ''}`} onClick={() => toShopping.mutate(it)} disabled={toShopping.isPending}>
											<ShoppingCart size={18} className="shrink-0" /> {it.quantity === 0 ? 'À racheter' : 'Bientôt fini'}
										</button>
									</li>
								);
							})}
						</ul>
					</section>
				))}
			</div>

			<Fab onClick={() => setEditing('new')} label="Ajouter aux placards" />
			{editing && <ItemModal item={editing === 'new' ? null : editing} defaultLocation={location} onClose={() => setEditing(null)} />}
		</>
	);
}

function ItemModal({ item, defaultLocation, onClose }: { item: InventoryItem | null; defaultLocation: string | null; onClose: () => void }) {
	const ask = useConfirm();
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
		<Modal open onClose={onClose} title={item ? 'Modifier' : 'Ajouter aux placards'}>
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
				<More open={!!item}>
					<div className="grid grid-cols-2 gap-3">
						<Field label="Quantité">
							<input className="input w-full" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
						</Field>
						<Field label="Unité">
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
										{v.label}
									</option>
								))}
							</select>
						</Field>
						<Field label="Rayon">
							<select className="select w-full" value={category} onChange={(e) => setCategory(e.target.value)}>
								{Object.entries(SHOPPING_CATEGORIES).map(([k, v]) => (
									<option key={k} value={k}>
										{v.label}
									</option>
								))}
							</select>
						</Field>
					</div>
					<div className="grid grid-cols-2 gap-3">
						<Field label="Périme le">
							<input type="date" className="input w-full" value={expires} onChange={(e) => setExpires(e.target.value)} />
						</Field>
						<Field label="Prévenir quand il en reste">
							<input className="input w-full" inputMode="decimal" value={minQ} onChange={(e) => setMinQ(e.target.value)} placeholder="ex. 1" />
						</Field>
					</div>
					<Field label="Précision">
						<input className="input w-full" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Étagère du haut, entamé…" />
					</Field>
				</More>
				<div className="flex gap-2 mt-4">
					{item && (
						<button type="button" className="btn btn-error btn-soft" onClick={() => ask(`Retirer ${item.name} des placards ?`, () => remove.mutate())} aria-label="Retirer">
							<Trash2 size={16} />
						</button>
					)}
					<button className="btn btn-primary flex-1" disabled={save.isPending}>
						{item ? <Check size={18} /> : <Plus size={18} />} {item ? 'Enregistrer' : 'Ajouter'}
					</button>
				</div>
			</form>
		</Modal>
	);
}
