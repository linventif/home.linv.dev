import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, EyeOff, ExternalLink, Fingerprint, KeyRound, Lock, Pencil, Pin, Search, Trash2, Users } from 'lucide-react';
import { useConfirm } from '../components/confirm';
import { del, errorMessage, get, patch, post } from '../lib/api';
import { ago } from '../lib/format';
import { useMe } from '../lib/hooks';
import type { VaultEntry } from '../lib/types';
import { useToast } from '../components/toast';
import { useVerified, type WithVerify } from '../components/verified';
import { Thing, type ThingName } from '../components/Thing';
import { Choice, Empty, ErrorBox, Fab, Field, Loading, Modal, More, PageHeader } from '../components/ui';

const KEY = ['vault'];

const KINDS: Record<VaultEntry['kind'], { label: string; art: ThingName; example: string; userLabel: string; secretLabel: string }> = {
	password: { label: 'Mot de passe', art: 'key', example: 'Netflix, impôts…', userLabel: 'Identifiant ou e-mail', secretLabel: 'Mot de passe' },
	code: { label: 'Code', art: 'keypad', example: 'Portail, alarme…', userLabel: 'Pour quoi ?', secretLabel: 'Code' },
	wifi: { label: 'Wifi', art: 'wifi', example: 'Wifi de la maison', userLabel: 'Nom du réseau', secretLabel: 'Mot de passe du wifi' },
	link: { label: 'Lien', art: 'globe', example: 'Site de l’école…', userLabel: 'Identifiant', secretLabel: 'Mot de passe' },
	note: { label: 'Note', art: 'note', example: 'Numéro du plombier…', userLabel: 'Sous-titre', secretLabel: 'Contenu caché' },
};

export default function Vault() {
	const me = useMe().data!;
	const entries = useQuery({ queryKey: KEY, queryFn: () => get<VaultEntry[]>('/vault') });
	const [search, setSearch] = useState('');
	const [kind, setKind] = useState<string | null>(null);
	const [editing, setEditing] = useState<VaultEntry | 'new' | null>(null);
	const { verified: withVerify, dialog } = useVerified();

	const list = useMemo(() => {
		const q = search.trim().toLowerCase();
		return (entries.data ?? []).filter(
			(e) =>
				(!kind || e.kind === kind) &&
				(!q || [e.title, e.username, e.url, e.notes].some((v) => v?.toLowerCase().includes(q))),
		);
	}, [entries.data, kind, search]);

	return (
		<>
			<PageHeader title="Codes" subtitle="Wifi, portail, comptes partagés" />
			<label className="input w-full mb-3">
				<Search size={16} className="opacity-50" />
				<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Chercher…" type="search" />
			</label>
			<div className="strip mb-3">
				<button className={`btn btn-sm rounded-full ${kind === null ? 'btn-primary' : ''}`} onClick={() => setKind(null)}>
					Tout
				</button>
				{Object.entries(KINDS).map(([k, v]) => (
					<button key={k} className={`btn btn-sm rounded-full whitespace-nowrap pl-2 ${kind === k ? 'btn-primary' : ''}`} onClick={() => setKind(kind === k ? null : k)}>
						<Thing name={v.art} size={24} /> {v.label}
					</button>
				))}
			</div>

			{entries.isPending && <Loading />}
			{entries.isError && <ErrorBox error={entries.error} retry={() => entries.refetch()} />}
			{entries.data?.length === 0 && (
				<Empty art="key" title="Aucun code pour l’instant">
					<p className="text-sm">Wifi, code du portail, compte Netflix commun, liens utiles…</p>
				</Empty>
			)}
			<div className="grid gap-4 sm:grid-cols-2 deal">
				{list.map((e) => (
					<EntryCard key={e.id} entry={e} withVerify={withVerify} onEdit={() => setEditing(e)} isFamily={me.group === 'family'} />
				))}
			</div>

			<Fab onClick={() => setEditing('new')} label="Ajouter un code" />
			{editing && <EntryModal entry={editing === 'new' ? null : editing} withVerify={withVerify} onClose={() => setEditing(null)} />}
			{dialog}
		</>
	);
}

function EntryCard({ entry: e, withVerify, onEdit, isFamily }: { entry: VaultEntry; withVerify: WithVerify; onEdit: () => void; isFamily: boolean }) {
	const toast = useToast();
	const [secret, setSecret] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const timer = useRef<number | undefined>(undefined);
	const k = KINDS[e.kind];

	// Un secret affiché se masque tout seul.
	useEffect(() => () => window.clearTimeout(timer.current), []);
	const show = (v: string) => {
		setSecret(v);
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(() => setSecret(null), 30_000);
	};

	const fetchSecret = async (): Promise<string | null> => {
		setBusy(true);
		try {
			const r = await withVerify(() => get<{ secret: string }>(`/vault/${e.id}/secret`));
			return r.secret;
		} catch (err) {
			toast(errorMessage(err), 'error');
			return null;
		} finally {
			setBusy(false);
		}
	};

	const reveal = async () => {
		if (secret) return setSecret(null);
		const v = await fetchSecret();
		if (v != null) show(v);
	};
	const copy = async () => {
		const v = secret ?? (await fetchSecret());
		if (v == null) return;
		try {
			await navigator.clipboard.writeText(v);
			toast('Copié. Pense à ne pas le coller n’importe où');
		} catch {
			show(v);
			toast('Copie impossible : le secret est affiché', 'info');
		}
	};

	return (
		<div className="paper">
			<div className="card-body p-4 gap-2.5">
				<div className="flex items-start gap-3">
					<div className="size-14 grid place-items-center rounded-2xl bg-[#f6e3c5] shrink-0"><Thing name={k.art} size={38} /></div>
					<div className="min-w-0 flex-1">
						<div className="text-xl leading-tight font-bold flex items-center gap-1.5 flex-wrap">
							{e.title}
							{e.protected && e.has_secret && <Lock size={16} className="text-secondary" aria-label="Protégé par empreinte" />}
							{e.pinned && <Pin size={16} className="opacity-50" />}
							{isFamily && e.audience === 'all' && (
								<span className="badge badge-xs badge-ghost gap-1" title="Visible aussi par l’entourage">
									<Users size={10} /> entourage
								</span>
							)}
						</div>
						{e.username && <div className="text-sm text-base-content/70 break-all">{e.username}</div>}
						{e.url && (
							<a href={e.url} target="_blank" rel="noopener noreferrer" className="link link-primary text-sm break-all inline-flex items-center gap-1">
								{e.url.replace(/^https?:\/\//, '').slice(0, 60)} <ExternalLink size={12} />
							</a>
						)}
					</div>
					<button className="btn btn-ghost btn-sm btn-circle -mr-1.5 -mt-1" onClick={onEdit} aria-label="Modifier">
						<Pencil size={18} />
					</button>
				</div>
				{e.has_secret && (
					<div className={`keypad ${secret ? 'open' : ''}`}>
						<code className="flex-1 min-w-0 break-all">{secret ?? '••••••••••'}</code>
						<button className="btn btn-ghost btn-sm btn-circle" onClick={reveal} disabled={busy} aria-label={secret ? 'Masquer' : 'Afficher'}>
							{busy ? <span className="loading loading-spinner loading-xs" /> : secret ? <EyeOff size={22} /> : e.protected ? <Fingerprint size={22} /> : <Eye size={22} />}
						</button>
						<button className="btn btn-ghost btn-sm btn-circle" onClick={copy} disabled={busy} aria-label="Copier">
							<Copy size={20} />
						</button>
					</div>
				)}
				{e.notes && <p className="text-sm text-base-content/70 whitespace-pre-wrap">{e.notes}</p>}
				<div className="text-xs text-base-content/65">
					{e.updated_by_name} · {ago(e.updated_at)}
				</div>
			</div>
		</div>
	);
}

function EntryModal({ entry, withVerify, onClose }: { entry: VaultEntry | null; withVerify: WithVerify; onClose: () => void }) {
	const ask = useConfirm();
	const qc = useQueryClient();
	const toast = useToast();
	const me = useMe().data!;
	const [kind, setKind] = useState<VaultEntry['kind']>(entry?.kind ?? 'password');
	const [title, setTitle] = useState(entry?.title ?? '');
	const [url, setUrl] = useState(entry?.url ?? '');
	const [username, setUsername] = useState(entry?.username ?? '');
	const [secret, setSecret] = useState('');
	const [showSecret, setShowSecret] = useState(false);
	const [notes, setNotes] = useState(entry?.notes ?? '');
	const [protectedFlag, setProtected] = useState(entry?.protected ?? true);
	const [touchedProtected, setTouchedProtected] = useState(!!entry);
	const [audience, setAudience] = useState<VaultEntry['audience']>(entry?.audience ?? 'family');
	const [pinned, setPinned] = useState(entry?.pinned ?? false);
	const [busy, setBusy] = useState(false);
	const k = KINDS[kind];

	const changeKind = (v: VaultEntry['kind']) => {
		setKind(v);
		// Par défaut : fort pour mots de passe, codes et wifi ; pas pour liens et notes.
		if (!touchedProtected) setProtected(!(v === 'link' || v === 'note'));
	};

	const run = async (fn: () => Promise<unknown>, msg: string) => {
		setBusy(true);
		try {
			await withVerify(fn);
			await qc.invalidateQueries({ queryKey: KEY });
			toast(msg);
			onClose();
		} catch (e) {
			toast(errorMessage(e), 'error');
		} finally {
			setBusy(false);
		}
	};

	const save = () => {
		const body: Record<string, unknown> = { kind, title, url, username, notes, protected: protectedFlag, pinned };
		if (me.group === 'family') body.audience = audience;
		if (secret || !entry) body.secret = secret;
		return run(() => (entry ? patch(`/vault/${entry.id}`, body) : post('/vault', body)), entry ? 'Enregistré' : 'Ajouté');
	};

	const urlField = (
		<Field label={kind === 'link' ? 'Lien' : 'Site'}>
			<input className="input w-full" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" required={kind === 'link'} />
		</Field>
	);
	const userField = (
		<Field label={k.userLabel}>
			<input className="input w-full" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
		</Field>
	);
	const secretField = (
		<Field label={k.secretLabel} hint={entry?.has_secret ? 'Laisse vide pour ne pas le changer' : undefined}>
			<label className="input w-full">
				<KeyRound size={16} className="opacity-50" />
				<input
					type={showSecret ? 'text' : 'password'}
					value={secret}
					onChange={(e) => setSecret(e.target.value)}
					autoComplete="new-password"
					placeholder={entry?.has_secret ? '••••••••' : ''}
				/>
				<button type="button" className="btn btn-ghost btn-xs btn-circle" onClick={() => setShowSecret((v) => !v)} aria-label={showSecret ? 'Masquer' : 'Afficher'}>
					{showSecret ? <EyeOff size={14} /> : <Eye size={14} />}
				</button>
			</label>
		</Field>
	);
	const notesField = (
		<Field label={kind === 'note' ? 'Ta note' : 'Précisions'}>
			<textarea className="textarea w-full" rows={kind === 'note' ? 4 : 2} value={notes} onChange={(e) => setNotes(e.target.value)} required={kind === 'note'} />
		</Field>
	);

	return (
		<Modal open onClose={onClose} title={entry ? 'Modifier' : 'Ajouter un code'}>
			<form
				className="flex flex-col gap-1"
				onSubmit={(e) => {
					e.preventDefault();
					save();
				}}
			>
				<Choice label="C’est quoi ?" options={Object.entries(KINDS).map(([value, v]) => ({ value: value as VaultEntry['kind'], label: v.label }))} value={kind} onChange={changeKind} required />
				<Field label="Son nom">
					<input className="input w-full" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={k.example} required />
				</Field>
				{kind === 'link' && urlField}
				{(kind === 'password' || kind === 'wifi') && userField}
				{kind !== 'link' && kind !== 'note' && secretField}
				{kind === 'note' && notesField}
				<More open={!!entry && (!!notes || pinned || audience === 'all' || (kind === 'password' && !!url))}>
					{kind === 'password' && urlField}
					{kind !== 'password' && kind !== 'wifi' && userField}
					{(kind === 'link' || kind === 'note') && secretField}
					{kind !== 'note' && notesField}
					<label className="flex items-center gap-3 cursor-pointer min-h-11">
						<input
							type="checkbox"
							className="toggle toggle-warning"
							checked={protectedFlag}
							onChange={(e) => {
								setProtected(e.target.checked);
								setTouchedProtected(true);
							}}
						/>
						<span>Demander l’empreinte pour l’afficher</span>
					</label>
					{me.group === 'family' && (
						<label className="flex items-center gap-3 cursor-pointer min-h-11">
							<input type="checkbox" className="toggle" checked={audience === 'all'} onChange={(e) => setAudience(e.target.checked ? 'all' : 'family')} />
							<span>Visible aussi par l’entourage</span>
						</label>
					)}
					<label className="flex items-center gap-3 cursor-pointer min-h-11">
						<input type="checkbox" className="toggle" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
						<span>Garder en haut de la liste</span>
					</label>
				</More>
				<div className="flex gap-2 mt-4">
					{entry && (
						<button
							type="button"
							className="btn btn-error btn-soft"
							disabled={busy}
							onClick={() => ask(`Supprimer « ${entry.title} » ?`, () => run(() => del(`/vault/${entry.id}`), 'Supprimé'))}
							aria-label="Supprimer"
						>
							<Trash2 size={16} />
						</button>
					)}
					<button className="btn btn-primary flex-1" disabled={busy}>
						{busy && <span className="loading loading-spinner loading-sm" />} Enregistrer
					</button>
				</div>
			</form>
		</Modal>
	);
}
