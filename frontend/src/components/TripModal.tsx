import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Bus, MapPin, Pencil, X } from 'lucide-react';
import { get, post } from '../lib/api';
import { fmt } from '../lib/format';
import { CAR_PRIORITIES } from '../lib/carPriority';
import { useAction, useMe } from '../lib/hooks';
import type { Trip } from '../lib/types';
import { EditTripModal, cancelQuestion } from './CarCard';
import { useConfirm } from './confirm';
import { Avatar, ErrorBox, Loading, Modal } from './ui';
import { CarEnergyStatus } from './CarEnergyStatus';
import { Thing } from './Thing';

const STATUS = { planned: 'Réservée', ongoing: 'En cours', done: 'Terminée', cancelled: 'Annulée' };
const KEYS = [['cars'], ['car'], ['dashboard'], ['trips'], ['trip'], ['activity']];

export function TripPriority({ priority }: { priority: Trip['priority'] }) {
	const p = CAR_PRIORITIES[priority];
	return <span className={`badge badge-sm ${p.badge}`}>Priorité {p.label.toLocaleLowerCase('fr-FR')}</span>;
}

/** Une fiche commune à l'agenda, aux voitures et aux liens de notification. */
export function TripModal({ tripId, onClose }: { tripId: string; onClose: () => void }) {
	const me = useMe().data!;
	const ask = useConfirm();
	const [linkedTrip, setLinkedTrip] = useState<{ source: string; id: string } | null>(null);
	const activeId = linkedTrip?.source === tripId ? linkedTrip.id : tripId;
	const trip = useQuery({ queryKey: ['trip', activeId], queryFn: () => get<Trip>(`/trips/${encodeURIComponent(activeId)}`), refetchInterval: 30_000 });
	const cancel = useAction(() => post(`/trips/${encodeURIComponent(activeId)}/cancel`), { invalidate: KEYS, success: 'Réservation annulée' });
	const t = trip.data;
	const [editing, setEditing] = useState(false);
	const mine = !!t && (t.user_id === me.id || me.role === 'admin');
	const canCancel = mine && t.status === 'planned';
	const canEdit = canCancel || (mine && t.status === 'ongoing');
	if (editing && t) return <EditTripModal key={t.id} trip={t} onClose={() => setEditing(false)} />;

	return (
		<Modal open onClose={onClose} title={t ? <><Thing name="car" size={34} /> {t.car_name}</> : 'Détails du trajet'}>
			{trip.isPending && <Loading />}
			{trip.isError && <ErrorBox error={trip.error} retry={() => trip.refetch()} />}
			{t && (
				<div className="flex flex-col gap-4">
					<div className="flex items-center gap-3">
						<Avatar name={t.user_name} color={t.user_color} userId={t.user_id} />
						<span className="font-medium flex-1">{t.user_name}</span>
						<span className={`badge ${t.status === 'cancelled' ? 'badge-error' : t.status === 'ongoing' ? 'badge-warning' : 'badge-ghost'}`}>{STATUS[t.status]}</span>
					</div>
					<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 ">
						<dt className="text-base-content/70">Départ</dt>
						<dd>{fmt(t.start_at, 'EEEE d MMMM yyyy à HH:mm')}</dd>
						<dt className="text-base-content/70">Retour prévu</dt>
						<dd>{t.end_at ? fmt(t.end_at, 'EEEE d MMMM yyyy à HH:mm') : 'Non précisé'}</dd>
						{t.returned_at && <><dt className="text-base-content/70">Rendue</dt><dd>{fmt(t.returned_at, 'EEEE d MMMM yyyy à HH:mm')}</dd></>}
						<dt className="text-base-content/70">Pour</dt>
						<dd className="whitespace-pre-wrap break-words">{t.reason || 'Non précisé'}</dd>
						<dt className="text-base-content/70">Priorité</dt>
						<dd><TripPriority priority={t.priority} /></dd>
					</dl>
					{t.public_transport_impossible && <p className="flex items-start gap-2 text-sm"><Bus size={17} className="shrink-0 mt-0.5" aria-hidden="true" /> Impossible en transports en commun</p>}
					{t.destination && <p className="flex items-start gap-2 text-sm"><MapPin size={17} className="shrink-0 mt-0.5" aria-hidden="true" /><span className="whitespace-pre-wrap break-words">{t.destination}</span></p>}
					{t.note && <div className="text-sm"><p className="font-medium mb-1">Notes</p><p className="whitespace-pre-wrap break-words text-base-content/80">{t.note}</p></div>}
					{t.status === 'done' && (t.km_end != null || t.charge_status || t.fuel_full != null || t.fuel_low) && (
						<div className="rounded-box bg-base-200 p-3 space-y-2">
							<p className="text-sm font-medium">Au retour</p>
							<CarEnergyStatus trip={t} />
							{t.km_end != null && <p className="text-sm">Compteur au retour : {t.km_end.toLocaleString('fr-FR')} km{t.km_start != null && ` · ${(t.km_end - t.km_start).toLocaleString('fr-FR')} km parcourus`}</p>}
						</div>
					)}
					{t.cancellation_reason && (
						<div className="alert alert-warning alert-soft text-sm flex-col items-start">
							<p>{t.cancellation_reason}</p>
							{t.superseded_by && <button className="link text-left" onClick={() => setLinkedTrip({ source: tripId, id: t.superseded_by! })}>Voir la réservation retenue</button>}
						</div>
					)}
					<div className="flex flex-wrap gap-2 mt-1">
						{canEdit && <button className="btn btn-primary flex-1" onClick={() => setEditing(true)}><Pencil size={18} /> {t.status === 'ongoing' ? 'Changer le retour' : 'Modifier'}</button>}
						<Link to={`/cars/${t.car_id}`} className="btn flex-1" onClick={onClose}>Voir la voiture</Link>
						{canCancel && <button className="btn btn-error btn-soft w-full" disabled={cancel.isPending} onClick={() => ask(cancelQuestion(t, me.id), () => cancel.mutate(), { yes: 'Oui, annuler', no: 'Non, la garder' })}><X size={16} /> Annuler la réservation</button>}
					</div>
				</div>
			)}
		</Modal>
	);
}
