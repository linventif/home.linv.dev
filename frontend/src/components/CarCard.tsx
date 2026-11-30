import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { CalendarClock, Car as CarIcon, Fuel, KeyRound, MapPin, Undo2, X } from 'lucide-react';
import { addHours, isAfter, isBefore, isSameDay } from 'date-fns';
import { ApiError, post } from '../lib/api';
import { dayLabel, dayTime, fromLocalInput, inDelay, range, toLocalInput } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import type { CarWithStatus, Trip } from '../lib/types';
import { Avatar, Field, Modal } from './ui';
import { DateTimeInput } from './DateTimeInput';

const CAR_KEYS = [['cars'], ['dashboard'], ['trips'], ['activity']];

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
					<div className="flex items-center gap-3 rounded-box bg-base-200 p-3">
						<Avatar name={cur.user_name} color={cur.user_color} userId={cur.user_id} />
						<div className="text-sm min-w-0">
							<div>
								<b>{mine ? 'Tu l’as' : `${cur.user_name} l’a`}</b> depuis {dayTime(cur.start_at)}
							</div>
							<div className="text-base-content/60 truncate">
								{cur.end_at ? `Retour prévu ${dayTime(cur.end_at)}` : 'Retour non précisé'}
								{cur.destination && ` · ${cur.destination}`}
							</div>
						</div>
					</div>
				)}

				{!cur && car.last?.fuel_low && (
					<div className="text-sm text-warning flex items-center gap-2">
						<Fuel size={16} /> {car.last.user_name} a signalé qu'il reste peu d'essence
					</div>
				)}

				{!compact && car.upcoming.length > 0 && (
					<ul className="text-sm space-y-1.5">
						{car.upcoming.slice(0, 3).map((t) => (
							<UpcomingRow key={t.id} trip={t} meId={me.id} isAdmin={me.role === 'admin'} />
						))}
					</ul>
				)}
				{compact && next && (
					<div className="text-sm text-base-content/70 flex items-center gap-2">
						<CalendarClock size={15} /> Réservée par {next.user_id === me.id ? 'toi' : next.user_name} {inDelay(next.start_at)}
					</div>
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

			<TakeModal open={modal === 'take'} onClose={() => setModal(null)} car={car} />
			{cur && <ReturnModal open={modal === 'return'} onClose={() => setModal(null)} trip={cur} mileage={car.mileage} />}
			<ReserveModal open={modal === 'reserve'} onClose={() => setModal(null)} car={car} />
		</div>
	);
}

function UpcomingRow({ trip, meId, isAdmin }: { trip: Trip; meId: string; isAdmin: boolean }) {
	const cancel = useAction(() => post(`/trips/${trip.id}/cancel`), { invalidate: CAR_KEYS, success: 'Réservation annulée' });
	return (
		<li className="flex items-center gap-2">
			<Avatar name={trip.user_name} color={trip.user_color} size="xs" userId={trip.user_id} />
			<span className="flex-1 min-w-0 truncate">
				<b>{trip.user_id === meId ? 'Toi' : trip.user_name}</b> ·{' '}
				{trip.end_at && isSameDay(new Date(trip.start_at), new Date(trip.end_at))
					? `${dayLabel(trip.start_at)} ${range(trip.start_at, trip.end_at)}`
					: `${dayTime(trip.start_at)}${trip.end_at ? ` → ${dayTime(trip.end_at)}` : ''}`}
				{trip.destination && <span className="text-base-content/60"> · {trip.destination}</span>}
			</span>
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

function TakeModal({ open, onClose, car }: { open: boolean; onClose: () => void; car: CarWithStatus }) {
	const [until, setUntil] = useState(() => toLocalInput(roundUp(addHours(new Date(), 2))));
	const [destination, setDestination] = useState('');
	const [conflict, setConflict] = useState<string | null>(null);
	const take = useAction(
		(force: boolean) =>
			post(`/cars/${car.id}/take`, { until: until ? fromLocalInput(until) : null, destination, force }),
		{ invalidate: CAR_KEYS, success: `Bonne route avec la ${car.name} 🚗`, onSuccess: () => onClose() },
	);
	const submit = (e: FormEvent, force = false) => {
		e.preventDefault();
		setConflict(null);
		take.mutate(force, {
			onError: (err) => {
				if (err instanceof ApiError && err.status === 409) setConflict(err.message);
			},
		});
	};
	return (
		<Modal open={open} onClose={onClose} title={`Prendre la ${car.name}`}>
			<form onSubmit={submit} className="flex flex-col gap-1">
				<Field label="Retour prévu vers">
					<DateTimeInput label="Retour prévu" value={until} onChange={setUntil} />
				</Field>
				<Field label="Où vas-tu ? (facultatif)">
					<label className="input w-full">
						<MapPin size={16} className="opacity-50" />
						<input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Travail, courses, sport…" />
					</label>
				</Field>
				{conflict && (
					<div role="alert" className="alert alert-warning alert-soft text-sm mt-2 flex-col items-start">
						<span>{conflict}.</span>
						<button type="button" className="btn btn-sm btn-warning" onClick={(e) => submit(e, true)}>
							La prendre quand même
						</button>
					</div>
				)}
				<button className="btn btn-primary mt-4" disabled={take.isPending}>
					{take.isPending && <span className="loading loading-spinner loading-sm" />} C'est parti
				</button>
			</form>
		</Modal>
	);
}

function ReturnModal({ open, onClose, trip, mileage }: { open: boolean; onClose: () => void; trip: Trip; mileage: number | null }) {
	const [km, setKm] = useState('');
	const [fuelLow, setFuelLow] = useState(false);
	const [note, setNote] = useState('');
	const ret = useAction(
		() => post(`/trips/${trip.id}/return`, { km_end: km ? Number(km) : null, fuel_low: fuelLow, note }),
		{ invalidate: CAR_KEYS, success: 'Voiture rendue, merci !', onSuccess: () => onClose() },
	);
	return (
		<Modal open={open} onClose={onClose} title={`Rendre la ${trip.car_name}`}>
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
				<label className="label cursor-pointer gap-3 my-2">
					<input type="checkbox" className="toggle toggle-warning" checked={fuelLow} onChange={(e) => setFuelLow(e.target.checked)} />
					<span className="flex items-center gap-1 text-base-content">
						<Fuel size={16} /> Il faut faire le plein
					</span>
				</label>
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
	const [start, setStart] = useState(() => toLocalInput(roundUp(addHours(new Date(), 1))));
	const [end, setEnd] = useState(() => toLocalInput(roundUp(addHours(new Date(), 3))));
	const [destination, setDestination] = useState('');
	const [conflict, setConflict] = useState<string | null>(null);
	const reserve = useAction(
		(force: boolean) =>
			post(`/cars/${car.id}/reserve`, { start_at: fromLocalInput(start), end_at: fromLocalInput(end), destination, force }),
		{ invalidate: CAR_KEYS, success: 'Réservation enregistrée', onSuccess: () => onClose() },
	);
	const submit = (e: FormEvent, force = false) => {
		e.preventDefault();
		setConflict(null);
		reserve.mutate(force, {
			onError: (err) => {
				if (err instanceof ApiError && err.status === 409) setConflict(err.message);
			},
		});
	};
	return (
		<Modal open={open} onClose={onClose} title={`Réserver la ${car.name}`}>
			<form onSubmit={submit} className="flex flex-col gap-1">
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
				<Field label="Pour quoi faire ? (facultatif)">
					<input className="input w-full" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Week-end chez mamie…" />
				</Field>
				{conflict && (
					<div role="alert" className="alert alert-warning alert-soft text-sm mt-2 flex-col items-start">
						<span>{conflict} sur ce créneau.</span>
						<button type="button" className="btn btn-sm btn-warning" onClick={(e) => submit(e, true)}>
							Réserver quand même
						</button>
					</div>
				)}
				<button className="btn btn-primary mt-4" disabled={reserve.isPending}>
					{reserve.isPending && <span className="loading loading-spinner loading-sm" />} Réserver
				</button>
			</form>
		</Modal>
	);
}
