import {
	browserSupportsWebAuthn,
	startAuthentication,
	startRegistration,
	type PublicKeyCredentialCreationOptionsJSON,
	type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { post } from './api';

export const passkeysSupported = () => browserSupportsWebAuthn();

/** Connexion par passkey (identifiant découvrable : le téléphone propose le compte). */
export async function loginWithPasskey(): Promise<void> {
	const { challenge_id, options } = await post<{ challenge_id: string; options: PublicKeyCredentialRequestOptionsJSON }>(
		'/auth/passkey/start',
	);
	const credential = await startAuthentication({ optionsJSON: options });
	await post('/auth/passkey/finish', { challenge_id, credential });
}

/** Ajoute une passkey au compte connecté (empreinte / code du téléphone, clé de sécurité…). */
export async function registerPasskey(name: string): Promise<void> {
	const { challenge_id, options } = await post<{ challenge_id: string; options: PublicKeyCredentialCreationOptionsJSON }>(
		'/account/passkeys/start',
		{ name },
	);
	const credential = await startRegistration({ optionsJSON: options });
	await post('/account/passkeys/finish', { challenge_id, credential });
}

export function deviceName(): string {
	const ua = navigator.userAgent;
	if (/Android/i.test(ua)) return ua.match(/Android[^;]*;\s*([^;)]+?)(?: Build\/|[;)])/)?.[1]?.trim() || 'Téléphone Android';
	if (/iPhone/i.test(ua)) return 'iPhone';
	if (/iPad/i.test(ua)) return 'iPad';
	if (/Windows/i.test(ua)) return 'PC Windows';
	if (/Mac OS/i.test(ua)) return 'Mac';
	if (/Linux/i.test(ua)) return 'PC Linux';
	return 'Passkey';
}

/** Vérification forte par passkey (empreinte / visage / code du téléphone) pour le compte connecté. */
export async function verifyWithPasskey(): Promise<void> {
	const { challenge_id, options } = await post<{ challenge_id: string; options: PublicKeyCredentialRequestOptionsJSON }>('/auth/verify/start');
	const credential = await startAuthentication({ optionsJSON: options });
	await post('/auth/verify/finish', { challenge_id, credential });
}
