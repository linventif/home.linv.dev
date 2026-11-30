import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router';
import { ApiError } from './lib/api';
import { ToastProvider } from './components/toast';
import App from './App';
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
	if (ev.type === 'updated' && err instanceof ApiError && err.status === 401 && ev.query.queryKey[0] !== 'me') {
		queryClient.setQueryData(['me'], null);
	}
});

createRoot(document.getElementById('root')!).render(
	<StrictMode>
		<QueryClientProvider client={queryClient}>
			<ToastProvider>
				<BrowserRouter>
					<App />
				</BrowserRouter>
			</ToastProvider>
		</QueryClientProvider>
	</StrictMode>,
);
