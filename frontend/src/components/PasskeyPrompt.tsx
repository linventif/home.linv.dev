import { useEffect, useState } from 'react';
import { Fingerprint, X } from 'lucide-react';
import { useAction } from '../lib/hooks';
import { deviceName, passkeysSupported, registerPasskey } from '../lib/passkey';
import type { Me } from '../lib/types';

const key = (userId: string) => `passkey-prompt-dismissed:${userId}`;

function isDismissed(userId: string): boolean {
	try {
		return localStorage.getItem(key(userId)) === '1';
	} catch {
		return false;
	}
}

/**
 * Invitation à ajouter une passkey, affichée une fois connecté tant que le compte n'en a aucune
 * et que l'appareil sait en créer une (empreinte, visage, code de verrouillage).
 */
export function PasskeyPrompt({ me }: { me: Me }) {
	const [dismissed, setDismissed] = useState(() => isDismissed(me.id));
	const [deviceOk, setDeviceOk] = useState(false);

	useEffect(() => {
		if (!passkeysSupported()) return;
		PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.()
			.then(setDeviceOk)
			.catch(() => setDeviceOk(false));
	}, []);

	const add = useAction(() => registerPasskey(deviceName()), {
		invalidate: [['me'], ['passkeys']],
		success: 'Passkey ajoutée : la prochaine fois, connecte-toi à l’empreinte 👆',
	});

	if (me.passkeys > 0 || dismissed || !deviceOk) return null;

	const later = () => {
		try {
			localStorage.setItem(key(me.id), '1');
		} catch {
			/* stockage indisponible : on masque juste pour cette session */
		}
		setDismissed(true);
	};

	return (
		<div className="card bg-primary text-primary-content shadow-md mb-4">
			<div className="card-body p-4 gap-3">
				<div className="flex items-start gap-3">
					<Fingerprint size={28} className="shrink-0 mt-0.5" />
					<div className="flex-1">
						<h2 className="font-semibold">Connecte-toi à l'empreinte</h2>
						<p className="text-sm opacity-90">
							Ajoute une passkey sur cet appareil : plus besoin de taper ton mot de passe, ton empreinte (ou le code du téléphone) suffit.
						</p>
					</div>
					<button className="btn btn-ghost btn-xs btn-circle text-primary-content hover:bg-white/15 border-0" onClick={later} aria-label="Masquer">
						<X size={16} />
					</button>
				</div>
				<div className="flex gap-2 justify-end">
					<button className="btn btn-sm btn-ghost text-primary-content hover:bg-white/15 border-0" onClick={later}>
						Plus tard
					</button>
					<button className="btn btn-sm bg-white text-primary border-0" onClick={() => add.mutate()} disabled={add.isPending}>
						{add.isPending ? <span className="loading loading-spinner loading-sm" /> : <Fingerprint size={16} />} Ajouter une passkey
					</button>
				</div>
			</div>
		</div>
	);
}
