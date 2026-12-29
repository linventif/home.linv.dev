import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Camera, Check, Hand, MapPin, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { useRef } from 'react';
import { useConfirm } from '../components/confirm';
import { uploadIssuePhotos } from '../lib/image';
import { errorMessage } from '../lib/api';
import { useToast } from '../components/toast';
import { del, get, patch, post } from '../lib/api';
import { ISSUE_CATEGORIES, PRIORITIES, STATUSES, ago, dayTime } from '../lib/format';
import { useAction, useMe, useMembers } from '../lib/hooks';
import type { IssueDetail as Detail } from '../lib/types';
import { Avatar, ErrorBox, Loading } from '../components/ui';

const KEYS = [['issues'], ['issue'], ['dashboard'], ['activity']];

export default function IssueDetail() {
	const ask = useConfirm();
	const { id } = useParams();
	const nav = useNavigate();
	const me = useMe().data!;
	const members = useMembers();
	const issue = useQuery({ queryKey: ['issue', id], queryFn: () => get<Detail>(`/issues/${id}`) });
	const [comment, setComment] = useState('');
	const [viewing, setViewing] = useState<string | null>(null);
	const [uploading, setUploading] = useState(false);
	const fileInput = useRef<HTMLInputElement>(null);
	const toast = useToast();
	const addPhotos = async (files: File[]) => {
		if (!files.length || !id) return;
		setUploading(true);
		try {
			await uploadIssuePhotos(id, files);
			toast(files.length > 1 ? 'Photos ajoutées' : 'Photo ajoutée');
		} catch (e) {
			toast(errorMessage(e), 'error');
		} finally {
			setUploading(false);
			issue.refetch();
		}
	};
	const removePhoto = useAction((pid: string) => del(`/issues/photos/${pid}`), { invalidate: [['issue', id], ['issues']], success: 'Photo supprimée' });

	const update = useAction((body: Record<string, unknown>) => patch(`/issues/${id}`, body), { invalidate: KEYS });
	const addComment = useAction(() => post(`/issues/${id}/comments`, { body: comment }), {
		invalidate: [['issue', id], ['issues']],
		onSuccess: () => setComment(''),
	});
	const remove = useAction(() => del(`/issues/${id}`), { invalidate: KEYS, success: 'Souci supprimé', onSuccess: () => nav('/issues') });

	if (issue.isPending) return <Loading />;
	if (issue.isError) return <ErrorBox error={issue.error} />;
	const i = issue.data;
	const cat = ISSUE_CATEGORIES[i.category] ?? ISSUE_CATEGORIES.other!;
	const canDelete = i.reported_by === me.id || me.role === 'admin';

	return (
		<div className="flex flex-col gap-4">
			<div className="flex justify-between">
				<Link to="/issues" className="btn btn-ghost btn-sm">
					<ArrowLeft size={16} /> Soucis
				</Link>
				{canDelete && (
					<button className="btn btn-ghost btn-sm text-error" onClick={() => ask(`Supprimer « ${i.title} » ?`, () => remove.mutate())}>
						<Trash2 size={16} />
					</button>
				)}
			</div>

			<div className="card bg-base-100 border border-base-300">
				<div className="card-body p-5 gap-3">
					<div className="flex items-start gap-3">
						<div className="text-3xl">{cat.emoji}</div>
						<div className="min-w-0 flex-1">
							<h1 className="text-xl font-bold break-words">{i.title}</h1>
							<div className="text-sm text-base-content/60">
								Signalé par {i.reported_by_name ?? '?'} · {dayTime(i.created_at)}
							</div>
						</div>
					</div>
					<div className="flex flex-wrap gap-2">
						<span className={`badge badge-soft ${STATUSES[i.status]!.badge}`}>{STATUSES[i.status]!.label}</span>
						<span className={`badge badge-soft ${PRIORITIES[i.priority]!.badge}`}>{PRIORITIES[i.priority]!.label}</span>
						<span className="badge badge-ghost">{cat.label}</span>
						{i.location && (
							<span className="badge badge-ghost gap-1">
								<MapPin size={12} /> {i.location}
							</span>
						)}
					</div>
					{i.description && <p className="whitespace-pre-wrap">{i.description}</p>}
					{i.photos.length > 0 && (
						<div className="grid grid-cols-3 gap-2">
							{i.photos.map((p) => (
								<button key={p.id} onClick={() => setViewing(p.id)} className="aspect-square">
									<img src={`/api/issues/photos/${p.id}`} alt={`Photo de ${p.user_name ?? '?'}`} loading="lazy" className="w-full h-full object-cover rounded-lg" />
								</button>
							))}
						</div>
					)}
					<input
						ref={fileInput}
						type="file"
						accept="image/*"
						multiple
						className="hidden"
						onChange={(e) => {
							addPhotos(Array.from(e.target.files ?? []));
							e.target.value = '';
						}}
					/>
					{i.status === 'resolved' && i.resolved_by_name && (
						<p className="text-sm text-success">
							✅ Réglé par {i.resolved_by_name} {i.resolved_at && ago(i.resolved_at)}
						</p>
					)}

					<div className="flex flex-wrap gap-2 mt-1">
						{i.status === 'open' && (
							<button className="btn btn-sm btn-info btn-soft" onClick={() => update.mutate({ status: 'in_progress', assigned_to: me.id })}>
								<Hand size={16} /> Je m'en occupe
							</button>
						)}
						{i.status !== 'resolved' ? (
							<button className="btn btn-sm btn-success" onClick={() => update.mutate({ status: 'resolved' })}>
								<Check size={16} /> C'est réglé
							</button>
						) : (
							<button className="btn btn-sm" onClick={() => update.mutate({ status: 'open' })}>
								<RotateCcw size={16} /> Rouvrir
							</button>
						)}
						<button className="btn btn-sm" onClick={() => fileInput.current?.click()} disabled={uploading}>
							{uploading ? <span className="loading loading-spinner loading-sm" /> : <Camera size={16} />} Photo
						</button>
						<select
							className="select select-sm w-auto"
							value={i.assigned_to ?? ''}
							onChange={(e) => update.mutate({ assigned_to: e.target.value })}
							aria-label="Assigné à"
						>
							<option value="">Personne assignée</option>
							{members.data?.map((m) => (
								<option key={m.id} value={m.id}>
									Pour {m.id === me.id ? 'moi' : m.name}
								</option>
							))}
						</select>
					</div>
				</div>
			</div>

			{viewing && (
				<div className="fixed inset-0 z-50 bg-black/90 flex flex-col" onClick={() => setViewing(null)}>
					<div className="flex justify-end gap-2 p-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
						{(() => {
							const p = i.photos.find((x) => x.id === viewing);
							const canDelete = p && (p.user_id === me.id || i.reported_by === me.id || me.role === 'admin');
							return (
								canDelete && (
									<button
										className="btn btn-sm btn-error"
										onClick={(e) => {
											e.stopPropagation();
											ask('Supprimer cette photo ?', () => {
												removePhoto.mutate(viewing);
												setViewing(null);
											});
										}}
									>
										<Trash2 size={14} /> Supprimer
									</button>
								)
							);
						})()}
						<button className="btn btn-sm btn-circle" aria-label="Fermer">
							<X size={16} />
						</button>
					</div>
					<img src={`/api/issues/photos/${viewing}`} alt="" className="flex-1 min-h-0 object-contain" />
				</div>
			)}

			<h2 className="font-semibold">Commentaires</h2>
			<ul className="flex flex-col gap-3">
				{i.comments.length === 0 && <li className="text-sm text-base-content/50">Pas encore de commentaire.</li>}
				{i.comments.map((c) => (
					<li key={c.id} className={`chat ${c.user_id === me.id ? 'chat-end' : 'chat-start'}`}>
						<div className="chat-image">
							<Avatar userId={c.user_id} name={c.user_name} color={c.user_color} />
						</div>
						<div className="chat-header text-xs opacity-70">
							{c.user_name} · {ago(c.created_at)}
						</div>
						<div className={`chat-bubble whitespace-pre-wrap ${c.user_id === me.id ? 'chat-bubble-primary' : ''}`}>{c.body}</div>
					</li>
				))}
			</ul>
			<form
				className="join w-full"
				onSubmit={(e) => {
					e.preventDefault();
					if (comment.trim()) addComment.mutate();
				}}
			>
				<input className="input join-item flex-1" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Ajouter un commentaire…" />
				<button className="btn btn-primary join-item" disabled={addComment.isPending || !comment.trim()} aria-label="Envoyer">
					<Send size={16} />
				</button>
			</form>
		</div>
	);
}
