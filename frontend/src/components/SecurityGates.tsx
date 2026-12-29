import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Fingerprint, Lock, LogOut } from 'lucide-react';
import { errorMessage } from '../lib/api';
import { deviceName, passkeysSupported, registerPasskey, verifyWithPasskey } from '../lib/passkey';
import { useLogout } from '../lib/hooks';
import type { Me } from '../lib/types';
import { Porch } from './Porch';
import { Thing } from './Thing';
import { Avatar } from './ui';

function Screen({ children }: { children: React.ReactNode }) {
	return (
		<Porch open={false}>
			<div className="paper">
				<div className="card-body items-center text-center gap-4">{children}</div>
			</div>
		</Porch>
	);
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
				<Avatar userId={me.id} avatarAt={me.avatar_at} face={me.face} name={me.name} color={me.color} size="xl" />
				<span className="absolute -bottom-1 -right-1 bg-base-100 rounded-full p-1 shadow">
					<Lock size={16} />
				</span>
			</div>
			<div>
				<h1 className="text-3xl leading-none">C’est bien toi ?</h1>
				<p className="text-sm text-base-content/70">{me.name.split(' ')[0]}, pose ton doigt pour rentrer.</p>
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
			<Thing name="key" size={72} />
			<div>
				<h1 className="text-3xl leading-none">Sécurise ton compte</h1>
				<p className="text-sm text-base-content/70 mt-1">
					{me.name.split(' ')[0]}, la maison demande ton <b>empreinte</b> : tu te connecteras avec ton empreinte (ou le code de ton téléphone), sans
					mot de passe. Ensuite, le mot de passe ne suffira plus pour entrer sur ton compte.
				</p>
			</div>
			{passkeysSupported() ? (
				<button className="btn btn-primary btn-lg w-full" onClick={add} disabled={busy}>
					{busy ? <span className="loading loading-spinner" /> : <Fingerprint />} Activer mon empreinte
				</button>
			) : (
				<div className="alert alert-warning alert-soft text-sm">Ce navigateur ne sait pas lire l’empreinte : ouvre l'appli dans Chrome sur ton téléphone.</div>
			)}
			{error && <div className="alert alert-error alert-soft text-sm w-full">{error}</div>}
			<button className="btn btn-ghost btn-sm" onClick={logout}>
				<LogOut size={14} /> Se déconnecter
			</button>
		</Screen>
	);
}
