import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bell, Check } from 'lucide-react';
import { get, post } from '../lib/api';
import { dayTime } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import type { CarNotification } from '../lib/types';
import { TripModal } from './TripModal';
import { ErrorBox } from './ui';

/** Les changements restent consultables même sans abonnement Web Push. */
export function CarNotifications() {
	const canSeeCars = useMe().data?.features.includes('cars') ?? false;
	const notices = useQuery({
		queryKey: ['car-notifications'],
		queryFn: () => get<CarNotification[]>('/car-notifications'),
		enabled: canSeeCars,
		refetchInterval: 30_000,
	});
	const [showRead, setShowRead] = useState(false);
	const [tripId, setTripId] = useState<string | null>(null);
	const read = useAction((id: string) => post(`/car-notifications/${id}/read`), { invalidate: [['car-notifications']] });
	if (!canSeeCars || notices.isPending) return null;
	if (notices.isError) return <ErrorBox error={notices.error} retry={() => notices.refetch()} />;
	if (notices.data.length === 0) return null;
	const unread = notices.data.filter((notice) => !notice.read_at);
	const visible = showRead ? notices.data : unread;
	return (
		<section className="card bg-base-100 border border-base-300 mb-4">
			<div className="card-body p-4 gap-3">
				<div className="flex items-center justify-between gap-3 flex-wrap">
					<h2 className="font-semibold flex items-center gap-2"><Bell size={18} /> Réservations de voiture {unread.length > 0 && <span className="badge badge-warning badge-sm">{unread.length} non lue{unread.length > 1 ? 's' : ''}</span>}</h2>
					<button className="btn btn-ghost btn-sm" onClick={() => setShowRead((value) => !value)}>{showRead ? 'Masquer les notifications lues' : 'Voir les notifications lues'}</button>
				</div>
				{visible.length === 0 && <p className="text-sm text-base-content/60">Aucun changement non lu.</p>}
				<ul className="space-y-3">
					{visible.map((notice) => (
						<li key={notice.id} className={`rounded-box p-3 ${notice.read_at ? 'bg-base-200/50' : 'bg-warning/10'}`}>
							<p className="font-medium text-sm">{notice.title}</p>
							<p className="text-sm mt-1 whitespace-pre-wrap">{notice.body}</p>
							<p className="text-xs text-base-content/60 mt-1">{dayTime(notice.created_at)}</p>
							<div className="flex flex-wrap gap-2 mt-2">
								<button className="btn btn-sm" onClick={() => { setTripId(notice.trip_id); if (!notice.read_at) read.mutate(notice.id); }}>Voir la réservation</button>
								{!notice.read_at && <button className="btn btn-ghost btn-sm" disabled={read.isPending} onClick={() => read.mutate(notice.id)}><Check size={16} /> Marquer comme lue</button>}
							</div>
						</li>
					))}
				</ul>
			</div>
			{tripId && <TripModal tripId={tripId} onClose={() => setTripId(null)} />}
		</section>
	);
}
