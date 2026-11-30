import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { pushEnabledFor, pushNeedsInstallation, pushSupported } from './push';

/** État commun à l'accueil et au profil, revérifié au retour dans l'appli et après une permission. */
export function usePushSubscription(userId: string) {
	const subscription = useQuery({
		queryKey: ['push', 'subscription', userId],
		queryFn: async () => {
			const needsInstallation = pushNeedsInstallation();
			const supported = pushSupported() && !needsInstallation;
			return {
				enabled: supported && await pushEnabledFor(userId),
				supported,
				permission: 'Notification' in window ? Notification.permission : 'default',
				needsInstallation,
			};
		},
		staleTime: 0,
		refetchOnWindowFocus: 'always',
		refetchOnReconnect: 'always',
		retry: false,
	});
	const { refetch } = subscription;

	useEffect(() => {
		let permissionStatus: PermissionStatus | undefined;
		let disposed = false;
		const refresh = () => { void refetch(); };
		const visible = () => { if (document.visibilityState === 'visible') refresh(); };
		window.addEventListener('focus', refresh);
		document.addEventListener('visibilitychange', visible);
		// Safari peut ne pas exposer cette permission : les événements ci-dessus restent disponibles.
		void navigator.permissions?.query({ name: 'notifications' }).then((status) => {
			if (disposed) return;
			permissionStatus = status;
			status.addEventListener('change', refresh);
		}).catch(() => {});
		return () => {
			disposed = true;
			window.removeEventListener('focus', refresh);
			document.removeEventListener('visibilitychange', visible);
			permissionStatus?.removeEventListener('change', refresh);
		};
	}, [userId, refetch]);

	return subscription;
}
