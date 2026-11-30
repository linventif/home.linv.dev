import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { ApiError, errorMessage, get } from './api';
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

export function useMembers() {
	return useQuery({ queryKey: ['users'], queryFn: () => get<Member[]>('/users'), staleTime: 5 * 60_000 });
}

/**
 * Mutation avec toasts et invalidation des requêtes liées.
 * `invalidate` : préfixes de clés à rafraîchir (ex. [['cars'], ['dashboard']]).
 */
export function useAction<TVars = void, TResult = unknown>(
	fn: (vars: TVars) => Promise<TResult>,
	opts: { invalidate?: QueryKey[]; success?: string | ((r: TResult) => string); onSuccess?: (r: TResult) => void } = {},
) {
	const qc = useQueryClient();
	const toast = useToast();
	return useMutation({
		mutationFn: fn,
		onSuccess: (r) => {
			for (const key of opts.invalidate ?? []) qc.invalidateQueries({ queryKey: key });
			const msg = typeof opts.success === 'function' ? opts.success(r) : opts.success;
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
