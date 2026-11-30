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
			includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
			manifest: {
				id: '/',
				name: 'Maison — hub familial',
				short_name: 'Maison',
				description: 'Voitures, agenda, notes et signalements de la maison',
				lang: 'fr',
				start_url: '/',
				scope: '/',
				display: 'standalone',
				orientation: 'portrait',
				background_color: '#0f172a',
				theme_color: '#4f46e5',
				icons: [
					{ src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
					{ src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
					{ src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
				],
				shortcuts: [
					{ name: 'Prendre une voiture', url: '/cars', icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
					{ name: 'Signaler un problème', url: '/issues?new=1', icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
					{ name: 'Liste de courses', url: '/shopping', icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
				],
			},
			workbox: {
				// L'API n'est jamais mise en cache par le service worker : données toujours fraîches.
				navigateFallbackDenylist: [/^\/api\//],
				globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
			},
		}),
	],
	server: {
		port: 5173,
		proxy: { '/api': 'http://127.0.0.1:8080' },
	},
	build: { chunkSizeWarningLimit: 800 },
});
