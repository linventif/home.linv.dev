import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { CalendarClock, Car as CarIcon, KeyRound, MapPin, Undo2, X } from 'lucide-react';
import { addHours, isAfter, isBefore, isSameDay } from 'date-fns';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, post } from '../lib/api';
import { CAR_PRIORITIES } from '../lib/carPriority';
import { dayLabel, dayTime, fromLocalInput, inDelay, range, toLocalInput } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import type { CarWithStatus, ChargeStatus, Trip } from '../lib/types';
import { Avatar, Field, Modal } from './ui';
import { DateTimeInput } from './DateTimeInput';
import { CarEnergyStatus } from './CarEnergyStatus';
import { CarTripFields } from './CarTripFields';
import { CarRulesReminder } from './CarRulesReminder';
import { TripModal } from './TripModal';

const CAR_KEYS = [['cars'], ['car'], ['dashboard'], ['trips'], ['trip'], ['car-notifications'], ['activity']];

/** Arrondit au quart d'heure supérieur (valeurs par défaut des formulaires). */
function roundUp(d: Date): Date {
	const r = new Date(d);
	r.setSeconds(0, 0);
	r.setMinutes(Math.ceil(r.getMinutes() / 15) * 15);
	return r;
}

export function CarCard({ car, compact = false }: { car: CarWithStatus; compact?: boolean }) {
	const me = useMe().data!;
	const [modal, setModal] = useState<null | 'take' | 'return' | 'reserve'>(null);
	const [detailTripId, setDetailTripId] = useState<string | null>(null);
	const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);
	const photoUrl = car.photo_at ? `/api/cars/${car.id}/photo?v=${encodeURIComponent(car.photo_at)}` : null;
	const cur = car.current;
	const mine = cur?.user_id === me.id;
	const next = car.upcoming[0];
	const nextIsMineSoon = next && next.user_id === me.id && isBefore(new Date(next.start_at), addHours(new Date(), 2));
	const late = cur?.end_at && isAfter(new Date(), new Date(cur.end_at));

	return (
		<div className="card bg-base-100 shadow-sm border border-base-300 overflow-hidden">
			<div className="h-1.5" style={{ backgroundColor: car.color }} />
			<div className="card-body p-4 gap-3">
				<div className="flex items-start justify-between gap-2">
					<Link to={`/cars/${car.id}`} className="flex items-center gap-3 min-w-0">
						<div className="w-11 h-11 rounded-xl overflow-hidden grid place-items-center text-white shrink-0" style={{ backgroundColor: car.color }}>
							{photoUrl && photoUrl !== failedPhotoUrl ? (
								<img src={photoUrl} alt={car.name} className="w-full h-full object-cover" loading="lazy" onError={() => setFailedPhotoUrl(photoUrl)} />
							) : <CarIcon size={22} />}
						</div>
						<div className="min-w-0">
							<div className="font-semibold text-lg leading-tight truncate">{car.name}</div>
							<div className="text-sm text-base-content/70">{car.is_electric ? 'Électrique' : 'Thermique'}</div>
							<div className="text-xs text-base-content/60">
								{car.plate ?? 'Sans plaque'}
								{car.mileage != null && ` · ${car.mileage.toLocaleString('fr-FR')} km`}
							</div>
						</div>
					</Link>
					{cur ? (
						<span className={`badge ${late ? 'badge-error' : 'badge-warning'} badge-soft shrink-0`}>{late ? 'En retard' : 'Sortie'}</span>
					) : (
						<span className="badge badge-success badge-soft shrink-0">Dispo</span>
					)}
				</div>

				{cur && (
					<div className="flex items-start gap-3 rounded-box bg-base-200 p-3">
						<Avatar name={cur.user_name} color={cur.user_color} userId={cur.user_id} />
						<div className="text-sm min-w-0">
							<div>
								<b>{mine ? 'Tu l’as' : `${cur.user_name} l’a`}</b> depuis {dayTime(cur.start_at)}
							</div>
							<div className="text-base-content/60 truncate">
								{cur.end_at ? `Retour prévu ${dayTime(cur.end_at)}` : 'Retour non précisé'}
								{cur.destination && ` · ${cur.destination}`}
							</div>
							{cur.reason && <div className="mt-1 break-words">{cur.reason} · Priorité {CAR_PRIORITIES[cur.priority].label.toLowerCase()}</div>}
							{cur.public_transport_impossible && <p className="mt-1 text-base-content/70">Transports en commun impossibles</p>}
							<button className="btn btn-ghost btn-xs mt-1" onClick={() => setDetailTripId(cur.id)}>Détails du trajet</button>
						</div>
					</div>
				)}

				{!cur && car.last && <CarEnergyStatus trip={car.last} isElectric={car.is_electric} />}

				{!compact && car.upcoming.length > 0 && (
					<ul className="text-sm space-y-1.5">
						{car.upcoming.slice(0, 3).map((t) => (
							<UpcomingRow key={t.id} trip={t} meId={me.id} isAdmin={me.role === 'admin'} onDetails={() => setDetailTripId(t.id)} />
						))}
					</ul>
				)}
				{compact && next && (
					<button className="text-sm text-base-content/70 flex items-start gap-2 text-left hover:text-primary" onClick={() => setDetailTripId(next.id)}>
						<CalendarClock size={15} className="shrink-0 mt-0.5" />
						<span>Réservée par {next.user_id === me.id ? 'toi' : next.user_name} {inDelay(next.start_at)}{next.reason && <span className="block">{next.reason} · Priorité {CAR_PRIORITIES[next.priority].label.toLowerCase()}</span>}</span>
					</button>
				)}

				<div className="flex gap-2 flex-wrap">
					{cur ? (
						<button className={`btn btn-sm flex-1 ${mine ? 'btn-primary' : ''}`} onClick={() => setModal('return')}>
							<Undo2 size={16} /> {mine ? 'Je la rends' : 'Marquer rendue'}
						</button>
					) : (
						<button className="btn btn-sm btn-primary flex-1" onClick={() => setModal('take')}>
							<KeyRound size={16} /> {nextIsMineSoon ? 'Je pars (ma résa)' : 'Je la prends'}
						</button>
					)}
					<button className="btn btn-sm flex-1" onClick={() => setModal('reserve')}>
						<CalendarClock size={16} /> Réserver
					</button>
				</div>
			</div>

			{modal === 'take' && <TakeModal onClose={() => setModal(null)} car={car} />}
			{cur && modal === 'return' && <ReturnModal key={`${cur.id}-${car.is_electric}`} onClose={() => setModal(null)} trip={cur} mileage={car.mileage} isElectric={car.is_electric} />}
			{modal === 'reserve' && <ReserveModal open onClose={() => setModal(null)} car={car} />}
			{detailTripId && <TripModal tripId={detailTripId} onClose={() => setDetailTripId(null)} />}
		</div>
	);
}

function UpcomingRow({ trip, meId, isAdmin, onDetails }: { trip: Trip; meId: string; isAdmin: boolean; onDetails: () => void }) {
	const cancel = useAction(() => post(`/trips/${trip.id}/cancel`), { invalidate: CAR_KEYS, success: 'Réservation annulée' });
	return (
		<li className="flex items-start gap-2">
			<Avatar name={trip.user_name} color={trip.user_color} size="xs" userId={trip.user_id} />
			<button className="flex-1 min-w-0 text-left hover:text-primary" onClick={onDetails} aria-label={`Détails de la réservation de ${trip.user_name}`}>
				<b>{trip.user_id === meId ? 'Toi' : trip.user_name}</b> ·{' '}
				{trip.end_at && isSameDay(new Date(trip.start_at), new Date(trip.end_at))
					? `${dayLabel(trip.start_at)} ${range(trip.start_at, trip.end_at)}`
					: `${dayTime(trip.start_at)}${trip.end_at ? ` → ${dayTime(trip.end_at)}` : ''}`}
				{trip.destination && <span className="text-base-content/60"> · {trip.destination}</span>}
				{trip.reason && <span className="block mt-0.5 text-base-content/70 break-words">{trip.reason} · Priorité {CAR_PRIORITIES[trip.priority].label.toLowerCase()}</span>}
				{trip.public_transport_impossible && <span className="block text-base-content/60">Transports en commun impossibles</span>}
				<span className="block text-primary text-xs mt-0.5">Voir les détails</span>
			</button>
			{(trip.user_id === meId || isAdmin) && (
				<button
					className="btn btn-ghost btn-xs btn-circle"
					aria-label="Annuler la réservation"
					onClick={() => confirm('Annuler cette réservation ?') && cancel.mutate()}
				>
					<X size={14} />
				</button>
			)}
		</li>
	);
}

function TakeModal({ onClose, car }: { onClose: () => void; car: CarWithStatus }) {
	const me = useMe().data!;
	const qc = useQueryClient();
	const reservation = car.upcoming.find((trip) => trip.user_id === me.id && isBefore(new Date(trip.start_at), addHours(new Date(), 2)));
	const [until, setUntil] = useState(() => reservation?.end_at ? toLocalInput(new Date(reservation.end_at)) : toLocalInput(roundUp(addHours(new Date(), 2))));
	const [reasonId, setReasonId] = useState(reservation?.reason_id ?? '');
	const [reason, setReason] = useState(reservation?.reason ?? '');
	const [publicTransportImpossible, setPublicTransportImpossible] = useState(reservation?.public_transport_impossible ?? false);
	const [destination, setDestination] = useState(reservation?.destination ?? '');
	const [note, setNote] = useState('');
	const [conflict, setConflict] = useState<string | null>(null);
	const take = useAction(
		() => post(`/cars/${car.id}/take`, { until: until ? fromLocalInput(until) : null, reason_id: reasonId, reason: reasonId === 'other' ? reason.trim() : null, public_transport_impossible: publicTransportImpossible, destination, note }),
		{ invalidate: CAR_KEYS, success: `Bonne route avec la ${car.name} 🚗`, onSuccess: () => onClose() },
	);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		setConflict(null);
		take.mutate(undefined, {
			onError: (err) => {
				if (err instanceof ApiError && err.status === 409) {
					setConflict(err.message);
					for (const queryKey of CAR_KEYS) qc.invalidateQueries({ queryKey });
				}
			},
		});
	};
	return (
		<Modal open onClose={onClose} title={`Prendre la ${car.name}`}>
			<form onSubmit={submit} className="flex flex-col gap-1">
				<CarTripFields reasonId={reasonId} onReasonId={setReasonId} reason={reason} onReason={setReason} publicTransportImpossible={publicTransportImpossible} onPublicTransportImpossible={setPublicTransportImpossible} />
				<Field label="Retour prévu vers">
					<DateTimeInput label="Retour prévu" value={until} onChange={setUntil} />
				</Field>
				<Field label="Destination (facultatif)">
					<label className="input w-full">
						<MapPin size={16} className="opacity-50" />
						<input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Adresse, ville, lieu…" />
					</label>
				</Field>
				<Field label="Précisions (facultatif)">
					<textarea className="textarea w-full" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Rendez-vous à heure fixe, covoiturage possible…" />
				</Field>
				{conflict && (
					<div role="alert" className="alert alert-warning alert-soft text-sm mt-2 flex-col items-start">
						<span>{conflict}</span>
					</div>
				)}
				<button className="btn btn-primary mt-4" disabled={take.isPending}>
					{take.isPending && <span className="loading loading-spinner loading-sm" />} C'est parti
				</button>
			</form>
		</Modal>
	);
}

function ReturnModal({ onClose, trip, mileage, isElectric }: { onClose: () => void; trip: Trip; mileage: number | null; isElectric: boolean }) {
	const [km, setKm] = useState('');
	const [chargeStatus, setChargeStatus] = useState<ChargeStatus | ''>('');
	const [fuelFull, setFuelFull] = useState<'' | 'yes' | 'no'>('');
	const [percent, setPercent] = useState('');
	const [note, setNote] = useState('');
	const ret = useAction(
		() => post(`/trips/${trip.id}/return`, {
			km_end: km ? Number(km) : null,
			charge_status: isElectric ? chargeStatus : null,
			battery_percent: isElectric && chargeStatus === 'level' ? Number(percent) : null,
			fuel_full: isElectric ? null : fuelFull === 'yes',
			fuel_percent: !isElectric && fuelFull === 'no' ? Number(percent) : null,
			note,
		}),
		{ invalidate: CAR_KEYS, success: 'Voiture rendue, merci !', onSuccess: () => onClose() },
	);
	return (
		<Modal open onClose={onClose} title={`Rendre la ${trip.car_name}`}>
			<CarRulesReminder />
			<form
				onSubmit={(e) => {
					e.preventDefault();
					ret.mutate();
				}}
				className="flex flex-col gap-1"
			>
				<Field label="Kilométrage au compteur (facultatif)" hint={mileage != null ? `Dernier relevé : ${mileage.toLocaleString('fr-FR')} km` : undefined}>
					<input type="number" inputMode="numeric" className="input w-full" value={km} onChange={(e) => setKm(e.target.value)} min={0} />
				</Field>
				{isElectric ? (
					<Field label="Batterie au retour">
						{([
							['needs_charge', 'À charger'],
							['charging', 'En charge'],
							['level', 'Indiquer le pourcentage restant'],
						] as const).map(([value, label]) => (
							<label key={value} className="flex items-center gap-3 py-2 cursor-pointer text-sm">
								<input type="radio" name={`charge-${trip.id}`} className="radio radio-primary" value={value} checked={chargeStatus === value} onChange={() => { setChargeStatus(value); setPercent(''); }} required />
								{label}
							</label>
						))}
					</Field>
				) : (
					<Field label="Le plein a-t-il été fait ?">
						{([['yes', 'Oui, plein fait'], ['no', 'Non, indiquer le niveau restant']] as const).map(([value, label]) => (
							<label key={value} className="flex items-center gap-3 py-2 cursor-pointer text-sm">
								<input type="radio" name={`fuel-${trip.id}`} className="radio radio-primary" value={value} checked={fuelFull === value} onChange={() => { setFuelFull(value); setPercent(''); }} required />
								{label}
							</label>
						))}
					</Field>
				)}
				{(isElectric ? chargeStatus === 'level' : fuelFull === 'no') && (
					<Field label={isElectric ? 'Batterie restante (%)' : 'Carburant restant (%)'} hint={isElectric ? 'Entre 0 et 100 %.' : '0 % = vide, 50 % = moitié, 100 % = plein.'}>
						<input type="number" inputMode="numeric" className="input w-full" aria-label={isElectric ? 'Batterie restante (%)' : 'Carburant restant (%)'} value={percent} onChange={(e) => setPercent(e.target.value)} min={0} max={100} step={1} placeholder="50" required />
					</Field>
				)}
				<Field label="Un mot ? (facultatif)">
					<input className="input w-full" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Garée devant, rayure côté droit…" />
				</Field>
				<button className="btn btn-primary mt-4" disabled={ret.isPending}>
					{ret.isPending && <span className="loading loading-spinner loading-sm" />} Rendre la voiture
				</button>
			</form>
		</Modal>
	);
}

export function ReserveModal({ open, onClose, car }: { open: boolean; onClose: () => void; car: CarWithStatus }) {
	const qc = useQueryClient();
	const [start, setStart] = useState(() => toLocalInput(roundUp(addHours(new Date(), 1))));
	const [end, setEnd] = useState(() => toLocalInput(roundUp(addHours(new Date(), 3))));
	const [reasonId, setReasonId] = useState('');
	const [reason, setReason] = useState('');
	const [publicTransportImpossible, setPublicTransportImpossible] = useState(false);
	const [destination, setDestination] = useState('');
	const [note, setNote] = useState('');
	const [conflict, setConflict] = useState<string | null>(null);
	const reserve = useAction(
		() => post(`/cars/${car.id}/reserve`, { start_at: fromLocalInput(start), end_at: fromLocalInput(end), reason_id: reasonId, reason: reasonId === 'other' ? reason.trim() : null, public_transport_impossible: publicTransportImpossible, destination, note }),
		{ invalidate: CAR_KEYS, success: 'Réservation enregistrée', onSuccess: () => onClose() },
	);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		setConflict(null);
		reserve.mutate(undefined, {
			onError: (err) => {
				if (err instanceof ApiError && err.status === 409) {
					setConflict(err.message);
					for (const queryKey of CAR_KEYS) qc.invalidateQueries({ queryKey });
				}
			},
		});
	};
	return (
		<Modal open={open} onClose={onClose} title={`Réserver la ${car.name}`}>
			<form onSubmit={submit} className="flex flex-col gap-1">
				<CarTripFields reasonId={reasonId} onReasonId={setReasonId} reason={reason} onReason={setReason} publicTransportImpossible={publicTransportImpossible} onPublicTransportImpossible={setPublicTransportImpossible} />
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
					<Field label="Départ">
						<DateTimeInput
							label="Départ"
							value={start}
							onChange={(value) => {
								setStart(value);
								if (value && value >= end) setEnd(toLocalInput(addHours(new Date(value), 2)));
							}}
							required
						/>
					</Field>
					<Field label="Retour">
						<DateTimeInput label="Retour" value={end} min={start} onChange={setEnd} required />
					</Field>
				</div>
				<Field label="Destination (facultatif)">
					<input className="input w-full" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Adresse, ville, lieu…" />
				</Field>
				<Field label="Précisions (facultatif)">
					<textarea className="textarea w-full" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Rendez-vous à heure fixe, covoiturage possible…" />
				</Field>
				{conflict && (
					<div role="alert" className="alert alert-warning alert-soft text-sm mt-2 flex-col items-start">
						<span>{conflict}</span>
					</div>
				)}
				<button className="btn btn-primary mt-4" disabled={reserve.isPending}>
					{reserve.isPending && <span className="loading loading-spinner loading-sm" />} Réserver
				</button>
			</form>
		</Modal>
	);
}
