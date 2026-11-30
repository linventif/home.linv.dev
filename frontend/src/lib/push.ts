import { get, post } from './api';

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Sur iPhone/iPad, les notifications sont accessibles depuis l'appli installée. */
export function pushNeedsInstallation(): boolean {
	const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
	return ios && !standalone;
}

const OWNER_KEY = 'home-push-user';

/** Un abonnement est propre au navigateur ; il doit être réactivé lors d'un changement de compte. */
export async function pushEnabledFor(userId: string): Promise<boolean> {
	const sub = await currentSubscription();
	return !!sub && localStorage.getItem(OWNER_KEY) === userId && Notification.permission === 'granted';
}

/** À la reconnexion, ne laisse pas un autre compte recevoir les notifications du précédent. */
export async function reconcilePushAccount(userId: string | null): Promise<void> {
	if (!pushSupported()) return;
	const sub = await currentSubscription();
	if (sub && (!userId || localStorage.getItem(OWNER_KEY) !== userId)) {
		await sub.unsubscribe();
		localStorage.removeItem(OWNER_KEY);
	}
}

function keyToBytes(base64url: string): Uint8Array<ArrayBuffer> {
	const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
	const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
	const out = new Uint8Array(new ArrayBuffer(raw.length));
	for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
	return out;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
	if (!pushSupported()) return null;
	const reg = await navigator.serviceWorker.getRegistration();
	return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Demande la permission, abonne ce téléphone et l'enregistre côté serveur. */
export async function enablePush(userId: string): Promise<void> {
	if (!pushSupported() || pushNeedsInstallation()) throw new Error('Notifications non disponibles sur ce navigateur (sur iPhone : installe d’abord l’appli sur l’écran d’accueil)');
	if (Notification.permission === 'denied') throw new Error('Notifications refusées : autorise-les dans les réglages du téléphone pour cette appli');
	const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
	if (permission === 'denied') throw new Error('Notifications refusées : autorise-les dans les réglages du téléphone pour cette appli');
	if (permission !== 'granted') throw new Error('Notifications non activées : tu peux réessayer avec le bouton Activer.');
	const reg = await navigator.serviceWorker.getRegistration();
	if (!reg?.active) throw new Error('L’appli prépare les notifications : recharge la page, puis réessaie');
	const { public_key } = await get<{ public_key: string }>('/push/key');
	let sub = await reg.pushManager.getSubscription();
	// Clé du serveur changée : on recrée l'abonnement.
	if (sub && sub.options.applicationServerKey) {
		const current = new Uint8Array(sub.options.applicationServerKey);
		const expected = keyToBytes(public_key);
		if (current.length !== expected.length || current.some((b, i) => b !== expected[i])) {
			await sub.unsubscribe();
			sub = null;
		}
	}
	sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(public_key) });
	await post('/push/subscribe', sub.toJSON());
	localStorage.setItem(OWNER_KEY, userId);
}

export async function disablePush(): Promise<void> {
	const sub = await currentSubscription();
	if (!sub) return;
	await sub.unsubscribe();
	localStorage.removeItem(OWNER_KEY);
	// Le navigateur a déjà arrêté les notifications. Un abonnement périmé sera aussi nettoyé à l'envoi
	// si le serveur est indisponible ou si la session est verrouillée lors de la déconnexion.
	await post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
}
