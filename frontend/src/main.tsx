import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router';
import { ApiError } from './lib/api';
import { ConfirmProvider } from './components/confirm';
import { ToastProvider } from './components/toast';
import { Broken } from './components/Broken';
import App from './App';
import { initPwa } from './lib/pwa';
import { houseFirst } from './lib/move';
import { applyTheme } from './lib/theme';
import './index.css';

const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 15_000,
			// Les données de la maison bougent : on rafraîchit quand l'appli revient au premier plan.
			refetchOnWindowFocus: true,
			retry: (count, e) => !(e instanceof ApiError && e.status < 500) && count < 2,
		},
	},
});

// Session expirée pendant l'utilisation : on renvoie vers l'écran de connexion.
queryClient.getQueryCache().subscribe((ev) => {
	const err = ev.query.state.error;
	if (ev.type !== 'updated' || !(err instanceof ApiError) || ev.query.queryKey[0] === 'me') return;
	if (err.status === 401) queryClient.setQueryData(['me'], null);
	// Appli verrouillée / passkey exigée : /auth/me renvoie l'état et l'écran correspondant s'affiche.
	if (err.code === 'locked' || err.code === 'passkey_required') queryClient.invalidateQueries({ queryKey: ['me'] });
});

applyTheme();
houseFirst();
initPwa();

createRoot(document.getElementById('root')!).render(
	<StrictMode>
		<Broken>
			<QueryClientProvider client={queryClient}>
				<ToastProvider>
					<ConfirmProvider>
						<BrowserRouter>
							<App />
						</BrowserRouter>
					</ConfirmProvider>
				</ToastProvider>
			</QueryClientProvider>
		</Broken>
	</StrictMode>,
);
