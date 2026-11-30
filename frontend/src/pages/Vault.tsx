import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, EyeOff, ExternalLink, Fingerprint, KeyRound, Lock, Pencil, Pin, Search, Trash2, Users } from 'lucide-react';
import { ApiError, del, errorMessage, get, patch, post } from '../lib/api';
import { ago } from '../lib/format';
import { useMe } from '../lib/hooks';
import { verifyWithPasskey } from '../lib/passkey';
import type { VaultEntry } from '../lib/types';
import { useToast } from '../components/toast';
import { Empty, ErrorBox, Fab, Field, Loading, Modal, PageHeader } from '../components/ui';

const KEY = ['vault'];

const KINDS: Record<VaultEntry['kind'], { label: string; emoji: string; userLabel: string; secretLabel: string }> = {
	password: { label: 'Mot de passe', emoji: '🔑', userLabel: 'Identifiant / e-mail', secretLabel: 'Mot de passe' },
	code: { label: 'Code', emoji: '🔢', userLabel: 'Pour quoi ? (portail, alarme…)', secretLabel: 'Code' },
	wifi: { label: 'Wifi', emoji: '📶', userLabel: 'Nom du réseau', secretLabel: 'Mot de passe wifi' },
	link: { label: 'Lien utile', emoji: '🔗', userLabel: 'Identifiant (facultatif)', secretLabel: 'Secret (facultatif)' },
	note: { label: 'Note', emoji: '📝', userLabel: 'Sous-titre (facultatif)', secretLabel: 'Contenu secret (facultatif)' },
};

/**
 * Exécute une action du coffre ; si le serveur demande une vérification (empreinte), la lance puis réessaie.
 * `askPassword` sert aux comptes sans passkey.
 */
function useVerified(askPassword: () => Promise<string | null>) {
	const me = useMe().data!;
	return async <T,>(fn: () => Promise<T>): Promise<T> => {
		try {
			return await fn();
		} catch (e) {
			if (!(e instanceof ApiError) || e.code !== 'verify_required') throw e;
			if (me.passkeys > 0) {
				await verifyWithPasskey();
			} else {
				const password = await askPassword();
				if (!password) throw new Error('Vérification annulée');
				await post('/auth/verify/password', { password });
			}
			return await fn();
		}
	};
}

export default function Vault() {
	const me = useMe().data!;
	const entries = useQuery({ queryKey: KEY, queryFn: () => get<VaultEntry[]>('/vault') });
	const [search, setSearch] = useState('');
	const [kind, setKind] = useState<string | null>(null);
	const [editing, setEditing] = useState<VaultEntry | 'new' | null>(null);
	const [pwPrompt, setPwPrompt] = useState<((v: string | null) => void) | null>(null);
	const askPassword = () => new Promise<string | null>((resolve) => setPwPrompt(() => resolve));
	const withVerify = useVerified(askPassword);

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
			<PageHeader title="Coffre" subtitle="Liens utiles, codes et mots de passe communs" />
			<div className="alert alert-soft text-sm mb-3">
				<Lock size={16} />
				<span>
					Les éléments <b>forts</b> 🔒 ne s'affichent qu'après ton empreinte (ou le code du téléphone). Tout est chiffré sur le serveur.
				</span>
			</div>
			<label className="input w-full mb-3">
				<Search size={16} className="opacity-50" />
				<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Chercher…" type="search" />
			</label>
			<div className="flex gap-1.5 overflow-x-auto pb-2 mb-3 -mx-4 px-4">
				<button className={`btn btn-xs rounded-full ${kind === null ? 'btn-primary' : ''}`} onClick={() => setKind(null)}>
					Tout
				</button>
				{Object.entries(KINDS).map(([k, v]) => (
					<button key={k} className={`btn btn-xs rounded-full whitespace-nowrap ${kind === k ? 'btn-primary' : ''}`} onClick={() => setKind(kind === k ? null : k)}>
						{v.emoji} {v.label}
					</button>
				))}
			</div>

			{entries.isPending && <Loading />}
			{entries.isError && <ErrorBox error={entries.error} retry={() => entries.refetch()} />}
			{entries.data?.length === 0 && (
				<Empty icon="🗝️" title="Le coffre est vide">
					<p className="text-sm">Wifi, code du portail, compte Netflix commun, liens utiles…</p>
				</Empty>
			)}
			<div className="grid gap-3 sm:grid-cols-2">
				{list.map((e) => (
					<EntryCard key={e.id} entry={e} withVerify={withVerify} onEdit={() => setEditing(e)} isFamily={me.group === 'family'} />
				))}
			</div>

			<Fab onClick={() => setEditing('new')} label="Ajouter au coffre" />
			{editing && <EntryModal entry={editing === 'new' ? null : editing} withVerify={withVerify} onClose={() => setEditing(null)} />}
			<PasswordPrompt
				open={!!pwPrompt}
				onDone={(v) => {
					pwPrompt?.(v);
					setPwPrompt(null);
				}}
			/>
		</>
	);
}

function PasswordPrompt({ open, onDone }: { open: boolean; onDone: (v: string | null) => void }) {
	const [pw, setPw] = useState('');
	return (
		<Modal open={open} onClose={() => onDone(null)} title="Confirme ton identité">
			<form
				className="flex flex-col gap-3"
				onSubmit={(e) => {
					e.preventDefault();
					onDone(pw);
					setPw('');
				}}
			>
				<p className="text-sm text-base-content/70">Tape ton mot de passe. Astuce : ajoute une passkey dans ton profil pour utiliser ton empreinte.</p>
				<input type="password" className="input w-full" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus required />
				<button className="btn btn-primary">Confirmer</button>
			</form>
		</Modal>
	);
}

type WithVerify = <T>(fn: () => Promise<T>) => Promise<T>;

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
			toast('Copié 📋 (pense à ne pas le coller n’importe où)');
		} catch {
			show(v);
			toast('Copie impossible : le secret est affiché', 'info');
		}
	};

	return (
		<div className="card bg-base-100 border border-base-300">
			<div className="card-body p-4 gap-2">
				<div className="flex items-start gap-3">
					<div className="text-2xl w-10 h-10 grid place-items-center rounded-xl bg-base-200 shrink-0">{k.emoji}</div>
					<div className="min-w-0 flex-1">
						<div className="font-semibold flex items-center gap-1.5 flex-wrap">
							{e.title}
							{e.protected && e.has_secret && <Lock size={13} className="text-warning" aria-label="Fort" />}
							{e.pinned && <Pin size={13} className="opacity-50" />}
							{isFamily && e.audience === 'all' && (
								<span className="badge badge-xs badge-ghost gap-1" title="Visible aussi par l'entourage">
									<Users size={10} /> étendu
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
					<button className="btn btn-ghost btn-xs btn-circle" onClick={onEdit} aria-label="Modifier">
						<Pencil size={14} />
					</button>
				</div>
				{e.has_secret && (
					<div className="flex items-center gap-2 rounded-box bg-base-200 px-3 py-2">
						<code className="flex-1 min-w-0 break-all text-sm">{secret ?? '••••••••••'}</code>
						<button className="btn btn-ghost btn-xs btn-circle" onClick={reveal} disabled={busy} aria-label={secret ? 'Masquer' : 'Afficher'}>
							{busy ? <span className="loading loading-spinner loading-xs" /> : secret ? <EyeOff size={15} /> : e.protected ? <Fingerprint size={15} /> : <Eye size={15} />}
						</button>
						<button className="btn btn-ghost btn-xs btn-circle" onClick={copy} disabled={busy} aria-label="Copier">
							<Copy size={15} />
						</button>
					</div>
				)}
				{e.notes && <p className="text-sm text-base-content/70 whitespace-pre-wrap">{e.notes}</p>}
				<div className="text-xs text-base-content/50">
					{e.updated_by_name} · {ago(e.updated_at)}
				</div>
			</div>
		</div>
	);
}

function EntryModal({ entry, withVerify, onClose }: { entry: VaultEntry | null; withVerify: WithVerify; onClose: () => void }) {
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
		return run(() => (entry ? patch(`/vault/${entry.id}`, body) : post('/vault', body)), entry ? 'Enregistré' : 'Ajouté au coffre');
	};

	return (
		<Modal open onClose={onClose} title={entry ? 'Modifier' : 'Ajouter au coffre'}>
			<form
				className="flex flex-col gap-1"
				onSubmit={(e) => {
					e.preventDefault();
					save();
				}}
			>
				<div className="grid grid-cols-2 gap-3">
					<Field label="Type">
						<select className="select w-full" value={kind} onChange={(e) => changeKind(e.target.value as VaultEntry['kind'])}>
							{Object.entries(KINDS).map(([key, v]) => (
								<option key={key} value={key}>
									{v.emoji} {v.label}
								</option>
							))}
						</select>
					</Field>
					<Field label="Titre">
						<input className="input w-full" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Wifi maison, Netflix…" required />
					</Field>
				</div>
				{(kind === 'link' || kind === 'password') && (
					<Field label={kind === 'link' ? 'Lien' : 'Site (facultatif)'}>
						<input className="input w-full" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" required={kind === 'link'} />
					</Field>
				)}
				<Field label={k.userLabel}>
					<input className="input w-full" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
				</Field>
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
						<button type="button" className="btn btn-ghost btn-xs btn-circle" onClick={() => setShowSecret((v) => !v)} aria-label="Afficher">
							{showSecret ? <EyeOff size={14} /> : <Eye size={14} />}
						</button>
					</label>
				</Field>
				<Field label="Notes (facultatif)">
					<textarea className="textarea w-full" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
				</Field>
				<label className="label cursor-pointer gap-3 mt-2 whitespace-normal">
					<input
						type="checkbox"
						className="toggle toggle-warning toggle-sm"
						checked={protectedFlag}
						onChange={(e) => {
							setProtected(e.target.checked);
							setTouchedProtected(true);
						}}
					/>
					<span className="text-base-content">
						<b>Fort</b> 🔒 : empreinte demandée pour l'afficher ou le modifier
					</span>
				</label>
				{me.group === 'family' && (
					<label className="label cursor-pointer gap-3 whitespace-normal">
						<input type="checkbox" className="toggle toggle-sm" checked={audience === 'all'} onChange={(e) => setAudience(e.target.checked ? 'all' : 'family')} />
						<span className="text-base-content">Visible aussi par l'entourage (groupe étendu)</span>
					</label>
				)}
				<label className="label cursor-pointer gap-3">
					<input type="checkbox" className="toggle toggle-sm" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
					<span className="text-base-content">Épingler en haut</span>
				</label>
				<div className="flex gap-2 mt-4">
					{entry && (
						<button
							type="button"
							className="btn btn-error btn-soft"
							disabled={busy}
							onClick={() => confirm(`Supprimer « ${entry.title} » du coffre ?`) && run(() => del(`/vault/${entry.id}`), 'Supprimé')}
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
