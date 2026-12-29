import { useState, type CSSProperties } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, CheckSquare, ListChecks, Pin, PinOff, Plus, Square, StickyNote, Trash2, X } from 'lucide-react';
import { useConfirm } from '../components/confirm';
import { del, get, patch, post } from '../lib/api';
import { party } from '../components/confetti';
import { ago } from '../lib/format';
import { useAction } from '../lib/hooks';
import type { ChecklistItem, Note } from '../lib/types';
import { Thing } from '../components/Thing';
import { ColorPicker, Empty, ErrorBox, Loading, Modal, PageHeader } from '../components/ui';

const NOTE_COLORS = ['', '#fde68a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#ddd6fe', '#fed7aa'];
const KEYS = [['notes'], ['dashboard']];
const newItemId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()));

export default function Notes() {
	const [archived, setArchived] = useState(false);
	const notes = useQuery({ queryKey: ['notes', archived], queryFn: () => get<Note[]>(`/notes?archived=${archived}`) });
	const [editing, setEditing] = useState<Note | 'note' | 'checklist' | null>(null);

	return (
		<>
			<PageHeader
				title="Notes"
				subtitle={archived ? 'Les notes rangées' : 'Tout le monde peut les lire'}
				action={
					<button className="btn btn-sm btn-ghost" onClick={() => setArchived((a) => !a)}>
						{archived ? <ArchiveRestore size={18} /> : <Archive size={18} />} {archived ? 'Retour' : 'Archives'}
					</button>
				}
			/>
			{notes.isPending && <Loading />}
			{notes.isError && <ErrorBox error={notes.error} retry={() => notes.refetch()} />}
			{notes.data?.length === 0 && (
				<Empty art="note" title={archived ? 'Aucune note archivée' : 'Aucune note'}>
					{!archived && <p className="text-sm">Liste de courses, codes wifi, numéros utiles…</p>}
				</Empty>
			)}
			<div className="columns-2 gap-3 pt-2 deal [&>*]:mb-5">
				{notes.data?.map((n) => <NoteCard key={n.id} note={n} onOpen={() => setEditing(n)} />)}
			</div>

			{!archived && (
				<div className="grid grid-cols-2 gap-3 mt-2">
					<button className="btn btn-lg h-auto py-3 flex-col gap-1" onClick={() => setEditing('note')}><Thing name="note" size={40} /> Nouvelle note</button>
					<button className="btn btn-lg h-auto py-3 flex-col gap-1" onClick={() => setEditing('checklist')}><Thing name="clipboard" size={40} /> Nouvelle liste</button>
				</div>
			)}
			{editing && <NoteEditor note={typeof editing === 'string' ? null : editing} kind={typeof editing === 'string' ? editing : editing.kind} onClose={() => setEditing(null)} />}
		</>
	);
}

export function NoteCard({ note, onOpen }: { note: Note; onOpen?: () => void }) {
	const qc = useQueryClient();
	const toggle = useAction(
		(items: ChecklistItem[]) => patch<Note>(`/notes/${note.id}`, { items }),
		{ onSuccess: () => qc.invalidateQueries({ queryKey: ['dashboard'] }) },
	);
	const [items, setItems] = useState(note.items);
	// Resynchronise si la note change côté serveur.
	const [seen, setSeen] = useState(note.updated_at);
	if (seen !== note.updated_at) {
		setSeen(note.updated_at);
		setItems(note.items);
	}
	const flip = (id: string) => {
		const next = items.map((i) => (i.id === id ? { ...i, done: !i.done } : i));
		setItems(next);
		toggle.mutate(next, { onSuccess: () => qc.invalidateQueries({ queryKey: ['notes'] }) });
	};
	const todo = items.filter((i) => !i.done);
	const doneCount = items.length - todo.length;

	return (
		<article className="sticker" style={{ '--c': note.color || '#fde68a' } as CSSProperties}>
			<i className="pushpin" aria-hidden="true" />
			<button className="text-left flex items-start gap-2 w-full" onClick={onOpen}>
				<h3 className="flex-1 text-lg leading-tight break-words">{note.title}</h3>
				{note.pinned && <Pin size={17} className="opacity-60 shrink-0 mt-0.5" aria-label="Épinglée" />}
			</button>
			{note.kind === 'note' ? (
				<button className="text-left w-full whitespace-pre-wrap [overflow-wrap:anywhere] line-clamp-[12] leading-snug" onClick={onOpen}>
					{note.content || <span className="opacity-60">Vide</span>}
				</button>
			) : (
				<ul className="flex flex-col gap-1">
					{[...todo, ...items.filter((i) => i.done)].slice(0, 15).map((i) => (
						<li key={i.id}>
							<button className="flex items-start gap-1.5 text-left w-full leading-snug" onClick={(e) => { if (!i.done) party(e.currentTarget.firstElementChild!, 7); flip(i.id); }}>
								{i.done ? <CheckSquare size={20} className="shrink-0 opacity-60 mt-px" /> : <Square size={20} className="shrink-0 mt-px" />}
								<span className={`min-w-0 [overflow-wrap:anywhere] struck ${i.done ? 'on' : ''}`}>{i.text}</span>
							</button>
						</li>
					))}
					{items.length > 15 && <li className="text-sm opacity-70">+ {items.length - 15} autres</li>}
					{items.length === 0 && <li className="opacity-60">Liste vide</li>}
				</ul>
			)}
			<p className="text-sm opacity-65 leading-tight mt-1">{note.updated_by_name ?? '—'}, {ago(note.updated_at)}{note.kind === 'checklist' && items.length > 0 && ` · ${doneCount}/${items.length}`}</p>
		</article>
	);
}

function NoteEditor({ note, kind: initialKind, onClose }: { note: Note | null; kind: 'note' | 'checklist'; onClose: () => void }) {
	const ask = useConfirm();
	const [title, setTitle] = useState(note?.title ?? (initialKind === 'checklist' ? 'Courses' : ''));
	const [kind, setKind] = useState(note?.kind ?? initialKind);
	const [content, setContent] = useState(note?.content ?? '');
	const [items, setItems] = useState<ChecklistItem[]>(note?.items ?? []);
	const [newItem, setNewItem] = useState('');
	const [color, setColor] = useState(note?.color ?? '');
	const [pinned, setPinned] = useState(note?.pinned ?? initialKind === 'checklist');

	const save = useAction(
		() => {
			const all = newItem.trim() ? [...items, { id: newItemId(), text: newItem.trim(), done: false }] : items;
			const body = { title, kind, content, items: all, color, pinned };
			return note ? patch(`/notes/${note.id}`, body) : post('/notes', body);
		},
		{ invalidate: KEYS, success: note ? 'Note enregistrée' : 'Note créée', onSuccess: onClose },
	);
	const archive = useAction(() => patch(`/notes/${note!.id}`, { archived: !note!.archived }), {
		invalidate: KEYS,
		success: note?.archived ? 'Note restaurée' : 'Note archivée',
		onSuccess: onClose,
	});
	const remove = useAction(() => del(`/notes/${note!.id}`), { invalidate: KEYS, success: 'Note supprimée', onSuccess: onClose });

	const addItem = () => {
		if (!newItem.trim()) return;
		setItems((it) => [...it, { id: newItemId(), text: newItem.trim(), done: false }]);
		setNewItem('');
	};

	return (
		<Modal open onClose={onClose} title={note ? 'Modifier la note' : kind === 'checklist' ? 'Nouvelle liste' : 'Nouvelle note'}>
			<form
				className="flex flex-col gap-3"
				onSubmit={(e) => {
					e.preventDefault();
					save.mutate();
				}}
			>
				<input className="input input-lg w-full font-semibold" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre" required autoFocus={!note} />
				<div role="tablist" className="tabs tabs-box tabs-sm w-fit">
					<button type="button" className={`tab gap-1 ${kind === 'note' ? 'tab-active' : ''}`} onClick={() => setKind('note')}>
						<StickyNote size={14} /> Texte
					</button>
					<button type="button" className={`tab gap-1 ${kind === 'checklist' ? 'tab-active' : ''}`} onClick={() => setKind('checklist')}>
						<ListChecks size={14} /> Liste
					</button>
				</div>
				{kind === 'note' ? (
					<textarea className="textarea w-full min-h-48" value={content} onChange={(e) => setContent(e.target.value)} placeholder="Écris ici…" />
				) : (
					<div className="flex flex-col gap-1.5">
						{items.map((i, idx) => (
							<div key={i.id} className="flex items-center gap-2">
								<input
									type="checkbox"
									className="checkbox checkbox-sm"
									checked={i.done}
									onChange={() => setItems((it) => it.map((x) => (x.id === i.id ? { ...x, done: !x.done } : x)))}
								/>
								<input
									className={`input input-sm input-ghost flex-1 ${i.done ? 'line-through opacity-60' : ''}`}
									value={i.text}
									onChange={(e) => setItems((it) => it.map((x, j) => (j === idx ? { ...x, text: e.target.value } : x)))}
								/>
								<button type="button" className="btn btn-ghost btn-xs btn-circle" onClick={() => setItems((it) => it.filter((x) => x.id !== i.id))} aria-label="Retirer">
									<X size={14} />
								</button>
							</div>
						))}
						<div className="join w-full mt-1">
							<input
								className="input join-item flex-1"
								value={newItem}
								onChange={(e) => setNewItem(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === 'Enter') {
										e.preventDefault();
										addItem();
									}
								}}
								placeholder="Ajouter un élément…"
							/>
							<button type="button" className="btn join-item" onClick={addItem} aria-label="Ajouter">
								<Plus size={16} />
							</button>
						</div>
						{items.some((i) => i.done) && (
							<button type="button" className="btn btn-ghost btn-xs self-start" onClick={() => setItems((it) => it.filter((i) => !i.done))}>
								Retirer les éléments cochés
							</button>
						)}
					</div>
				)}
				<ColorPicker value={color} onChange={setColor} colors={NOTE_COLORS.map((c) => c || '')} />
				<label className="label cursor-pointer gap-3">
					<input type="checkbox" className="toggle toggle-sm" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
					<span className="text-base-content flex items-center gap-1">
						{pinned ? <Pin size={14} /> : <PinOff size={14} />} Épingler sur l'accueil
					</span>
				</label>
				<div className="flex gap-2 mt-2">
					{note && (
						<>
							<button type="button" className="btn btn-error btn-soft" onClick={() => ask('Supprimer cette note ?', () => remove.mutate())} aria-label="Supprimer">
								<Trash2 size={16} />
							</button>
							<button type="button" className="btn btn-soft" onClick={() => archive.mutate()} aria-label="Archiver">
								{note.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
							</button>
						</>
					)}
					<button className="btn btn-primary flex-1" disabled={save.isPending}>
						{save.isPending && <span className="loading loading-spinner loading-sm" />} Enregistrer
					</button>
				</div>
			</form>
		</Modal>
	);
}
