import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { ApiError, errorMessage, get, post } from './api';
import { disablePush } from './push';
import type { Me, Member } from './types';
import { useToast } from '../components/toast';

/** Utilisateur connecté, ou `null` si la session est absente/expirée. */
export function useMe() {
	return useQuery({
		queryKey: ['me'],
		queryFn: async () => {
			try {
				return await get<Me>('/auth/me');
			} catch (e) {
				if (e instanceof ApiError && e.status === 401) return null;
				throw e;
			}
		},
		staleTime: 60_000,
	});
}

/** Signs out, then reloads from the home page so that nothing of the previous session stays on screen or in memory. */
export function useLogout() {
	const toast = useToast();
	return async () => {
		try {
			await disablePush();
			await post('/auth/logout');
		} catch (e) {
			// 401: the session was already gone.
			if (!(e instanceof ApiError && e.status === 401)) {
				toast(errorMessage(e), 'error');
				return;
			}
		}
		window.location.replace('/');
	};
}

export function useMembers() {
	return useQuery({ queryKey: ['users'], queryFn: () => get<Member[]>('/users'), staleTime: 5 * 60_000 });
}

/**
 * Mutation avec toasts et invalidation des requêtes liées.
 * `invalidate` : préfixes de clés à rafraîchir (ex. [['cars'], ['dashboard']]).
 */
export function useAction<TVars = void, TResult = unknown>(
	fn: (vars: TVars) => Promise<TResult>,
	opts: { invalidate?: QueryKey[]; success?: string | ((r: TResult, vars: TVars) => string); onSuccess?: (r: TResult) => void } = {},
) {
	const qc = useQueryClient();
	const toast = useToast();
	return useMutation({
		mutationFn: fn,
		onSuccess: (r, vars) => {
			for (const key of opts.invalidate ?? []) qc.invalidateQueries({ queryKey: key });
			const msg = typeof opts.success === 'function' ? opts.success(r, vars) : opts.success;
			if (msg) toast(msg);
			opts.onSuccess?.(r);
		},
		onError: (e) => {
			// Verrou / passkey exigée : l'écran dédié prend le relais, pas besoin de toast.
			if (e instanceof ApiError && (e.code === 'locked' || e.code === 'passkey_required')) {
				qc.invalidateQueries({ queryKey: ['me'] });
				return;
			}
			toast(errorMessage(e), 'error');
		},
	});
}
