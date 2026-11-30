import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Copy, Download, Fingerprint, KeyRound, LayoutDashboard, Lock, LogOut, MonitorSmartphone, Plug, Trash2 } from 'lucide-react';
import { del, errorMessage, get, patch, post } from '../lib/api';
import { COLORS, ago } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import { isStandalone, useInstallPrompt } from '../lib/install';
import { deviceName, passkeysSupported, registerPasskey } from '../lib/passkey';
import { CalendarsModal } from '../components/CalendarsModal';
import { ProfilePhotoActions } from '../components/ProfilePhotoActions';
import { PushPreferences } from '../components/PushPreferences';
import { useToast } from '../components/toast';
import { Avatar, ColorPicker, Field, Modal, PageHeader } from '../components/ui';
import { disablePush } from '../lib/push';

interface PasskeyInfo {
	id: string;
	name: string;
	created_at: string;
	last_used_at: string | null;
}
interface SessionInfo {
	id: string;
	method: string;
	user_agent: string | null;
	created_at: string;
	last_seen_at: string;
	current: boolean;
}
interface TokenInfo {
	id: string;
	name: string;
	prefix: string;
	created_at: string;
	last_used_at: string | null;
}

const METHOD: Record<string, string> = { password: 'mot de passe', email: 'code e-mail', passkey: 'passkey' };

function shortUa(ua: string | null): string {
	if (!ua) return 'Appareil inconnu';
	const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
	const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl/.test(ua) ? 'curl' : 'Navigateur';
	return [br, os].filter(Boolean).join(' · ');
}

export default function Profile() {
	const me = useMe().data!;
	const qc = useQueryClient();
	const toast = useToast();
	const { canInstall, install } = useInstallPrompt();
	const [name, setName] = useState(me.name);
	const [calendars, setCalendars] = useState(false);
	const [pwOpen, setPwOpen] = useState(false);

	const passkeys = useQuery({ queryKey: ['passkeys'], queryFn: () => get<PasskeyInfo[]>('/account/passkeys') });
	const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => get<SessionInfo[]>('/account/sessions') });

	const saveProfile = useAction((body: { name?: string; color?: string; lock_minutes?: number }) => patch('/account', body), {
		invalidate: [['me'], ['users']],
		success: 'Profil mis à jour',
	});
	const addPasskey = useAction(() => registerPasskey(deviceName()), {
		invalidate: [['passkeys'], ['me']],
		success: 'Passkey ajoutée : tu pourras te connecter avec ton empreinte / ton code',
	});
	const removePasskey = useAction((id: string) => del(`/account/passkeys/${id}`), { invalidate: [['passkeys'], ['me']], success: 'Passkey supprimée' });
	const revokeOthers = useAction(() => del('/account/sessions/others'), { invalidate: [['sessions']], success: 'Autres appareils déconnectés' });

	const logout = async () => {
		try {
			await disablePush();
			await post('/auth/logout');
		} catch (e) {
			toast(errorMessage(e), 'error');
			return;
		}
		qc.clear();
		qc.setQueryData(['me'], null);
	};

	return (
		<div className="flex flex-col gap-5">
			<PageHeader title="Mon profil" />

			<div className="card bg-base-100 border border-base-300">
				<div className="card-body p-4 gap-3">
					<div className="flex items-center gap-4">
						<Avatar name={me.name} color={me.color} size="lg" userId={me.id} avatarAt={me.avatar_at} />
						<div className="min-w-0">
							<div className="font-semibold text-lg">{me.name}</div>
							<div className="text-sm text-base-content/60 truncate">
								@{me.username}
								{me.email && ` · ${me.email}`}
							</div>
							<div className="flex gap-1 mt-1">
								{me.role === 'admin' && <span className="badge badge-primary badge-sm">Admin</span>}
								<span className="badge badge-ghost badge-sm">{me.group === 'family' ? 'Famille' : 'Entourage'}</span>
								{me.relation && <span className="badge badge-ghost badge-sm">{me.relation}</span>}
							</div>
						</div>
					</div>
					<ProfilePhotoActions hasPhoto={!!me.avatar_at} />
					<form
						className="join w-full"
						onSubmit={(e) => {
							e.preventDefault();
							saveProfile.mutate({ name });
						}}
					>
						<input className="input join-item flex-1" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom affiché" />
						<button className="btn join-item" disabled={name === me.name || !name.trim()}>
							Renommer
						</button>
					</form>
					<ColorPicker value={me.color} onChange={(color) => saveProfile.mutate({ color })} colors={COLORS} />
				</div>
			</div>

			{(canInstall || !isStandalone()) && (
				<div className="card bg-primary text-primary-content">
					<div className="card-body p-4 gap-2">
						<h2 className="font-semibold flex items-center gap-2">
							<Download size={18} /> Installer l'appli sur ton téléphone
						</h2>
						{canInstall ? (
							<button className="btn btn-sm bg-white text-primary border-0 self-start" onClick={install}>
								Installer
							</button>
						) : (
							<p className="text-sm opacity-90">
								Sur Android avec Chrome : menu ⋮ → <b>Installer l'application</b> (ou « Ajouter à l'écran d'accueil »).
							</p>
						)}
					</div>
				</div>
			)}

			<PushPreferences />

			<section className="card bg-base-100 border border-base-300">
				<div className="card-body p-4 gap-3">
					<h2 className="font-semibold flex items-center gap-2">
						<Fingerprint size={18} /> Connexion
					</h2>
					<ul className="flex flex-col gap-2">
						{passkeys.data?.map((p) => (
							<li key={p.id} className="flex items-center gap-2 rounded-box bg-base-200 p-2.5">
								<Fingerprint size={18} className="opacity-60" />
								<div className="flex-1 min-w-0">
									<div className="font-medium truncate">{p.name}</div>
									<div className="text-xs text-base-content/60">
										Ajoutée {ago(p.created_at)}
										{p.last_used_at && ` · utilisée ${ago(p.last_used_at)}`}
									</div>
								</div>
								<button
									className="btn btn-ghost btn-sm btn-circle text-error"
									onClick={() => confirm(`Supprimer la passkey « ${p.name} » ?`) && removePasskey.mutate(p.id)}
									aria-label="Supprimer"
								>
									<Trash2 size={16} />
								</button>
							</li>
						))}
					</ul>
					<div className="flex flex-wrap gap-2">
						{passkeysSupported() && (
							<button className="btn btn-primary btn-sm" onClick={() => addPasskey.mutate()} disabled={addPasskey.isPending}>
								{addPasskey.isPending ? <span className="loading loading-spinner loading-sm" /> : <Fingerprint size={16} />} Ajouter une passkey
							</button>
						)}
						<button className="btn btn-sm" onClick={() => setPwOpen(true)}>
							<KeyRound size={16} /> {me.has_password ? 'Changer le mot de passe' : 'Définir un mot de passe'}
						</button>
					</div>
					<p className="text-xs text-base-content/60">
						Une passkey permet de te connecter avec l'empreinte ou le code de ton téléphone, sans rien taper.
					</p>
					<div className="divider my-0" />
					<div className="flex items-center justify-between gap-3">
						<div>
							<div className="font-medium flex items-center gap-2">
								<Lock size={16} /> Verrouiller l'appli
							</div>
							<div className="text-xs text-base-content/60">
								{me.passkeys > 0 ? 'Empreinte demandée après une période sans utiliser l’appli.' : 'Ajoute une passkey pour activer le verrou.'}
							</div>
						</div>
						<select
							className="select select-sm w-auto"
							value={me.lock_minutes ?? 0}
							disabled={me.passkeys === 0}
							onChange={(e) => saveProfile.mutate({ lock_minutes: Number(e.target.value) })}
						>
							<option value={0}>Jamais</option>
							<option value={1}>Après 1 min</option>
							<option value={5}>Après 5 min</option>
							<option value={15}>Après 15 min</option>
							<option value={60}>Après 1 h</option>
							<option value={240}>Après 4 h</option>
						</select>
					</div>
				</div>
			</section>

			<section className="card bg-base-100 border border-base-300">
				<div className="card-body p-4 gap-3">
					<div className="flex items-center justify-between">
						<h2 className="font-semibold flex items-center gap-2">
							<MonitorSmartphone size={18} /> Appareils connectés
						</h2>
						{(sessions.data?.length ?? 0) > 1 && (
							<button className="btn btn-ghost btn-xs" onClick={() => revokeOthers.mutate()}>
								Déconnecter les autres
							</button>
						)}
					</div>
					<ul className="flex flex-col gap-1.5 text-sm">
						{sessions.data?.map((s) => (
							<li key={s.id} className="flex justify-between gap-2">
								<span>
									{shortUa(s.user_agent)} <span className="text-base-content/50">· {METHOD[s.method] ?? s.method}</span>
								</span>
								<span className="text-base-content/60 shrink-0">{s.current ? 'cet appareil' : ago(s.last_seen_at)}</span>
							</li>
						))}
					</ul>
				</div>
			</section>

			<div className="grid gap-2 sm:grid-cols-2">
				<button className="btn justify-start" onClick={() => setCalendars(true)}>
					<CalendarDays size={18} /> Mes calendriers & abonnement
				</button>
				<ApiTokens />
				{me.role === 'admin' && (
					<Link to="/admin" className="btn justify-start">
						<LayoutDashboard size={18} /> Admin / debug
					</Link>
				)}
				<button className="btn btn-error btn-soft justify-start" onClick={logout}>
					<LogOut size={18} /> Se déconnecter
				</button>
			</div>

			{calendars && <CalendarsModal onClose={() => setCalendars(false)} />}
			{pwOpen && <PasswordModal hasPassword={me.has_password} onClose={() => setPwOpen(false)} />}
		</div>
	);
}

function PasswordModal({ hasPassword, onClose }: { hasPassword: boolean; onClose: () => void }) {
	const [current, setCurrent] = useState('');
	const [next, setNext] = useState('');
	const [confirmPw, setConfirmPw] = useState('');
	const save = useAction(() => post('/account/password', { current: current || null, new: next }), {
		invalidate: [['me'], ['sessions']],
		success: 'Mot de passe enregistré (les autres appareils ont été déconnectés)',
		onSuccess: onClose,
	});
	return (
		<Modal open onClose={onClose} title={hasPassword ? 'Changer le mot de passe' : 'Définir un mot de passe'}>
			<form
				className="flex flex-col gap-1"
				onSubmit={(e) => {
					e.preventDefault();
					save.mutate();
				}}
			>
				<input type="email" autoComplete="username" className="hidden" readOnly />
				{hasPassword && (
					<Field label="Mot de passe actuel">
						<input type="password" className="input w-full" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
					</Field>
				)}
				<Field label="Nouveau mot de passe" hint="8 caractères minimum">
					<input type="password" className="input w-full" autoComplete="new-password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} required />
				</Field>
				<Field label="Confirmation">
					<input type="password" className="input w-full" autoComplete="new-password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} required />
				</Field>
				{confirmPw && confirmPw !== next && <p className="text-error text-sm">Les deux mots de passe sont différents.</p>}
				<button className="btn btn-primary mt-4" disabled={save.isPending || next !== confirmPw || next.length < 8}>
					Enregistrer
				</button>
			</form>
		</Modal>
	);
}

/** Jetons d'API : pour la domotique (Home Assistant, ESP32, scripts…). */
function ApiTokens() {
	const toast = useToast();
	const [open, setOpen] = useState(false);
	const [name, setName] = useState('');
	const [created, setCreated] = useState<string | null>(null);
	const tokens = useQuery({ queryKey: ['tokens'], queryFn: () => get<TokenInfo[]>('/account/tokens'), enabled: open });
	const create = useAction(() => post<{ token: string }>('/account/tokens', { name }), {
		invalidate: [['tokens']],
		onSuccess: (r) => {
			setCreated(r.token);
			setName('');
		},
	});
	const remove = useAction((id: string) => del(`/account/tokens/${id}`), { invalidate: [['tokens']], success: 'Jeton révoqué' });
	return (
		<>
			<button className="btn justify-start" onClick={() => setOpen(true)}>
				<Plug size={18} /> Jetons d'API (domotique)
			</button>
			<Modal
				open={open}
				onClose={() => {
					setOpen(false);
					setCreated(null);
				}}
				title="Jetons d'API"
			>
				<p className="text-sm text-base-content/60 mb-3">
					Pour qu'un script, Home Assistant ou un ESP32 utilise l'API du hub en ton nom : en-tête <code>Authorization: Bearer hub_…</code>.
				</p>
				{created && (
					<div className="alert alert-success alert-soft flex-col items-start mb-3">
						<span className="text-sm">Copie ce jeton maintenant, il ne sera plus affiché :</span>
						<div className="join w-full">
							<input className="input input-sm join-item w-full font-mono text-xs" readOnly value={created} onFocus={(e) => e.target.select()} />
							<button
								className="btn btn-sm join-item"
								onClick={() => navigator.clipboard.writeText(created).then(() => toast('Jeton copié'), () => toast('Copie impossible', 'error'))}
							>
								<Copy size={14} />
							</button>
						</div>
					</div>
				)}
				<ul className="flex flex-col gap-2 mb-3">
					{tokens.data?.map((t) => (
						<li key={t.id} className="flex items-center gap-2 rounded-box bg-base-200 p-2.5 text-sm">
							<div className="flex-1 min-w-0">
								<div className="font-medium">{t.name}</div>
								<div className="text-xs text-base-content/60 font-mono">
									{t.prefix}… · {t.last_used_at ? `utilisé ${ago(t.last_used_at)}` : 'jamais utilisé'}
								</div>
							</div>
							<button className="btn btn-ghost btn-sm btn-circle text-error" onClick={() => confirm('Révoquer ce jeton ?') && remove.mutate(t.id)} aria-label="Révoquer">
								<Trash2 size={16} />
							</button>
						</li>
					))}
				</ul>
				<form
					className="join w-full"
					onSubmit={(e) => {
						e.preventDefault();
						create.mutate();
					}}
				>
					<input className="input join-item flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom (ex. Home Assistant)" required />
					<button className="btn btn-primary join-item" disabled={create.isPending}>
						Créer
					</button>
				</form>
			</Modal>
		</>
	);
}
