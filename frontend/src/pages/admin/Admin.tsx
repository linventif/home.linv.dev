import { useState } from 'react';
import { NavLink, Route, Routes } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Activity, Cpu, Database, Download, Gauge, Mail, RefreshCw, Settings, Shield, Trash2, UserPlus, Users } from 'lucide-react';
import DevicesTab from './Devices';
import { del, get, patch, post, put } from '../../lib/api';
import { COLORS, ago, fmt } from '../../lib/format';
import { useAction, useMe } from '../../lib/hooks';
import type { Activity as ActivityEntry } from '../../lib/types';
import { Avatar, ColorPicker, ErrorBox, Field, Loading, Modal, PageHeader } from '../../components/ui';

const TABS = [
	{ to: '', label: "Vue d'ensemble", icon: Gauge, end: true },
	{ to: 'users', label: 'Membres', icon: Users },
	{ to: 'devices', label: 'Appareils', icon: Cpu },
	{ to: 'sessions', label: 'Sessions', icon: Shield },
	{ to: 'requests', label: 'Requêtes', icon: Activity },
	{ to: 'mail', label: 'E-mails', icon: Mail },
	{ to: 'activity', label: 'Journal', icon: Database },
	{ to: 'settings', label: 'Réglages', icon: Settings },
];

export default function Admin() {
	return (
		<>
			<PageHeader title="Admin / debug" subtitle="Gestion de la maison et diagnostic" />
			<div role="tablist" className="tabs tabs-box mb-5 overflow-x-auto flex-nowrap">
				{TABS.map((t) => (
					<NavLink key={t.to} to={t.to ? `/admin/${t.to}` : '/admin'} end={t.end} role="tab" className={({ isActive }) => `tab gap-1.5 whitespace-nowrap ${isActive ? 'tab-active' : ''}`}>
						<t.icon size={15} /> {t.label}
					</NavLink>
				))}
			</div>
			<Routes>
				<Route index element={<Overview />} />
				<Route path="users" element={<UsersTab />} />
				<Route path="devices" element={<DevicesTab />} />
				<Route path="sessions" element={<SessionsTab />} />
				<Route path="requests" element={<RequestsTab />} />
				<Route path="mail" element={<MailTab />} />
				<Route path="activity" element={<ActivityTab />} />
				<Route path="settings" element={<SettingsTab />} />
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
	passkeys: 'Passkeys',
	api_tokens: "Jetons d'API",
	cars: 'Voitures',
	trips: 'Trajets',
	events: 'Événements',
	imported_events: 'Événements importés',
	feeds: 'Calendriers externes',
	notes: 'Notes',
	issues_open: 'Signalements ouverts',
	issues: 'Signalements (total)',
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
					<div className="stat-desc">{d.email_login ? 'Connexion par code e-mail active' : 'Connexion par identifiant + mot de passe / passkey'}</div>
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
						<span className="text-base-content/60">RP ID passkeys</span>
						<span className="font-mono">{d.rp_id}</span>
						<span className="text-base-content/60">Fuseau</span>
						<span>{d.timezone}</span>
						<span className="text-base-content/60">API IoT</span>
						<span className="font-mono break-all">{d.iot_api_url ?? '—'}</span>
						<span className="text-base-content/60">Démarré</span>
						<span>{fmt(d.started_at, 'd MMM yyyy HH:mm:ss')}</span>
					</div>
					<div className="flex flex-wrap gap-2 mt-3">
						<a href="/api/admin/backup" className="btn btn-sm">
							<Download size={16} /> Télécharger une sauvegarde de la base
						</a>
						<button className="btn btn-sm" onClick={() => syncFeeds.mutate()}>
							<RefreshCw size={16} /> Resynchroniser les calendriers
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}

interface AdminUserRow {
	id: string;
	username: string;
	group: 'family' | 'extended';
	relation: string | null;
	email: string | null;
	name: string;
	color: string;
	role: 'admin' | 'member';
	disabled: boolean;
	has_password: boolean;
	passkeys: number;
	sessions: number;
	created_at: string;
	last_login_at: string | null;
}

function UsersTab() {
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
		success: 'Passkeys réinitialisées : le membre se reconnecte avec son mot de passe',
	});

	if (users.isPending) return <Loading />;
	if (users.isError) return <ErrorBox error={users.error} />;
	return (
		<>
			<div className="flex justify-end mb-3">
				<button className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>
					<UserPlus size={16} /> Ajouter un membre
				</button>
			</div>
			<div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
				<table className="table table-sm">
					<thead>
						<tr>
							<th>Membre</th>
							<th>Groupe</th>
							<th>Connexion</th>
							<th>Dernière connexion</th>
							<th />
						</tr>
					</thead>
					<tbody>
						{users.data.map((u) => (
							<tr key={u.id} className={u.disabled ? 'opacity-50' : ''}>
								<td>
									<div className="flex items-center gap-2">
										<Avatar userId={u.id} name={u.name} color={u.color} />
										<div>
											<div className="font-medium">{u.name}</div>
											<div className="text-xs text-base-content/60">
												@{u.username}
												{u.email && ` · ${u.email}`}
											</div>
										</div>
									</div>
								</td>
								<td>
									<span className={`badge badge-sm ${u.group === 'family' ? 'badge-secondary badge-soft' : 'badge-ghost'}`}>
										{u.group === 'family' ? 'Famille' : 'Étendu'}
									</span>
									{u.relation && <span className="text-xs text-base-content/60 ml-1">{u.relation}</span>}
									{u.role === 'admin' && <span className="badge badge-sm badge-primary ml-1">admin</span>}
									{u.disabled && <span className="badge badge-sm badge-error ml-1">désactivé</span>}
								</td>
								<td className="text-xs">
									{u.has_password ? '🔑 mdp' : ''} {u.passkeys > 0 ? `👆 ${u.passkeys} passkey` : ''} · {u.sessions} session(s)
								</td>
								<td className="text-xs">{u.last_login_at ? ago(u.last_login_at) : 'jamais'}</td>
								<td>
									<div className="flex justify-end gap-1">
										<button className="btn btn-xs" onClick={() => setEditing(u)}>
											Modifier
										</button>
										{u.id !== me.id && (
											<>
												<button className="btn btn-xs" onClick={() => toggle.mutate(u)}>
													{u.disabled ? 'Réactiver' : 'Désactiver'}
												</button>
												<button className="btn btn-xs" onClick={() => logout.mutate(u.id)} disabled={u.sessions === 0}>
													Déconnecter
												</button>
												<button
													className="btn btn-xs"
													disabled={u.passkeys === 0}
													title="Téléphone perdu ou changé"
													onClick={() =>
														confirm(`Supprimer les passkeys de ${u.name} ? Il/elle devra se reconnecter avec son mot de passe (redéfinis-le si besoin) puis en créer une nouvelle.`) &&
														resetPasskeys.mutate(u.id)
													}
												>
													Réinit. passkeys
												</button>
												<button
													className="btn btn-xs btn-error btn-soft"
													onClick={() => confirm(`Supprimer ${u.name} ? Ses événements et trajets seront supprimés.`) && remove.mutate(u.id)}
												>
													<Trash2 size={12} />
												</button>
											</>
										)}
									</div>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			<p className="text-xs text-base-content/60 mt-3">
				Donne à chaque membre son identifiant et son mot de passe initial : il pourra le changer et ajouter une passkey (empreinte) depuis son
				profil.
			</p>
			{editing && <UserModal user={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
		</>
	);
}

function UserModal({ user, onClose }: { user: AdminUserRow | null; onClose: () => void }) {
	const [name, setName] = useState(user?.name ?? '');
	const [username, setUsername] = useState(user?.username ?? '');
	const [group, setGroup] = useState<'family' | 'extended'>(user?.group ?? 'family');
	const [relation, setRelation] = useState(user?.relation ?? '');
	const [email, setEmail] = useState(user?.email ?? '');
	const [role, setRole] = useState(user?.role ?? 'member');
	const [color, setColor] = useState(user?.color ?? COLORS[Math.floor(Math.random() * COLORS.length)]!);
	const [password, setPassword] = useState('');
	const save = useAction(
		() => {
			const body: Record<string, unknown> = { name, username, email, role, color, group, relation };
			if (password) body.password = password;
			return user ? patch(`/admin/users/${user.id}`, body) : post('/admin/users', body);
		},
		{ invalidate: [['admin'], ['users']], success: user ? 'Membre mis à jour' : 'Membre ajouté', onSuccess: onClose },
	);
	return (
		<Modal open onClose={onClose} title={user ? `Modifier ${user.name}` : 'Nouveau membre'}>
			<form
				className="flex flex-col gap-1"
				onSubmit={(e) => {
					e.preventDefault();
					save.mutate();
				}}
			>
				<Field label="Nom">
					<input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} required />
				</Field>
				<Field label="Identifiant de connexion" hint="Lettres, chiffres, . _ - (ex. marie)">
					<input
						className="input w-full"
						value={username}
						onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ''))}
						autoCapitalize="none"
						required
						minLength={2}
						maxLength={32}
						pattern="[a-z0-9._\-]+"
					/>
				</Field>
				<Field label="E-mail (facultatif)">
					<input type="email" className="input w-full" value={email} onChange={(e) => setEmail(e.target.value)} />
				</Field>
				<div className="grid grid-cols-2 gap-3">
					<Field label="Groupe">
						<select className="select w-full" value={group} onChange={(e) => setGroup(e.target.value as 'family' | 'extended')}>
							<option value="family">Famille (accès complet)</option>
							<option value="extended">Étendu (entourage)</option>
						</select>
					</Field>
					<Field label="Lien (facultatif)">
						<input className="input w-full" value={relation} onChange={(e) => setRelation(e.target.value)} placeholder="père, fille, petit ami…" />
					</Field>
				</div>
				<Field label="Rôle">
					<select className="select w-full" value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'member')}>
						<option value="member">Membre</option>
						<option value="admin">Admin</option>
					</select>
				</Field>
				<Field label={user ? 'Nouveau mot de passe (facultatif)' : 'Mot de passe initial'} hint="8 caractères minimum, à transmettre au membre">
					<input
						type="text"
						autoComplete="off"
						className="input w-full font-mono"
						value={password}
						onChange={(e) => setPassword(e.target.value)}
						minLength={8}
						required={!user}
					/>
				</Field>
				<Field label="Couleur">
					<ColorPicker value={color} onChange={setColor} colors={COLORS} />
				</Field>
				<button className="btn btn-primary mt-4" disabled={save.isPending}>
					Enregistrer
				</button>
			</form>
		</Modal>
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
	const q = useQuery({ queryKey: ['admin', 'sessions'], queryFn: () => get<SessionRow[]>('/admin/sessions') });
	const revoke = useAction((id: string) => del(`/admin/sessions/${id}`), { invalidate: [['admin', 'sessions']], success: 'Session révoquée' });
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
								<button className="btn btn-xs btn-error btn-soft" onClick={() => revoke.mutate(s.id)}>
									Révoquer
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

const FEATURE_LABELS: Record<string, string> = {
	cars: '🚗 Voitures',
	agenda: '📅 Agenda',
	shopping: '🛒 Courses',
	inventory: '📦 Inventaire',
	notes: '📝 Notes',
	issues: '⚠️ Signalements',
	share: '📋 Partage rapide',
	vault: '🗝️ Coffre (seulement les éléments marqués « étendu »)',
	house: '🏊 Maison connectée',
	chores: '✅ Tâches récurrentes',
	rules: '📖 Règles de la maison',
};

function SettingsTab() {
	const me = useMe().data!;
	const q = useQuery({
		queryKey: ['admin', 'settings'],
		queryFn: () =>
			get<{ settings: Record<string, string>; extended_features: string[]; features: string[]; env: { iot_api_url: string | null } }>(
				'/admin/settings',
			),
	});
	const [iot, setIot] = useState<string | null>(null);
	const save = useAction((body: Record<string, unknown>) => put('/admin/settings', body), {
		invalidate: [['admin'], ['home'], ['me']],
		success: 'Réglages enregistrés',
	});
	if (q.isPending) return <Loading />;
	if (q.isError) return <ErrorBox error={q.error} />;
	const value = iot ?? q.data.settings.iot_api_url ?? '';
	const requirePasskey = q.data.settings.require_passkey === 'true';
	const ext = q.data.extended_features;
	const toggleFeature = (f: string) => save.mutate({ extended_features: ext.includes(f) ? ext.filter((x) => x !== f) : [...ext, f] });

	return (
		<div className="grid gap-4 lg:grid-cols-2 items-start">
			<div className="card bg-base-100 border border-base-300">
				<div className="card-body p-4 gap-3">
					<h3 className="font-semibold">Sécurité</h3>
					<label className="label cursor-pointer gap-3 items-start whitespace-normal">
						<input
							type="checkbox"
							className="toggle toggle-primary mt-0.5"
							checked={requirePasskey}
							disabled={save.isPending || (!requirePasskey && me.passkeys === 0)}
							onChange={(e) => save.mutate({ require_passkey: e.target.checked })}
						/>
						<span className="text-base-content">
							<b>Passkey obligatoire</b>
							<span className="block text-sm text-base-content/60">
								Chaque membre doit créer une passkey (empreinte) à sa prochaine connexion ; ensuite son mot de passe ne suffit plus. Téléphone
								perdu : « Réinit. passkeys » dans Membres.
								{me.passkeys === 0 && ' Ajoute d’abord une passkey à ton propre compte.'}
							</span>
						</span>
					</label>
					<p className="text-xs text-base-content/60">
						Secours si tu perds toutes tes passkeys : <code>ssh -p 2222 root@127.0.0.1 pct exec 116 -- docker exec home-app-1 home-hub reset-passkeys gregoire</code>
					</p>
				</div>
			</div>

			<div className="card bg-base-100 border border-base-300">
				<div className="card-body p-4 gap-2">
					<h3 className="font-semibold">Accès du groupe étendu (entourage)</h3>
					<p className="text-sm text-base-content/60">La famille a accès à tout. Coche ce que l'entourage peut voir et utiliser :</p>
					{q.data.features.map((f) => (
						<label key={f} className="label cursor-pointer gap-3">
							<input type="checkbox" className="checkbox checkbox-sm" checked={ext.includes(f)} disabled={save.isPending} onChange={() => toggleFeature(f)} />
							<span className="text-base-content">{FEATURE_LABELS[f] ?? f}</span>
						</label>
					))}
				</div>
			</div>

			<form
				className="card bg-base-100 border border-base-300"
				onSubmit={(e) => {
					e.preventDefault();
					save.mutate({ iot_api_url: iot ?? '' });
				}}
			>
				<div className="card-body p-4">
					<Field
						label="URL de l'API IoT (piscine, capteurs)"
						hint={`Vide = valeur de la variable IOT_API_URL (${q.data.env.iot_api_url ?? 'non définie'}). Projet : modules/iot.`}
					>
						<input className="input w-full font-mono" value={value} onChange={(e) => setIot(e.target.value)} placeholder="https://iot-api.linv.dev/" />
					</Field>
					<button className="btn btn-primary self-start mt-2" disabled={save.isPending}>
						Enregistrer
					</button>
				</div>
			</form>
		</div>
	);
}
