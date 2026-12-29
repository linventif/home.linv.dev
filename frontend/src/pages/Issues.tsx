import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Camera, MessageCircle } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { PhotoPicker } from '../components/PhotoPicker';
import { uploadIssuePhotos } from '../lib/image';
import { errorMessage } from '../lib/api';
import { useToast } from '../components/toast';
import { get, post } from '../lib/api';
import { ISSUE_CATEGORIES, STATUSES, ago } from '../lib/format';
import { useAction, useMe, useMembers } from '../lib/hooks';
import type { Issue } from '../lib/types';
import { Avatar, Empty, ErrorBox, Fab, Field, Loading, Modal, More, PageHeader } from '../components/ui';

/** Shortcuts for the most common ones. */
const PRESETS: { title: string; category: string; location?: string }[] = [
	{ title: 'Ampoule grillée', category: 'breakdown' },
	{ title: 'Ça fuit', category: 'breakdown' },
	{ title: 'Vaisselle qui traîne', category: 'kitchen', location: 'Cuisine' },
	{ title: 'Poubelles à sortir', category: 'cleaning' },
];

export default function Issues() {
	const me = useMe().data!;
	const [params, setParams] = useSearchParams();
	const [status, setStatus] = useState<'open' | 'resolved'>('open');
	const issues = useQuery({ queryKey: ['issues', status, me.id], queryFn: () => get<Issue[]>(`/issues?status=${status}`) });
	const [creating, setCreating] = useState(false);

	// Raccourci de l'appli installée : /issues?new=1
	useEffect(() => {
		if (params.get('new')) {
			setCreating(true);
			setParams({}, { replace: true });
		}
	}, [params, setParams]);

	return (
		<>
			<PageHeader title="Soucis" subtitle="Ce qui est cassé ou à régler à la maison" />
			<div role="tablist" className="tabs tabs-box mb-4 w-fit">
				<button role="tab" className={`tab ${status === 'open' ? 'tab-active' : ''}`} onClick={() => setStatus('open')}>
					À faire
				</button>
				<button role="tab" className={`tab ${status === 'resolved' ? 'tab-active' : ''}`} onClick={() => setStatus('resolved')}>
					Réglés
				</button>
			</div>
			{issues.isPending && <Loading />}
			{issues.isError && <ErrorBox error={issues.error} retry={() => issues.refetch()} />}
			{issues.data?.length === 0 && (
				<Empty icon={status === 'open' ? '✨' : '📭'} title={status === 'open' ? 'Aucun souci, tout va bien !' : 'Rien de réglé pour l’instant'} />
			)}
			<ul className="flex flex-col gap-2">
				{issues.data?.map((i) => (
					<li key={i.id}>
						<IssueRow issue={i} />
					</li>
				))}
			</ul>
			<Fab onClick={() => setCreating(true)} label="Signaler un souci" />
			{creating && <IssueFormModal onClose={() => setCreating(false)} />}
		</>
	);
}

export function IssueRow({ issue: i }: { issue: Issue }) {
	const cat = ISSUE_CATEGORIES[i.category] ?? ISSUE_CATEGORIES.other!;
	return (
		<Link to={`/issues/${i.id}`} className="flex items-center gap-3 rounded-box bg-base-100 border border-base-300 p-3 hover:border-primary transition">
			{i.cover_photo ? (
				<img src={`/api/issues/photos/${i.cover_photo}`} alt="" loading="lazy" className="w-10 h-10 rounded-xl object-cover shrink-0" />
			) : (
				<div className="text-2xl w-10 h-10 grid place-items-center rounded-xl bg-base-200 shrink-0">{cat.emoji}</div>
			)}
			<div className="min-w-0 flex-1">
				<div className="font-medium leading-tight break-words">{i.title}</div>
				<div className="text-xs text-base-content/60 mt-0.5">
					{i.reported_by_name ?? '?'} · {ago(i.created_at)}
					{i.location && ` · ${i.location}`}
					{i.status === 'resolved' && i.resolved_by_name && ` · réglé par ${i.resolved_by_name}`}
				</div>
			</div>
			<div className="flex flex-col items-end gap-1 shrink-0">
				<div className="flex items-center gap-1.5 whitespace-nowrap">
					{i.priority === 'high' && i.status !== 'resolved' && <span className="badge badge-error badge-sm">Urgent</span>}
					<span className={`badge badge-sm badge-soft ${STATUSES[i.status]!.badge}`}>{STATUSES[i.status]!.label}</span>
				</div>
				<div className="flex items-center gap-1 text-xs text-base-content/60">
					{i.photo_count > 0 && (
						<span className="flex items-center gap-0.5">
							<Camera size={12} /> {i.photo_count}
						</span>
					)}
					{i.comment_count > 0 && (
						<span className="flex items-center gap-0.5">
							<MessageCircle size={12} /> {i.comment_count}
						</span>
					)}
					{i.assigned_to_name && <Avatar userId={i.assigned_to} name={i.assigned_to_name} size="xs" />}
				</div>
			</div>
		</Link>
	);
}

export function IssueFormModal({ onClose }: { onClose: () => void }) {
	const me = useMe().data!;
	const members = useMembers();
	const [title, setTitle] = useState('');
	const [category, setCategory] = useState('other');
	const [location, setLocation] = useState('');
	const [description, setDescription] = useState('');
	const [urgent, setUrgent] = useState(false);
	const [assigned, setAssigned] = useState('');
	const [photos, setPhotos] = useState<File[]>([]);
	const qc = useQueryClient();
	const toast = useToast();

	const create = useAction(
		async () => {
			const issue = await post<{ id: string }>('/issues', { title, category, location, description, priority: urgent ? 'high' : 'normal', assigned_to: assigned || null });
			if (photos.length) {
				try {
					await uploadIssuePhotos(issue.id, photos);
				} catch (e) {
					toast(`Souci signalé, mais la photo n’est pas partie : ${errorMessage(e)}`, 'error');
				}
			}
			return issue;
		},
		{
			invalidate: [['issues'], ['dashboard'], ['activity']],
			success: 'C’est signalé, merci !',
			onSuccess: () => {
				qc.invalidateQueries({ queryKey: ['issues'] });
				onClose();
			},
		},
	);

	return (
		<Modal open onClose={onClose} title="Signaler un souci">
			<form
				className="flex flex-col gap-1"
				onSubmit={(e) => {
					e.preventDefault();
					create.mutate();
				}}
			>
				<div className="rounded-box border-2 border-dashed border-primary/40 bg-primary/5 p-4">
					{photos.length === 0 && (
						<p className="flex items-center gap-3 mb-3 text-base font-semibold">
							<Camera size={26} className="shrink-0 text-primary" aria-hidden="true" /> Une photo, si tu peux
						</p>
					)}
					<PhotoPicker files={photos} onChange={setPhotos} />
				</div>
				<Field label="C’est quoi le souci ?">
					<input className="input input-lg w-full" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Le robinet de la cuisine fuit" />
				</Field>
				{!title && (
					<div className="flex flex-wrap gap-2 mt-1">
						{PRESETS.map((p) => (
							<button
								key={p.title}
								type="button"
								className="btn btn-sm rounded-full"
								onClick={() => {
									setTitle(p.title);
									setCategory(p.category);
									setLocation(p.location ?? '');
								}}
							>
								{ISSUE_CATEGORIES[p.category]?.emoji} {p.title}
							</button>
						))}
					</div>
				)}
				<label className="flex items-center gap-3 cursor-pointer min-h-12 mt-2">
					<input type="checkbox" className="checkbox checkbox-error" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
					<span className="text-base">C’est urgent</span>
				</label>
				<More>
					<div className="grid grid-cols-2 gap-3">
						<Field label="Où ?">
							<input className="input w-full" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Cuisine, garage…" />
						</Field>
						<Field label="Quel genre ?">
							<select className="select w-full" value={category} onChange={(e) => setCategory(e.target.value)}>
								{Object.entries(ISSUE_CATEGORIES).map(([k, v]) => (
									<option key={k} value={k}>
										{v.emoji} {v.label}
									</option>
								))}
							</select>
						</Field>
					</div>
					<Field label="Qui peut s’en occuper ?">
						<select className="select w-full" value={assigned} onChange={(e) => setAssigned(e.target.value)}>
							<option value="">Personne en particulier</option>
							{members.data?.map((m) => (
								<option key={m.id} value={m.id}>
									{m.id === me.id ? 'Moi' : m.name}
								</option>
							))}
						</select>
					</Field>
					<Field label="Détails">
						<textarea className="textarea w-full" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
					</Field>
				</More>
				<button className="btn btn-primary btn-lg mt-4" disabled={create.isPending}>
					{create.isPending && <span className="loading loading-spinner loading-sm" />} {create.isPending && photos.length ? 'Envoi des photos…' : 'Signaler'}
				</button>
			</form>
		</Modal>
	);
}
