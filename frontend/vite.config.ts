import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
	plugins: [
		react(),
		tailwindcss(),
		VitePWA({
			registerType: 'autoUpdate',
			// Enregistrement fait par src/lib/pwa.ts (vérification des mises à jour au retour au premier plan).
			injectRegister: false,
			includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
			manifest: {
				id: '/',
				name: 'Maison',
				short_name: 'Maison',
				description: 'Voitures, courses, agenda et salon de la maison',
				lang: 'fr',
				start_url: '/',
				scope: '/',
				// Permet à Chrome de retrouver l'installation de Maison depuis un onglet du site.
				related_applications: [{ platform: 'webapp', url: '/manifest.webmanifest', id: 'https://home.linv.dev/' }],
				prefer_related_applications: false,
				display: 'standalone',
				orientation: 'portrait',
				background_color: '#f6efe4',
				theme_color: '#f6efe4',
				icons: [
					{ src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
					{ src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
					{ src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
				],
				shortcuts: [
					{ name: 'Prendre une voiture', url: '/cars', icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
					{ name: 'Dire ce qui ne va pas', url: '/issues?new=1', icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
					{ name: 'Liste de courses', url: '/shopping', icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
				],
			},
			workbox: {
				// L'API n'est jamais mise en cache par le service worker : données toujours fraîches.
				navigateFallbackDenylist: [/^\/api\//, /^\/app\//, /^\/\.well-known\//, /^\/fr(\/|$)/],
				// La nouvelle version prend la main tout de suite (la page se recharge, cf. src/lib/pwa.ts).
				skipWaiting: true,
				clientsClaim: true,
				cleanupOutdatedCaches: true,
				// Affichage des notifications push (public/push-sw.js).
				importScripts: ['push-sw.js'],
				globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
				// Only shown in the icon picker.
				globIgnores: ['icons/**'],
			},
		}),
	],
	server: {
		port: 5173,
		proxy: { '/api': 'http://127.0.0.1:8080' },
	},
	build: { chunkSizeWarningLimit: 800 },
});
