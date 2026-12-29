import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Archive, Pencil, Trash2 } from 'lucide-react';
import { useConfirm } from '../components/confirm';
import { del, get, patch } from '../lib/api';
import { dayTime, range } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import type { CarWithStatus, Trip } from '../lib/types';
import { CarCard } from '../components/CarCard';
import { CarEnergyStatus } from '../components/CarEnergyStatus';
import { TripModal, TripPriority } from '../components/TripModal';
import { Avatar, Empty, ErrorBox, Loading } from '../components/ui';
import { CarFormModal } from './Cars';

const STATUS: Record<string, string> = { planned: 'Réservée', ongoing: 'En cours', done: 'Terminé', cancelled: 'Annulée' };

export default function CarDetail() {
	const ask = useConfirm();
	const { id } = useParams();
	const nav = useNavigate();
	const me = useMe().data!;
	const car = useQuery({ queryKey: ['car', id], queryFn: () => get<CarWithStatus>(`/cars/${id}`) });
	const trips = useQuery({ queryKey: ['trips', 'car', id], queryFn: () => get<Trip[]>(`/cars/${id}/trips?limit=50`) });
	const [editing, setEditing] = useState(false);
	const [detailTripId, setDetailTripId] = useState<string | null>(null);

	const archive = useAction(() => patch(`/cars/${id}`, { archived: !car.data?.archived }), {
		invalidate: [['cars'], ['car'], ['dashboard']],
		success: car.data?.archived ? 'Voiture réactivée' : 'Voiture archivée',
	});
	const remove = useAction(() => del(`/cars/${id}`), {
		invalidate: [['cars'], ['dashboard']],
		success: 'Voiture supprimée',
		onSuccess: () => nav('/cars'),
	});

	if (car.isPending) return <Loading />;
	if (car.isError) return <ErrorBox error={car.error} />;
	const c = car.data;
	const done = trips.data?.filter((t) => t.status === 'done' && t.km_start != null && t.km_end != null) ?? [];
	const totalKm = done.reduce((s, t) => s + (t.km_end! - t.km_start!), 0);

	return (
		<div className="flex flex-col gap-4">
			<div className="flex items-center justify-between">
				<Link to="/cars" className="btn btn-ghost btn-sm">
					<ArrowLeft size={16} /> Voitures
				</Link>
				<div className="flex gap-1">
					<button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
						<Pencil size={16} /> Modifier
					</button>
					<button className="btn btn-ghost btn-sm" onClick={() => archive.mutate()} title={c.archived ? 'Réactiver' : 'Archiver'}>
						<Archive size={16} />
					</button>
					{me.role === 'admin' && (
						<button
							className="btn btn-ghost btn-sm text-error"
							title="Supprimer"
							onClick={() => ask(`Supprimer définitivement ${c.name} et tout son historique ?`, () => remove.mutate())}
						>
							<Trash2 size={16} />
						</button>
					)}
				</div>
			</div>

			{c.archived && <div className="alert alert-soft">Cette voiture est archivée.</div>}
			<CarCard car={c} />
			{c.notes && (
				<div className="card bg-base-100 border border-base-300">
					<div className="card-body p-4 text-sm whitespace-pre-wrap">{c.notes}</div>
				</div>
			)}

			<div className="flex items-baseline justify-between mt-2">
				<h2 className="font-semibold text-lg">Historique</h2>
				{totalKm > 0 && <span className="text-sm text-base-content/60">{totalKm.toLocaleString('fr-FR')} km relevés</span>}
			</div>
			{trips.isPending && <Loading />}
			{trips.data?.length === 0 && <Empty icon="🛣️" title="Aucun trajet pour l'instant" />}
			<ul className="list bg-base-100 rounded-box border border-base-300">
				{trips.data?.map((t) => (
					<li key={t.id} className="list-row items-center">
						<Avatar userId={t.user_id} name={t.user_name} color={t.user_color} />
						<div className="min-w-0">
							<div className="font-medium">
								{t.user_name}
								{t.destination && <span className="text-base-content/60 font-normal"> · {t.destination}</span>}
							</div>
							<div className="text-xs text-base-content/60">
								{t.status === 'done' && t.returned_at ? range(t.start_at, t.returned_at) : `${dayTime(t.start_at)}${t.end_at ? ` → ${dayTime(t.end_at)}` : ''}`}
								{t.km_start != null && t.km_end != null && ` · ${(t.km_end - t.km_start).toLocaleString('fr-FR')} km`}
							</div>
							{t.note && <div className="text-xs mt-0.5 italic text-base-content/70">{t.note}</div>}
							{t.reason && <p className="text-sm mt-1">{t.reason} <TripPriority priority={t.priority} /></p>}
							{t.public_transport_impossible && <p className="text-sm text-base-content/70 mt-1">Transports en commun impossibles</p>}
							{t.cancellation_reason && <p className="text-sm text-warning mt-1">{t.cancellation_reason}</p>}
							{t.status === 'done' && <CarEnergyStatus trip={t} className="mt-1" />}
							<button className="btn btn-ghost btn-xs mt-1" onClick={() => setDetailTripId(t.id)}>Voir les détails</button>
						</div>
						<div className="flex items-center gap-1">
							<span className={`badge badge-sm ${t.status === 'ongoing' ? 'badge-warning' : t.status === 'planned' ? 'badge-info' : 'badge-ghost'}`}>
								{STATUS[t.status]}
							</span>
						</div>
					</li>
				))}
			</ul>
			{editing && <CarFormModal open onClose={() => setEditing(false)} car={c} />}
			{detailTripId && <TripModal tripId={detailTripId} onClose={() => setDetailTripId(null)} />}
		</div>
	);
}
