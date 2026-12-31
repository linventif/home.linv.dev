import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

export default defineConfig({
	site: 'https://maison.linv.dev',
	integrations: [react()],
	trailingSlash: 'ignore',
	i18n: { defaultLocale: 'en', locales: ['en', 'fr'] },
	build: { assets: '_site' },
	devToolbar: { enabled: false },
	vite: {
		build: { assetsInlineLimit: 0 },
		resolve: { dedupe: ['react', 'react-dom'] },
		server: { fs: { allow: ['..'] } },
	},
});
