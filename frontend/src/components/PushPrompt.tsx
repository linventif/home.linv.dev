import { Bell } from 'lucide-react';
import { Link } from 'react-router';
import { useAction, useMe } from '../lib/hooks';
import { callNative, isNativeApp } from '../lib/native';
import { Thing } from './Thing';
import { enablePush } from '../lib/push';
import { usePushSubscription } from '../lib/usePushSubscription';

export function PushPrompt() {
	const me = useMe().data!;
	const subscription = usePushSubscription(me.id);
	const enable = useAction(() => enablePush(me.id), {
		invalidate: [['push']],
		success: 'Notifications activées sur cet appareil',
	});
	if (subscription.isPending || subscription.data?.enabled) return null;

	const state = subscription.data;
	const blocked = state?.supported && state.permission === 'denied';
	const needsInstallation = state?.needsInstallation;
	const unavailable = state && !state.supported;
	const title = blocked ? 'Notifications bloquées' : needsInstallation ? 'Installe l’appli pour être prévenu' : unavailable ? 'Notifications indisponibles' : 'Active les notifications';

	return (
		<section className="card paper hot" aria-label="Notifications">
			<div className="card-body p-4 gap-3">
				<h2 className="text-xl flex items-center gap-2"><Thing name="mailbox" size={36} /> {title}</h2>
				<p className="text-sm text-base-content/70">
					{blocked ? `Autorise les notifications pour Maison dans les réglages de ton ${isNativeApp ? 'téléphone' : 'navigateur'}, puis reviens ici.`
						: needsInstallation ? 'Dans Safari, touche Partager puis « Sur l’écran d’accueil ». Ouvre ensuite Maison depuis son icône pour activer les notifications.'
							: unavailable ? 'Ouvre Maison dans un navigateur compatible pour activer les notifications. Tu peux aussi retrouver ces réglages dans ton profil.'
								: 'Sois prévenu quand quelque chose t’attend, même quand l’appli est fermée.'}
				</p>
				{subscription.isError && <p role="alert" className="text-sm text-warning">Impossible de vérifier les notifications sur cet appareil.</p>}
				<div className="flex flex-wrap gap-2">
					{subscription.isError ? (
						<button className="btn btn-sm" onClick={() => subscription.refetch()} disabled={subscription.isFetching}>Réessayer</button>
					) : blocked && isNativeApp ? (
						<button className="btn btn-primary btn-sm" onClick={() => void callNative('push.settings')}><Bell size={16} /> Ouvrir les réglages</button>
					) : blocked ? (
						<button className="btn btn-sm" onClick={() => subscription.refetch()} disabled={subscription.isFetching}>Vérifier à nouveau</button>
					) : state?.supported && (
						<button className="btn btn-primary btn-sm" onClick={() => enable.mutate(undefined, { onError: () => { void subscription.refetch(); } })} disabled={enable.isPending}>
							{enable.isPending ? <span className="loading loading-spinner loading-sm" /> : <Bell size={16} />} Activer les notifications
						</button>
					)}
					<Link to="/profile" className="btn btn-sm btn-ghost">Réglages du profil</Link>
				</div>
			</div>
		</section>
	);
}
