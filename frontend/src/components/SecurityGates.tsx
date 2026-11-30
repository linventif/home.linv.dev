import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Fingerprint, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { errorMessage, post } from '../lib/api';
import { deviceName, passkeysSupported, registerPasskey, verifyWithPasskey } from '../lib/passkey';
import { disablePush } from '../lib/push';
import type { Me } from '../lib/types';
import { Avatar } from './ui';

function Screen({ children }: { children: React.ReactNode }) {
	return (
		<div className="min-h-dvh bg-base-200 flex flex-col items-center justify-center p-6 pt-safe">
			<div className="card bg-base-100 shadow-xl w-full max-w-sm">
				<div className="card-body items-center text-center gap-4">{children}</div>
			</div>
		</div>
	);
}

function useLogout() {
	const qc = useQueryClient();
	return async () => {
		try {
			await disablePush();
			await post('/auth/logout');
		} catch {
			/* déjà déconnecté */
		}
		qc.clear();
		qc.setQueryData(['me'], null);
	};
}

/** Appli verrouillée après inactivité : déverrouillage par passkey (empreinte, visage ou code). */
export function LockScreen({ me }: { me: Me }) {
	const qc = useQueryClient();
	const logout = useLogout();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const unlock = async () => {
		setBusy(true);
		setError(null);
		try {
			await verifyWithPasskey();
			await qc.invalidateQueries();
		} catch (e) {
			setError(errorMessage(e));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Screen>
			<div className="relative">
				<Avatar userId={me.id} avatarAt={me.avatar_at} name={me.name} color={me.color} size="lg" />
				<span className="absolute -bottom-1 -right-1 bg-base-100 rounded-full p-1 shadow">
					<Lock size={16} />
				</span>
			</div>
			<div>
				<h1 className="text-xl font-bold">Appli verrouillée</h1>
				<p className="text-sm text-base-content/60">Bonjour {me.name.split(' ')[0]}, confirme que c'est bien toi.</p>
			</div>
			<button className="btn btn-primary btn-lg w-full" onClick={unlock} disabled={busy} autoFocus>
				{busy ? <span className="loading loading-spinner" /> : <Fingerprint />} Déverrouiller
			</button>
			{error && <div className="alert alert-error alert-soft text-sm w-full">{error}</div>}
			<button className="btn btn-ghost btn-sm" onClick={logout}>
				<LogOut size={14} /> Se déconnecter
			</button>
		</Screen>
	);
}

/** Politique « passkey obligatoire » : il faut en créer une avant d'aller plus loin. */
export function PasskeyRequired({ me }: { me: Me }) {
	const qc = useQueryClient();
	const logout = useLogout();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const add = async () => {
		setBusy(true);
		setError(null);
		try {
			await registerPasskey(deviceName());
			await qc.invalidateQueries();
		} catch (e) {
			setError(errorMessage(e));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Screen>
			<ShieldCheck size={48} className="text-primary" />
			<div>
				<h1 className="text-xl font-bold">Sécurise ton compte</h1>
				<p className="text-sm text-base-content/70 mt-1">
					{me.name.split(' ')[0]}, la maison demande une <b>passkey</b> : tu te connecteras avec ton empreinte (ou le code de ton téléphone), sans
					mot de passe. Ensuite, le mot de passe ne suffira plus pour entrer sur ton compte.
				</p>
			</div>
			{passkeysSupported() ? (
				<button className="btn btn-primary btn-lg w-full" onClick={add} disabled={busy}>
					{busy ? <span className="loading loading-spinner" /> : <Fingerprint />} Créer ma passkey
				</button>
			) : (
				<div className="alert alert-warning alert-soft text-sm">Ce navigateur ne gère pas les passkeys : ouvre l'appli dans Chrome sur ton téléphone.</div>
			)}
			{error && <div className="alert alert-error alert-soft text-sm w-full">{error}</div>}
			<button className="btn btn-ghost btn-sm" onClick={logout}>
				<LogOut size={14} /> Se déconnecter
			</button>
		</Screen>
	);
}
