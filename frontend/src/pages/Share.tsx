import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, ClipboardPaste, Copy, Download, FileText, Pin, PinOff, Send, Trash2, X } from 'lucide-react';
import { del, errorMessage, get, patch, post } from '../lib/api';
import { ago, fileSize } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import type { Clip } from '../lib/types';
import { useToast } from '../components/toast';
import { Avatar, Empty, ErrorBox, Loading, PageHeader } from '../components/ui';

const KEY = ['clips'];
const MAX_SIDE = 2560;

/** Réduit les grosses photos (téléphone) avant l'envoi ; renvoie le fichier d'origine si ce n'est pas utile. */
async function shrinkImage(file: File): Promise<File> {
	if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.5 * 1024 * 1024) return file;
	try {
		const bmp = await createImageBitmap(file);
		const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(bmp.width * scale);
		canvas.height = Math.round(bmp.height * scale);
		canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
		const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
		if (!blob || blob.size >= file.size) return file;
		return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
	} catch {
		return file;
	}
}

async function uploadFile(file: File, caption: string) {
	const form = new FormData();
	if (caption.trim()) form.append('text', caption.trim());
	form.append('file', await shrinkImage(file));
	const res = await fetch('/api/clips/upload', { method: 'POST', body: form, credentials: 'same-origin' });
	if (!res.ok) {
		const data = await res.json().catch(() => null);
		throw new Error(data?.error ?? (res.status === 413 ? 'Fichier trop gros (25 Mo max)' : `Erreur ${res.status}`));
	}
}

const URL_RE = /(https?:\/\/[^\s]+)/g;

function Linkified({ text }: { text: string }) {
	const parts = text.split(URL_RE);
	return (
		<>
			{parts.map((p, i) =>
				i % 2 === 1 ? (
					<a key={i} href={p} target="_blank" rel="noopener noreferrer" className="link link-primary break-all">
						{p}
					</a>
				) : (
					<span key={i}>{p}</span>
				),
			)}
		</>
	);
}

export default function Share() {
	const qc = useQueryClient();
	const toast = useToast();
	const clips = useQuery({ queryKey: KEY, queryFn: () => get<Clip[]>('/clips'), refetchInterval: 15_000 });
	const [text, setText] = useState('');
	const [uploading, setUploading] = useState(0);
	const [viewing, setViewing] = useState<Clip | null>(null);
	const fileInput = useRef<HTMLInputElement>(null);

	const sendText = useAction(() => post('/clips', { text }), { invalidate: [KEY], onSuccess: () => setText('') });

	const sendFiles = async (files: File[]) => {
		if (files.length === 0) return;
		setUploading((n) => n + files.length);
		const caption = text;
		for (const f of files) {
			try {
				await uploadFile(f, files.length === 1 ? caption : '');
			} catch (e) {
				toast(`${f.name} : ${errorMessage(e)}`, 'error');
			} finally {
				setUploading((n) => n - 1);
			}
		}
		if (files.length === 1) setText('');
		qc.invalidateQueries({ queryKey: KEY });
		toast(files.length > 1 ? `${files.length} fichiers partagés` : 'Partagé');
	};

	// Ctrl+V / coller depuis le presse-papier : images et fichiers partent directement.
	useEffect(() => {
		const onPaste = (e: ClipboardEvent) => {
			const files = Array.from(e.clipboardData?.files ?? []);
			if (files.length > 0) {
				e.preventDefault();
				sendFiles(files);
			}
		};
		window.addEventListener('paste', onPaste);
		return () => window.removeEventListener('paste', onPaste);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [text]);

	const pasteFromClipboard = async () => {
		try {
			if (navigator.clipboard.read) {
				const items = await navigator.clipboard.read();
				const files: File[] = [];
				for (const it of items) {
					const type = it.types.find((t) => t.startsWith('image/'));
					if (type) files.push(new File([await it.getType(type)], `capture.${type.split('/')[1]}`, { type }));
				}
				if (files.length) return sendFiles(files);
			}
			const t = await navigator.clipboard.readText();
			if (t) setText((v) => (v ? `${v}\n${t}` : t));
			else toast('Le presse-papier est vide', 'info');
		} catch {
			toast("Accès au presse-papier refusé : appuie longuement dans le champ puis « Coller »", 'info');
		}
	};

	return (
		<>
			<PageHeader title="Partage rapide" subtitle="Photos et textes à se passer — effacés après 30 jours, sauf s'ils sont épinglés" />
			<p className="text-sm text-base-content/60 -mt-2 mb-3">
				Pour un mot de passe, un code ou un lien à garder, utilise plutôt le{' '}
				<Link to="/vault" className="link link-primary">
					Coffre
				</Link>
				.
			</p>

			<form
				className="card bg-base-100 border border-base-300 mb-4"
				onSubmit={(e) => {
					e.preventDefault();
					if (text.trim()) sendText.mutate();
				}}
			>
				<div className="card-body p-3 gap-2">
					<textarea
						className="textarea w-full min-h-20"
						value={text}
						onChange={(e) => setText(e.target.value)}
						placeholder="Colle un texte, un lien, un code wifi… (ou une image avec Ctrl+V)"
					/>
					<div className="flex gap-2 flex-wrap">
						<input
							ref={fileInput}
							type="file"
							accept="image/*"
							multiple
							className="hidden"
							onChange={(e) => {
								sendFiles(Array.from(e.target.files ?? []));
								e.target.value = '';
							}}
						/>
						<button type="button" className="btn btn-sm" onClick={() => fileInput.current?.click()} disabled={uploading > 0}>
							{uploading > 0 ? <span className="loading loading-spinner loading-sm" /> : <Camera size={16} />} Photo
						</button>
						<button type="button" className="btn btn-sm" onClick={pasteFromClipboard}>
							<ClipboardPaste size={16} /> Coller
						</button>
						<button className="btn btn-sm btn-primary ml-auto" disabled={!text.trim() || sendText.isPending}>
							<Send size={16} /> Partager
						</button>
					</div>
					{uploading > 0 && <p className="text-xs text-base-content/60">Envoi de {uploading} fichier(s)…</p>}
				</div>
			</form>

			{clips.isPending && <Loading />}
			{clips.isError && <ErrorBox error={clips.error} retry={() => clips.refetch()} />}
			{clips.data?.length === 0 && <Empty icon="📋" title="Rien de partagé pour l'instant" />}
			<div className="columns-1 sm:columns-2 gap-3 [&>*]:mb-3">
				{clips.data?.map((c) => <ClipCard key={c.id} clip={c} onView={() => setViewing(c)} />)}
			</div>

			{viewing && (
				<div className="fixed inset-0 z-50 bg-black/90 flex flex-col" onClick={() => setViewing(null)}>
					<div className="flex justify-end gap-2 p-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
						<a
							href={`/api/clips/${viewing.id}/file`}
							download={viewing.file_name ?? undefined}
							className="btn btn-sm btn-circle"
							onClick={(e) => e.stopPropagation()}
							aria-label="Télécharger"
						>
							<Download size={16} />
						</a>
						<button className="btn btn-sm btn-circle" aria-label="Fermer">
							<X size={16} />
						</button>
					</div>
					<img src={`/api/clips/${viewing.id}/file`} alt={viewing.text ?? viewing.file_name ?? ''} className="flex-1 min-h-0 object-contain" />
					{viewing.text && <p className="text-white text-center p-4">{viewing.text}</p>}
				</div>
			)}
		</>
	);
}

const INLINE = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

function ClipCard({ clip: c, onView }: { clip: Clip; onView: () => void }) {
	const me = useMe().data!;
	const toast = useToast();
	const pin = useAction(() => patch(`/clips/${c.id}`, { pinned: !c.pinned }), { invalidate: [KEY] });
	const remove = useAction(() => del(`/clips/${c.id}`), { invalidate: [KEY], success: 'Supprimé' });
	const canDelete = c.created_by === me.id || me.role === 'admin';
	const isImage = c.kind === 'file' && INLINE.includes(c.mime ?? '');

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(c.text ?? '');
			toast('Copié 📋');
		} catch {
			toast('Copie impossible', 'error');
		}
	};

	return (
		<div className="card bg-base-100 border border-base-300 break-inside-avoid overflow-hidden">
			{isImage && (
				<button onClick={onView} className="block bg-base-200">
					<img src={`/api/clips/${c.id}/file`} alt={c.text ?? c.file_name ?? 'photo'} loading="lazy" className="w-full max-h-96 object-cover" />
				</button>
			)}
			<div className="card-body p-3 gap-2">
				{c.kind === 'file' && !isImage && (
					<a href={`/api/clips/${c.id}/file`} className="flex items-center gap-2 link link-hover" download={c.file_name ?? undefined}>
						<FileText size={20} /> {c.file_name} <span className="text-xs text-base-content/50">{fileSize(c.size)}</span>
					</a>
				)}
				{c.text && (
					<p className={`whitespace-pre-wrap break-words ${c.kind === 'text' ? 'font-mono text-sm' : 'text-sm'}`}>
						<Linkified text={c.text} />
					</p>
				)}
				<div className="flex items-center gap-1.5">
					<Avatar name={c.created_by_name} color={c.created_by_color} size="xs" />
					<span className="text-xs text-base-content/60 flex-1 min-w-0 truncate">
						{c.created_by_name} · {ago(c.created_at)}
					</span>
					{c.kind === 'text' && (
						<button className="btn btn-xs btn-primary btn-soft" onClick={copy}>
							<Copy size={13} /> Copier
						</button>
					)}
					{isImage && (
						<a href={`/api/clips/${c.id}/file`} download={c.file_name ?? undefined} className="btn btn-xs btn-ghost btn-circle" aria-label="Télécharger">
							<Download size={14} />
						</a>
					)}
					<button className="btn btn-xs btn-ghost btn-circle" onClick={() => pin.mutate()} aria-label={c.pinned ? 'Désépingler' : 'Épingler'}>
						{c.pinned ? <PinOff size={14} /> : <Pin size={14} />}
					</button>
					{canDelete && (
						<button className="btn btn-xs btn-ghost btn-circle text-error" onClick={() => confirm('Supprimer ?') && remove.mutate()} aria-label="Supprimer">
							<Trash2 size={14} />
						</button>
					)}
				</div>
			</div>
		</div>
	);
}
