import { get, post } from './api';
import { callNative, isNativeApp } from './native';

type NativePush = { permission: NotificationPermission; subscription: PushSubscriptionJSON | null };

export const pushSupported = () => isNativeApp || webPushSupported();

const webPushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Sur iPhone/iPad, les notifications sont accessibles depuis l'appli installée. */
export function pushNeedsInstallation(): boolean {
	const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
	return ios && !standalone;
}

const OWNER_KEY = 'home-push-user';
/** Notifications coupées à la main dans l'appli Android : ne pas les réactiver à chaque ouverture. */
const OFF_KEY = 'home-push-off';

/** Un abonnement est propre au navigateur ; il doit être réactivé lors d'un changement de compte. */
export async function pushEnabledFor(userId: string): Promise<boolean> {
	if (isNativeApp) {
		const { permission, subscription } = await callNative<NativePush>('push.status');
		return !!subscription && localStorage.getItem(OWNER_KEY) === userId && permission === 'granted';
	}
	const sub = await currentSubscription();
	return !!sub && localStorage.getItem(OWNER_KEY) === userId && Notification.permission === 'granted';
}

export async function pushPermission(): Promise<NotificationPermission> {
	if (isNativeApp) return (await callNative<NativePush>('push.status')).permission;
	return 'Notification' in window ? Notification.permission : 'default';
}

/** À la reconnexion, ne laisse pas un autre compte recevoir les notifications du précédent. */
export async function reconcilePushAccount(userId: string | null): Promise<void> {
	if (isNativeApp) {
		if (localStorage.getItem(OWNER_KEY) && localStorage.getItem(OWNER_KEY) !== userId) await disablePush();
		return;
	}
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
	if (!webPushSupported()) return null;
	const reg = await navigator.serviceWorker.getRegistration();
	return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Demande la permission, abonne ce téléphone et l'enregistre côté serveur. */
export async function enablePush(userId: string): Promise<void> {
	if (isNativeApp) return enableNativePush(userId);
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

async function enableNativePush(userId: string): Promise<void> {
	const { public_key } = await get<{ public_key: string }>('/push/key');
	const { permission, subscription } = await callNative<NativePush>('push.enable', { vapid: public_key });
	if (permission !== 'granted' || !subscription) throw new Error('Notifications refusées : autorise-les dans les réglages du téléphone pour Maison');
	await post('/push/subscribe', subscription);
	localStorage.setItem(OWNER_KEY, userId);
	localStorage.removeItem(OFF_KEY);
}

/**
 * Appli Android : les notifications sont actives d'office, il suffit d'accepter la demande du téléphone.
 * Refait à chaque ouverture : Google peut changer l'adresse d'un téléphone, et le hub oublie un appareil dès que
 * sa session se termine. Un navigateur, lui, redonne seulement l'abonnement qu'il avait déjà.
 */
export async function autoEnablePush(userId: string): Promise<void> {
	if (!isNativeApp) {
		if (await pushEnabledFor(userId)) await post('/push/subscribe', (await currentSubscription())?.toJSON());
		return;
	}
	if (localStorage.getItem(OFF_KEY) || (await pushPermission()) === 'denied') return;
	await enableNativePush(userId);
}

/** Coupe les notifications sur cet appareil jusqu'à ce qu'on les réactive. */
export async function turnOffPush(): Promise<void> {
	await disablePush();
	if (isNativeApp) localStorage.setItem(OFF_KEY, '1');
}

export async function disablePush(): Promise<void> {
	if (isNativeApp) {
		const { subscription } = await callNative<NativePush>('push.status');
		await callNative('push.disable');
		localStorage.removeItem(OWNER_KEY);
		if (subscription) await post('/push/unsubscribe', { endpoint: subscription.endpoint }).catch(() => {});
		return;
	}
	const sub = await currentSubscription();
	if (!sub) return;
	await sub.unsubscribe();
	localStorage.removeItem(OWNER_KEY);
	// Le navigateur a déjà arrêté les notifications. Un abonnement périmé sera aussi nettoyé à l'envoi
	// si le serveur est indisponible ou si la session est verrouillée lors de la déconnexion.
	await post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
}
