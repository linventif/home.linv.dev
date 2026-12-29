import { useState } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Cpu, Download, House, RefreshCw, Settings, Trash2, UserPlus, Users } from 'lucide-react';
import { useConfirm } from '../../components/confirm';
import BackupsTab from './BackupsTab';
import DevicesTab from './Devices';
import HouseTab, { useHouseSettings } from './HouseTab';
import { UserModal, type AdminUserRow } from './UserModal';
import { del, get, patch, post, put } from '../../lib/api';
import { ago, fmt } from '../../lib/format';
import { useAction, useMe } from '../../lib/hooks';
import { ROOMS } from '../../lib/rooms';
import type { Activity as ActivityEntry } from '../../lib/types';
import { Avatar, ErrorBox, Field, Loading, More, PageHeader } from '../../components/ui';
import { useVerified } from '../../components/verified';

const TABS = [
	{ to: '', label: 'Maison', icon: House },
	{ to: 'users', label: 'Membres', icon: Users },
	{ to: 'devices', label: 'Appareils', icon: Cpu },
	{ to: 'advanced', label: 'Avancé', icon: Settings },
];
/** Diagnostics and rarely used settings, away from everyday ones. */
const ADVANCED = [
	{ to: 'advanced', label: 'État', el: <Overview /> },
	{ to: 'backups', label: 'Sauvegardes', el: <BackupsTab /> },
	{ to: 'settings', label: 'Sécurité', el: <SettingsTab /> },
	{ to: 'sessions', label: 'Connexions', el: <SessionsTab /> },
	{ to: 'activity', label: 'Journal', el: <ActivityTab /> },
	{ to: 'mail', label: 'E-mails', el: <MailTab /> },
	{ to: 'requests', label: 'Requêtes', el: <RequestsTab /> },
];

export default function Admin() {
	const tab = useLocation().pathname.split('/')[2] ?? '';
	const advanced = ADVANCED.some((a) => a.to === tab);
	return (
		<>
			<PageHeader title="Réglages de la maison" />
			<nav aria-label="Réglages" className="flex gap-1 mb-5 -mx-4 px-4 overflow-x-auto">
				{TABS.map((t) => {
					const active = t.to === tab || (t.to === 'advanced' && advanced);
					return (
						<Link key={t.to} to={t.to ? `/admin/${t.to}` : '/admin'} aria-current={active ? 'page' : undefined} className={`btn rounded-full px-3 sm:px-4 ${active ? 'btn-primary' : 'btn-ghost'}`}>
							<t.icon size={18} className="max-sm:hidden" /> {t.label}
						</Link>
					);
				})}
			</nav>
			{advanced && (
				<nav aria-label="Avancé" className="flex flex-wrap gap-1.5 mb-5">
					{ADVANCED.map((t) => <Link key={t.to} to={`/admin/${t.to}`} aria-current={t.to === tab ? 'page' : undefined} className={`btn btn-sm rounded-full ${t.to === tab ? 'btn-neutral' : ''}`}>{t.label}</Link>)}
				</nav>
			)}
			<Routes>
				<Route index element={<HouseTab />} />
				<Route path="users" element={<UsersTab />} />
				<Route path="devices" element={<DevicesTab />} />
				{ADVANCED.map((t) => <Route key={t.to} path={t.to} element={t.el} />)}
			</Routes>
		</>
	);
}

interface OverviewData {
	version: string;
	git_sha: string;
	started_at: string;
	uptime_seconds: number;
	public_url: string;
	rp_id: string;
	timezone: string;
	smtp_configured: boolean;
	email_login: boolean;
	iot_api_url: string | null;
	database: { size_bytes: number; sqlite_version: string };
	counts: Record<string, number>;
}

const COUNT_LABELS: Record<string, string> = {
	users: 'Membres',
	sessions: 'Sessions',
	passkeys: 'Empreintes',
	api_tokens: "Jetons d'API",
	cars: 'Voitures',
	trips: 'Trajets',
	events: 'Événements',
	imported_events: 'Événements importés',
	feeds: 'Calendriers externes',
	notes: 'Notes',
	issues_open: 'Soucis en cours',
	issues: 'Soucis (total)',
	devices: 'Appareils',
	shopping: 'Articles à acheter',
	clips: 'Éléments partagés',
};

function uptime(s: number) {
	const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
	return d ? `${d} j ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}

function Overview() {
	const q = useQuery({ queryKey: ['admin', 'overview'], queryFn: () => get<OverviewData>('/admin/overview'), refetchInterval: 15_000 });
	const health = useQuery({ queryKey: ['admin', 'health'], queryFn: () => get<{ ok: boolean }>('/health'), refetchInterval: 15_000 });
	const { verified, dialog } = useVerified();
	// The browser downloads the file by itself, and cannot ask for the fingerprint: this is done just before.
	const download = useAction(() => verified(() => get('/auth/verified')), { onSuccess: () => location.assign('/api/admin/backup') });
	const syncFeeds = useAction(() => post('/admin/feeds/sync'), { success: 'Synchronisation des calendriers lancée' });
	if (q.isPending) return <Loading />;
	if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
	const d = q.data;
	return (
		<div className="flex flex-col gap-5">
			<div className="stats stats-vertical sm:stats-horizontal bg-base-100 border border-base-300 w-full">
				<div className="stat">
					<div className="stat-title">Serveur</div>
					<div className={`stat-value text-2xl ${health.data?.ok ? 'text-success' : 'text-error'}`}>{health.data?.ok ? 'En ligne' : '…'}</div>
					<div className="stat-desc">
						v{d.version} ({d.git_sha.slice(0, 7)}) · depuis {uptime(d.uptime_seconds)}
					</div>
				</div>
				<div className="stat">
					<div className="stat-title">Base SQLite</div>
					<div className="stat-value text-2xl">{(d.database.size_bytes / 1024 / 1024).toFixed(2)} Mo</div>
					<div className="stat-desc">SQLite {d.database.sqlite_version}</div>
				</div>
				<div className="stat">
					<div className="stat-title">E-mails</div>
					<div className="stat-value text-2xl">{d.smtp_configured ? 'SMTP OK' : 'Désactivés'}</div>
					<div className="stat-desc">{d.email_login ? 'Connexion par code e-mail active' : 'Connexion par identifiant + mot de passe ou empreinte'}</div>
				</div>
			</div>

			<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
				{Object.entries(d.counts).map(([k, v]) => (
					<div key={k} className="rounded-box bg-base-100 border border-base-300 p-3">
						<div className="text-xs text-base-content/60">{COUNT_LABELS[k] ?? k}</div>
						<div className="text-2xl font-bold">{v}</div>
					</div>
				))}
			</div>

			<div className="card bg-base-100 border border-base-300">
				<div className="card-body p-4 text-sm gap-1.5">
					<h3 className="font-semibold mb-1">Configuration</h3>
					<div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
						<span className="text-base-content/60">URL publique</span>
						<span className="font-mono break-all">{d.public_url}</span>
						<span className="text-base-content/60">Domaine des empreintes</span>
						<span className="font-mono">{d.rp_id}</span>
						<span className="text-base-content/60">Fuseau</span>
						<span>{d.timezone}</span>
						<span className="text-base-content/60">API IoT</span>
						<span className="font-mono break-all">{d.iot_api_url ?? '—'}</span>
						<span className="text-base-content/60">Démarré</span>
						<span>{fmt(d.started_at, 'd MMM yyyy HH:mm:ss')}</span>
					</div>
					<div className="flex flex-wrap gap-2 mt-3">
						<button className="btn btn-sm" onClick={() => download.mutate()}>
							<Download size={16} /> Télécharger la base
						</button>
						<button className="btn btn-sm" onClick={() => syncFeeds.mutate()}>
							<RefreshCw size={16} /> Resynchroniser les calendriers
						</button>
					</div>
				</div>
			</div>
			{dialog}
		</div>
	);
}

function UsersTab() {
	const ask = useConfirm();
	const me = useMe().data!;
	const users = useQuery({ queryKey: ['admin', 'users'], queryFn: () => get<AdminUserRow[]>('/admin/users') });
	const [editing, setEditing] = useState<AdminUserRow | 'new' | null>(null);
	const toggle = useAction((u: AdminUserRow) => patch(`/admin/users/${u.id}`, { disabled: !u.disabled }), {
		invalidate: [['admin'], ['users']],
		success: 'Compte mis à jour',
	});
	const logout = useAction((id: string) => post(`/admin/users/${id}/logout`), { invalidate: [['admin']], success: 'Membre déconnecté partout' });
	const remove = useAction((id: string) => del(`/admin/users/${id}`), { invalidate: [['admin'], ['users']], success: 'Membre supprimé' });
	const resetPasskeys = useAction((id: string) => del(`/admin/users/${id}/passkeys`), {
		invalidate: [['admin'], ['me']],
		success: 'Empreinte effacée : la connexion se fait avec le mot de passe',
	});

	if (users.isPending) return <Loading />;
	if (users.isError) return <ErrorBox error={users.error} />;
	return (
		<>
			<ul className="grid gap-3 md:grid-cols-2 items-start">
				{users.data.map((u) => (
					<li key={u.id} className="rounded-box bg-base-100 border border-base-300 p-4">
						<div className={`flex items-center gap-3 ${u.disabled ? 'opacity-50' : ''}`}>
							<Avatar userId={u.id} name={u.name} color={u.color} size="md" />
							<div className="min-w-0 flex-1">
								<b className="block text-lg leading-tight truncate">{u.name}</b>
								<span className="block text-sm text-base-content/65">
									{[u.relation, u.group === 'extended' && 'entourage', u.role === 'admin' && 'admin', u.disabled && 'désactivé', u.last_login_at ? `vu ${ago(u.last_login_at)}` : 'jamais venu'].filter(Boolean).join(' · ')}
								</span>
							</div>
							<button className="btn btn-sm" onClick={() => setEditing(u)}>Modifier</button>
						</div>
						{u.id !== me.id && (
							<More label="Téléphone perdu, départ…">
								<div className="flex flex-wrap gap-2">
									{u.passkeys > 0 && <button className="btn btn-sm" onClick={() => ask(`Effacer l’empreinte de ${u.name} ? ${u.name} devra se reconnecter avec son mot de passe, puis réactiver son empreinte.`, () => resetPasskeys.mutate(u.id))}>Effacer l’empreinte</button>}
									{u.sessions > 0 && <button className="btn btn-sm" onClick={() => ask(`Déconnecter ${u.name} ? Tous ses appareils devront se reconnecter.`, () => logout.mutate(u.id))}>Déconnecter partout</button>}
									<button className="btn btn-sm" onClick={() => u.disabled ? toggle.mutate(u) : ask(`Désactiver ${u.name} ? ${u.name} ne pourra plus se connecter, jusqu’à ce que tu réactives son compte.`, () => toggle.mutate(u))}>{u.disabled ? 'Réactiver' : 'Désactiver'}</button>
									<button className="btn btn-sm btn-error btn-soft" onClick={() => ask(`Supprimer ${u.name} ? Ses événements et ses trajets seront supprimés pour toujours.`, () => remove.mutate(u.id))}><Trash2 size={14} /> Supprimer</button>
								</div>
							</More>
						)}
					</li>
				))}
			</ul>
			<button className="btn btn-primary btn-lg w-full md:w-auto mt-4" onClick={() => setEditing('new')}>
				<UserPlus size={20} /> Ajouter une personne
			</button>
			<GuestAccess />
			{editing && <UserModal user={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
		</>
	);
}

interface SessionRow {
	id: string;
	user_name: string;
	method: string;
	user_agent: string | null;
	created_at: string;
	last_seen_at: string;
	expires_at: string;
}

function SessionsTab() {
	const ask = useConfirm();
	const q = useQuery({ queryKey: ['admin', 'sessions'], queryFn: () => get<SessionRow[]>('/admin/sessions') });
	const revoke = useAction((id: string) => del(`/admin/sessions/${id}`), { invalidate: [['admin', 'sessions']], success: 'Appareil déconnecté' });
	if (q.isPending) return <Loading />;
	if (q.isError) return <ErrorBox error={q.error} />;
	return (
		<div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
			<table className="table table-sm">
				<thead>
					<tr>
						<th>Membre</th>
						<th>Méthode</th>
						<th>Appareil</th>
						<th>Créée</th>
						<th>Vue</th>
						<th />
					</tr>
				</thead>
				<tbody>
					{q.data.map((s) => (
						<tr key={s.id}>
							<td>{s.user_name}</td>
							<td>{s.method}</td>
							<td className="text-xs max-w-xs truncate" title={s.user_agent ?? ''}>
								{s.user_agent ?? '—'}
							</td>
							<td className="text-xs">{ago(s.created_at)}</td>
							<td className="text-xs">{ago(s.last_seen_at)}</td>
							<td>
								<button className="btn btn-xs btn-error btn-soft" onClick={() => ask(`Déconnecter cet appareil de ${s.user_name} ?`, () => revoke.mutate(s.id))}>
									Déconnecter
								</button>
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

interface RequestRow {
	at: string;
	method: string;
	path: string;
	status: number;
	duration_ms: number;
}

function RequestsTab() {
	const [live, setLive] = useState(true);
	const [errorsOnly, setErrorsOnly] = useState(false);
	const q = useQuery({ queryKey: ['admin', 'requests'], queryFn: () => get<RequestRow[]>('/admin/requests'), refetchInterval: live ? 3000 : false });
	if (q.isPending) return <Loading />;
	if (q.isError) return <ErrorBox error={q.error} />;
	const rows = q.data.filter((r) => !errorsOnly || r.status >= 400).filter((r) => r.path !== '/api/admin/requests');
	const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.duration_ms, 0) / rows.length) : 0;
	return (
		<>
			<div className="flex flex-wrap items-center gap-4 mb-3 text-sm">
				<label className="label cursor-pointer gap-2">
					<input type="checkbox" className="toggle toggle-sm" checked={live} onChange={(e) => setLive(e.target.checked)} /> En direct
				</label>
				<label className="label cursor-pointer gap-2">
					<input type="checkbox" className="toggle toggle-sm" checked={errorsOnly} onChange={(e) => setErrorsOnly(e.target.checked)} /> Erreurs seulement
				</label>
				<span className="text-base-content/60">
					{rows.length} requêtes · {avg} ms en moyenne (300 dernières, en mémoire)
				</span>
			</div>
			<div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
				<table className="table table-xs font-mono">
					<thead>
						<tr>
							<th>Heure</th>
							<th>Méthode</th>
							<th>Chemin</th>
							<th>Statut</th>
							<th className="text-right">Durée</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((r, i) => (
							<tr key={`${r.at}-${i}`}>
								<td>{fmt(r.at, 'HH:mm:ss')}</td>
								<td>{r.method}</td>
								<td className="max-w-md truncate">{r.path}</td>
								<td className={r.status >= 500 ? 'text-error' : r.status >= 400 ? 'text-warning' : 'text-success'}>{r.status}</td>
								<td className="text-right">{r.duration_ms} ms</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</>
	);
}

function MailTab() {
	const q = useQuery({
		queryKey: ['admin', 'outbox'],
		queryFn: () => get<{ smtp_configured: boolean; mails: { at: string; to: string; subject: string; body: string }[] }>('/admin/outbox'),
		refetchInterval: 5000,
	});
	if (q.isPending) return <Loading />;
	if (q.isError) return <ErrorBox error={q.error} />;
	return (
		<div className="flex flex-col gap-3">
			{q.data.smtp_configured ? (
				<div className="alert alert-success alert-soft">SMTP configuré : les e-mails partent réellement et ne sont pas conservés ici.</div>
			) : (
				<div className="alert alert-warning alert-soft text-sm">
					SMTP non configuré (variables SMTP_HOST, SMTP_FROM…) : les e-mails ne partent pas. Les 50 derniers sont affichés ici pour que tu puisses
					transmettre les codes de connexion à la main.
				</div>
			)}
			{q.data.mails.map((m, i) => (
				<div key={i} className="card bg-base-100 border border-base-300">
					<div className="card-body p-4 gap-1">
						<div className="flex justify-between text-sm">
							<b>{m.to}</b>
							<span className="text-base-content/60">{ago(m.at)}</span>
						</div>
						<div className="font-medium">{m.subject}</div>
						<pre className="text-xs whitespace-pre-wrap text-base-content/70">{m.body}</pre>
					</div>
				</div>
			))}
		</div>
	);
}

function ActivityTab() {
	const q = useQuery({ queryKey: ['admin', 'activity'], queryFn: () => get<ActivityEntry[]>('/admin/activity?limit=300') });
	if (q.isPending) return <Loading />;
	if (q.isError) return <ErrorBox error={q.error} />;
	return (
		<div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
			<table className="table table-sm">
				<thead>
					<tr>
						<th>Date</th>
						<th>Type</th>
						<th>Qui</th>
						<th>Quoi</th>
					</tr>
				</thead>
				<tbody>
					{q.data.map((a) => (
						<tr key={a.id}>
							<td className="text-xs whitespace-nowrap">{fmt(a.created_at, 'd MMM HH:mm')}</td>
							<td>
								<span className="badge badge-ghost badge-sm">{a.kind}</span>
							</td>
							<td>{a.user_name ?? '—'}</td>
							<td>{a.summary}</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** What people outside the house can open. */
function GuestAccess() {
	const q = useHouseSettings();
	const save = useAction((body: Record<string, unknown>) => put('/admin/settings', body), { invalidate: [['admin', 'settings'], ['me']] });
	if (!q.data) return null;
	const open = q.data.extended_features;
	const parts = Object.values(ROOMS).flatMap((r) => r.parts.map((p) => ({ ...p, label: r.parts.length > 1 || r.label === p.label ? p.label : r.label })));
	if (q.data.house.equipment.length) parts.push({ feature: 'house', to: '/house', label: 'Maison connectée' });
	return (
		<section className="mt-8 flex flex-col gap-2">
			<h2 className="font-bold text-xl">Ce que l’entourage peut ouvrir</h2>
			<p className="text-base-content/70">Les personnes de la maison voient tout. Pour les codes, l’entourage ne voit que ceux marqués « visible par l’entourage ».</p>
			<div className="flex flex-wrap gap-2 mt-1">
				{parts.filter((p) => !q.data.disabled_features.includes(p.feature)).map((p) => (
					<input key={p.feature} type="checkbox" className="btn rounded-full checked:btn-primary" aria-label={p.label} checked={open.includes(p.feature)} disabled={save.isPending}
						onChange={(e) => save.mutate({ extended_features: e.target.checked ? [...open, p.feature] : open.filter((f) => f !== p.feature) })} />
				))}
			</div>
		</section>
	);
}

function SettingsTab() {
	const me = useMe().data!;
	const q = useHouseSettings();
	const [iot, setIot] = useState<string | null>(null);
	const save = useAction((body: Record<string, unknown>) => put('/admin/settings', body), {
		invalidate: [['admin'], ['home'], ['me']],
		success: 'Réglages enregistrés',
	});
	if (q.isPending) return <Loading />;
	if (q.isError) return <ErrorBox error={q.error} />;
	const requirePasskey = q.data.settings.require_passkey === 'true';

	return (
		<div className="grid gap-4 lg:grid-cols-2 items-start">
			<section className="card bg-base-100 border border-base-300">
				<div className="card-body p-4 gap-3">
					<label className="flex gap-3 items-start cursor-pointer">
						<input
							type="checkbox"
							className="toggle toggle-primary mt-1"
							checked={requirePasskey}
							disabled={save.isPending || (!requirePasskey && me.passkeys === 0)}
							onChange={(e) => save.mutate({ require_passkey: e.target.checked })}
						/>
						<span>
							<b className="text-lg">Empreinte obligatoire</b>
							<span className="block text-base-content/70">
								Chaque personne active son empreinte à sa prochaine connexion. Ensuite, le mot de passe ne suffit plus. Si quelqu’un perd son
								téléphone : Membres, « Effacer l’empreinte ».
								{me.passkeys === 0 && ' Active d’abord la tienne dans ton compte.'}
							</span>
						</span>
					</label>
					<p className="text-sm text-base-content/65">
						Si tu perds toi-même tous tes appareils, lance sur le serveur : <code className="break-words">docker compose exec app home-hub reset-passkeys {me.username}</code>
					</p>
				</div>
			</section>
			<form
				className="card bg-base-100 border border-base-300"
				onSubmit={(e) => {
					e.preventDefault();
					save.mutate({ iot_api_url: iot ?? '' });
				}}
			>
				<div className="card-body p-4">
					<Field label="Adresse du service de la piscine" hint={`Laisse vide sans piscine connectée, ou pour garder IOT_API_URL (${q.data.env.iot_api_url ?? 'non définie'}).`}>
						<input className="input w-full font-mono" value={iot ?? q.data.settings.iot_api_url ?? ''} onChange={(e) => setIot(e.target.value)} placeholder="https://iot.example.com/" />
					</Field>
					<button className="btn btn-primary self-start mt-2" disabled={save.isPending || iot === null}>
						Enregistrer
					</button>
				</div>
			</form>
		</div>
	);
}
