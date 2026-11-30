import { registerSW } from 'virtual:pwa-register';

/**
 * Enregistre le service worker et garde l'appli installée à jour.
 *
 * Une PWA rouverte depuis l'écran d'accueil reprend souvent sans recharger la page : le navigateur ne
 * vérifie alors jamais s'il existe une nouvelle version. On vérifie donc à chaque retour au premier plan
 * (et toutes les heures). En mode `autoUpdate`, la page se recharge dès que la nouvelle version a pris
 * la main — en pratique juste après l'ouverture de l'appli.
 */
export function initPwa() {
	if (!('serviceWorker' in navigator)) return;
	registerSW({
		immediate: true,
		onRegisteredSW(_url, registration) {
			if (!registration) return;
			const check = () => {
				if (navigator.onLine) registration.update().catch(() => {});
			};
			document.addEventListener('visibilitychange', () => {
				if (document.visibilityState === 'visible') check();
			});
			window.setInterval(check, 60 * 60 * 1000);
		},
	});
}
