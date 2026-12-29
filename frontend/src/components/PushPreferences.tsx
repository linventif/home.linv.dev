import { useQuery } from '@tanstack/react-query';
import { Bell, BellOff, Send, Settings } from 'lucide-react';
import { get, post, put } from '../lib/api';
import { useAction, useMe } from '../lib/hooks';
import { callNative, isNativeApp } from '../lib/native';
import { enablePush, turnOffPush } from '../lib/push';
import { usePushSubscription } from '../lib/usePushSubscription';
import { ErrorBox, Loading } from './ui';

interface Preferences {
	events: { event: string; label: string; enabled: boolean }[];
	devices: number;
}

export function PushPreferences() {
	const me = useMe().data!;
	const prefs = useQuery({ queryKey: ['push', 'prefs'], queryFn: () => get<Preferences>('/push/prefs') });
	const subscription = usePushSubscription(me.id);
	const enable = useAction(() => enablePush(me.id), {
		invalidate: [['push']],
		success: 'Notifications activées sur cet appareil',
	});
	const disable = useAction(turnOffPush, { invalidate: [['push']], success: 'Notifications désactivées sur cet appareil' });
	const test = useAction(() => post('/push/test'), { success: 'Notification de test envoyée' });
	const save = useAction((body: Record<string, boolean>) => put('/push/prefs', body), { invalidate: [['push', 'prefs']] });
	const busy = enable.isPending || disable.isPending;
	const active = subscription.data?.enabled === true;
	const blocked = subscription.data?.permission === 'denied';

	return (
		<section className="card bg-base-100 border border-base-300">
			<div className="card-body p-4 gap-3">
				<h2 className="font-semibold flex items-center gap-2"><Bell size={18} /> Notifications</h2>
				<p className="text-sm text-base-content/70">
					Reçois les nouvelles de la maison même quand l’appli est fermée. L’activation se fait sur chaque appareil ; tes choix ci-dessous s’appliquent à tous.
				</p>
				<p className="text-xs text-base-content/60">
					Le son dépend des réglages de notification du téléphone. Sur Android, choisis Alertes si les notifications arrivent silencieusement.
				</p>
				{isNativeApp && (
					<button className="btn btn-sm self-start" onClick={() => void callNative('push.settings')}>
						<Settings size={16} /> Son et réglages du téléphone
					</button>
				)}
				{subscription.isPending ? (
					<Loading label="Vérification de cet appareil…" />
				) : subscription.isError ? (
					<ErrorBox error={subscription.error} retry={() => subscription.refetch()} />
				) : !subscription.data.supported ? (
					<p className="text-sm text-base-content/70">{subscription.data.needsInstallation ? 'Dans Safari, touche Partager puis « Sur l’écran d’accueil ». Ouvre ensuite Maison depuis son icône pour activer les notifications.' : 'Notifications indisponibles dans ce navigateur. Ouvre Maison dans un navigateur compatible pour les activer.'}</p>
				) : (
					<>
						<p className="text-sm font-medium">{active ? 'Activées sur cet appareil' : 'Désactivées sur cet appareil'}</p>
						{blocked && <p className="text-sm text-warning">Autorise les notifications pour cette appli dans les réglages du {isNativeApp ? 'téléphone' : 'navigateur'}, puis reviens ici.</p>}
						<div className="flex flex-wrap gap-2">
							{active ? (
								<button className="btn btn-sm" onClick={() => disable.mutate()} disabled={busy}><BellOff size={16} /> Désactiver sur cet appareil</button>
							) : (
								<button className="btn btn-primary btn-sm" onClick={() => enable.mutate(undefined, { onError: () => { void subscription.refetch(); } })} disabled={busy || blocked}>
									{enable.isPending ? <span className="loading loading-spinner loading-sm" /> : <Bell size={16} />} Activer sur cet appareil
								</button>
							)}
							{active && <button className="btn btn-sm btn-soft" onClick={() => test.mutate()} disabled={busy || test.isPending}><Send size={16} /> Envoyer un test</button>}
						</div>
					</>
				)}
				{prefs.isPending ? <Loading /> : prefs.isError ? <ErrorBox error={prefs.error} retry={() => prefs.refetch()} /> : (
					<>
						<p className="text-xs text-base-content/60">{prefs.data.devices} appareil{prefs.data.devices > 1 ? 's' : ''} abonné{prefs.data.devices > 1 ? 's' : ''} à ton compte.</p>
						<div className="divider my-0" />
						{prefs.data.events.map((event) => (
							<label key={event.event} className="flex items-center justify-between gap-3 text-sm cursor-pointer">
								<span>{event.label}</span>
								<input type="checkbox" className="toggle toggle-sm toggle-primary shrink-0" checked={event.enabled} disabled={save.isPending} onChange={(e) => save.mutate({ [event.event]: e.target.checked })} />
							</label>
						))}
					</>
				)}
			</div>
		</section>
	);
}
