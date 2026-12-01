import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Check, TriangleAlert } from 'lucide-react';
import { get, post } from '../lib/api';
import { fmt } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import type { IotAlert } from '../lib/types';
import { ErrorBox, Loading } from './ui';

/** Alertes communes à tous les membres, indépendamment de l'accès à la maison connectée. */
export function useIotAlerts() {
	const me = useMe().data!;
	return useQuery({
		queryKey: ['iot-alerts', me.id],
		queryFn: () => get<IotAlert[]>('/iot-alerts'),
		refetchInterval: 10_000,
	});
}

export function IotAlerts({ query, showHistory = false }: { query: ReturnType<typeof useIotAlerts>; showHistory?: boolean }) {
	const me = useMe().data!;
	const active = (query.data ?? []).filter((alert) => !alert.resolved_at);
	const resolved = (query.data ?? []).filter((alert) => alert.resolved_at).slice(0, 20);
	const resolve = useAction((id: string) => post(`/iot-alerts/${id}/resolve`), {
		invalidate: [['iot-alerts'], ['activity']],
		success: 'Alerte marquée comme réglée',
	});
	const markResolved = (alert: IotAlert) => {
		if (confirm(`Marquer « ${alert.title} » comme réglée après vérification sur place ?\n\nCela ne commande ni n’arrête l’appareil.`)) resolve.mutate(alert.id);
	};
	if (query.isSuccess && active.length === 0 && !showHistory) return null;

	return (
		<section id="iot-alerts" className="min-w-0 flex flex-col gap-3 mb-4 scroll-mt-20" aria-label="Alertes des appareils">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 className="font-semibold text-lg">Alertes des appareils</h2>
				{!showHistory && me.features.includes('house') && <Link to="/house#iot-alerts" className="btn btn-ghost btn-xs">Voir Maison connectée</Link>}
			</div>
			{query.isPending && <Loading label="Vérification des alertes…" />}
			{query.isError && (
				<div className="min-w-0 flex flex-col gap-2">
					<p className="text-sm text-warning">Impossible de vérifier les alertes des appareils.</p>
					<ErrorBox error={query.error} retry={() => { void query.refetch(); }} />
				</div>
			)}
			{active.map((alert) => (
				<article key={alert.id} id={`iot-alert-${alert.id}`} role="alert" className="min-w-0 rounded-box border-2 border-error bg-error/10 p-4 flex flex-col gap-3 scroll-mt-20">
					<div className="flex items-start gap-3">
						<TriangleAlert size={24} className="text-error shrink-0" />
						<div className="min-w-0 flex-1">
							<h3 className="font-bold text-lg break-words">{alert.title}</h3>
							<p className="text-sm font-medium break-words">{alert.device_name}</p>
						</div>
						<span className="badge badge-error badge-sm shrink-0">À vérifier</span>
					</div>
					{alert.body && <p className="text-sm whitespace-pre-wrap break-words">{alert.body}</p>}
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="text-xs text-base-content/70">
							Dernière détection : <AlertTime value={alert.last_triggered_at} />
							{alert.trigger_count > 1 && <span> · {alert.trigger_count} détections</span>}
						</div>
						<button type="button" className="btn btn-error btn-sm h-auto min-h-8 py-2 whitespace-normal" disabled={resolve.isPending} onClick={() => markResolved(alert)}>
							{resolve.isPending && resolve.variables === alert.id ? <span className="loading loading-spinner loading-xs" /> : <Check size={16} />} Marquer comme réglée
						</button>
					</div>
					{resolve.isError && resolve.variables === alert.id && <ErrorBox error={resolve.error} retry={() => markResolved(alert)} />}
				</article>
			))}
			{showHistory && query.isSuccess && active.length === 0 && <p className="text-sm text-base-content/60">Aucune alerte en cours.</p>}
			{showHistory && resolved.length > 0 && (
				<div className="min-w-0 flex flex-col gap-2">
					<h3 className="font-semibold">Alertes réglées récemment</h3>
					<ul className="min-w-0 flex flex-col gap-2">
						{resolved.map((alert) => (
							<li key={alert.id} id={`iot-alert-${alert.id}`} className="min-w-0 rounded-box border border-base-300 bg-base-100 p-3 scroll-mt-20">
								<div className="flex items-start justify-between gap-2">
									<div className="min-w-0"><p className="font-medium break-words">{alert.title}</p><p className="text-sm text-base-content/60 break-words">{alert.device_name}</p></div>
									<span className="badge badge-success badge-soft badge-sm shrink-0">Réglée</span>
								</div>
								{alert.body && <p className="text-sm mt-1 whitespace-pre-wrap break-words">{alert.body}</p>}
								<p className="text-xs text-base-content/60 mt-2">Réglée le <AlertTime value={alert.resolved_at!} /> · Détectée le <AlertTime value={alert.created_at} /></p>
							</li>
						))}
					</ul>
				</div>
			)}
		</section>
	);
}

function AlertTime({ value }: { value: string }) {
	return <time dateTime={value}>{fmt(value, 'dd/MM/yyyy HH:mm:ss')}</time>;
}
