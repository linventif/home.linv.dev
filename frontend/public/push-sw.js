// Chargé par le service worker généré (workbox importScripts) : affichage des notifications push.
self.addEventListener('push', (event) => {
	let data = {};
	try {
		data = event.data ? event.data.json() : {};
	} catch {
		data = { body: event.data ? event.data.text() : '' };
	}
	event.waitUntil(
		self.registration.showNotification(data.title || 'Maison', {
			body: data.body || '',
			// Le téléphone reste maître du son (mode silencieux, Ne pas déranger, réglages de l'appli).
			silent: false,
			tag: data.tag || undefined,
			renotify: Boolean(data.tag),
			// Les alertes IoT restent visibles jusqu'à interaction sur les plateformes compatibles.
			requireInteraction: data.requireInteraction === true,
			icon: '/pwa-192.png',
			badge: '/badge-96.png',
			data: { url: data.url || '/' },
		}),
	);
});

// Appui sur la notification : ouvre la page concernée (dans l'appli si elle est déjà ouverte).
self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
	event.waitUntil(
		self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
			for (const client of list) {
				if (client.url.startsWith(self.location.origin) && 'focus' in client) {
					return client.navigate(url).then((c) => (c || client).focus());
				}
			}
			return self.clients.openWindow(url);
		}),
	);
});
