import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { CalendarClock, KeyRound, Undo2, X } from 'lucide-react';
import { addHours, isAfter, isBefore, isSameDay } from 'date-fns';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, errorMessage, post } from '../lib/api';
import { returnTimes } from '../lib/carTimes';
import { dayLabel, dayTime, fromLocalInput, range, toLocalInput } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import type { CarWithStatus, ChargeStatus, Trip } from '../lib/types';
import { CarPicture, carShape } from './CarShape';
import { useConfirm } from './confirm';
import { useToast } from './toast';
import { Avatar, Choice, Field, Modal, More } from './ui';
import { DateTimeInput } from './DateTimeInput';
import { CarEnergyStatus } from './CarEnergyStatus';
import { CarTripFields, ConflictNotice, useTripDetails } from './CarTripFields';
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

export function CarCard({ car }: { car: CarWithStatus }) {
	const me = useMe().data!;
	const ask = useConfirm();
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
			<div className="card-body p-4 gap-3">
				<div className="flex items-start justify-between gap-2">
					<Link to={`/cars/${car.id}`} className="flex items-center gap-3 min-w-0">
						<div className="w-20 h-13 rounded-xl overflow-hidden grid place-items-center shrink-0">
							{photoUrl && photoUrl !== failedPhotoUrl ? (
								<img src={photoUrl} alt={car.name} className="w-full h-full object-cover" loading="lazy" onError={() => setFailedPhotoUrl(photoUrl)} />
							) : <CarPicture shape={carShape(car)} color={car.color} className="w-full" />}
						</div>
						<div className="min-w-0">
							<div className="font-semibold text-lg leading-tight truncate">{car.name}</div>
							<div className="text-sm text-base-content/70">{car.is_electric ? 'Électrique' : 'Essence ou diesel'}</div>
							<div className="text-xs text-base-content/60">
								{[car.plate, car.mileage != null && `${car.mileage.toLocaleString('fr-FR')} km`].filter(Boolean).join(' · ')}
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
							{cur.reason && <div className="mt-1 break-words">{cur.reason}</div>}
							<button className="btn btn-ghost btn-xs mt-1" onClick={() => setDetailTripId(cur.id)}>Détails du trajet</button>
						</div>
					</div>
				)}

				{!cur && car.last && <CarEnergyStatus trip={car.last} isElectric={car.is_electric} />}

				{car.upcoming.length > 0 && (
					<ul className="text-sm space-y-1.5">
						{car.upcoming.slice(0, 3).map((t) => (
							<UpcomingRow key={t.id} trip={t} meId={me.id} isAdmin={me.role === 'admin'} onDetails={() => setDetailTripId(t.id)} />
						))}
					</ul>
				)}

				<div className="flex gap-2 flex-wrap">
					{cur ? (
						<button className={`btn btn-sm flex-1 ${mine ? 'btn-primary' : ''}`} onClick={() => mine ? setModal('return') : ask(`C’est ${cur.user_name} qui a la ${car.name}. La rendre à sa place ?`, () => setModal('return'), { yes: 'Oui, elle est rentrée', calm: true })}>
							<Undo2 size={16} /> {mine ? 'Je la rends' : 'Elle est rentrée'}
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

/** Names the person whenever the booking isn't yours. */
export function cancelQuestion(trip: Trip, meId: string) {
	const when = dayTime(trip.start_at);
	return trip.user_id === meId
		? `Annuler ta réservation de la ${trip.car_name}, ${when} ?`
		: `Annuler la réservation de ${trip.user_name} ? La ${trip.car_name}, ${when}. ${trip.user_name} recevra une notification.`;
}

function UpcomingRow({ trip, meId, isAdmin, onDetails }: { trip: Trip; meId: string; isAdmin: boolean; onDetails: () => void }) {
	const ask = useConfirm();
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
				{trip.reason && <span className="block mt-0.5 text-base-content/70 break-words">{trip.reason}</span>}
				<span className="block text-primary text-xs mt-0.5">Voir les détails</span>
			</button>
			{(trip.user_id === meId || isAdmin) && (
				<button
					className="btn btn-ghost btn-xs btn-circle"
					aria-label="Annuler la réservation"
					onClick={() => ask(cancelQuestion(trip, meId), () => cancel.mutate(), { yes: 'Oui, annuler', no: 'Non, la garder' })}
				>
					<X size={14} />
				</button>
			)}
		</li>
	);
}

/** Books, and asks again when it would cancel someone else's booking. */
function useBooking(success: string, onClose: () => void) {
	const qc = useQueryClient();
	const toast = useToast();
	const ask = useConfirm();
	const refresh = () => { for (const queryKey of CAR_KEYS) qc.invalidateQueries({ queryKey }); };
	const book = useMutation({
		mutationFn: ({ path, body, replace }: { path: string; body: unknown; replace?: boolean }) => post(`${path}${replace ? '?replace=true' : ''}`, body),
		onSuccess: () => { refresh(); toast(success); onClose(); },
		onError: (e, vars) => {
			if (!(e instanceof ApiError) || e.status !== 409) return toast(errorMessage(e), 'error');
			refresh();
			if (e.code === 'confirm_replace') ask(`Prendre la place de quelqu’un ? ${e.message}`, () => book.mutate({ ...vars, replace: true }), { yes: 'Oui, annuler sa réservation', no: 'Choisir un autre moment' });
		},
	});
	return book;
}

const Submit = ({ pending, children }: { pending: boolean; children: string }) => (
	<button className="btn btn-primary btn-lg mt-4" disabled={pending}>{pending && <span className="loading loading-spinner loading-sm" />} {children}</button>
);

function TakeModal({ onClose, car }: { onClose: () => void; car: CarWithStatus }) {
	const me = useMe().data!;
	const reservation = car.upcoming.find((trip) => trip.user_id === me.id && isBefore(new Date(trip.start_at), addHours(new Date(), 2)));
	const [times] = useState(() => {
		const list = returnTimes(new Date());
		return reservation?.end_at ? [{ value: 'booked', label: `Comme prévu, ${dayTime(reservation.end_at)}`, at: new Date(reservation.end_at) }, ...list] : list;
	});
	const [when, setWhen] = useState(reservation?.end_at ? 'booked' : '');
	const [custom, setCustom] = useState(() => toLocalInput(roundUp(addHours(new Date(), 2))));
	const trip = useTripDetails(reservation);
	const take = useBooking(`Bonne route avec la ${car.name} 🚗`, onClose);
	const until = when === 'other' ? (custom ? fromLocalInput(custom) : null) : times.find((t) => t.value === when)?.at.toISOString() ?? null;
	const submit = (e: FormEvent) => {
		e.preventDefault();
		take.mutate({ path: `/cars/${car.id}/take`, body: { until, ...trip.body() } });
	};
	return (
		<Modal open onClose={onClose} title={`Prendre la ${car.name}`}>
			<form onSubmit={submit} className="flex flex-col gap-1">
				<Choice label="Tu rentres quand ?" options={[...times, { value: 'other', label: 'Autre' }]} value={when} onChange={setWhen} required />
				{when === 'other' && <Field label="Retour"><DateTimeInput label="Retour prévu" value={custom} onChange={setCustom} required /></Field>}
				<CarTripFields trip={trip} />
				<ConflictNotice error={take.error} />
				<Submit pending={take.isPending}>{`Je prends la ${car.name}`}</Submit>
			</form>
		</Modal>
	);
}

/** Level left when the car comes back. */
const FUEL = [['full', 'Plein'], ['75', '¾'], ['50', 'La moitié'], ['25', '¼'], ['5', 'Presque vide']] as const;
const BATTERY = [['charging', 'Je l’ai branchée'], ['needs_charge', 'À charger'], ['80', 'Bien chargée'], ['50', 'La moitié']] as const;

function ReturnModal({ onClose, trip, mileage, isElectric }: { onClose: () => void; trip: Trip; mileage: number | null; isElectric: boolean }) {
	const [km, setKm] = useState('');
	const [level, setLevel] = useState('');
	const [percent, setPercent] = useState('');
	const [note, setNote] = useState('');
	const ret = useAction(
		() => {
			const exact = percent ? Number(percent) : /^\d+$/.test(level) ? Number(level) : null;
			return post(`/trips/${trip.id}/return`, {
				km_end: km ? Number(km) : null,
				charge_status: isElectric ? ((exact != null ? 'level' : level) as ChargeStatus) : null,
				battery_percent: isElectric ? exact : null,
				fuel_full: isElectric ? null : exact == null,
				fuel_percent: isElectric ? null : exact,
				note,
			});
		},
		{ invalidate: CAR_KEYS, success: 'Voiture rendue, merci !', onSuccess: () => onClose() },
	);
	return (
		<Modal open onClose={onClose} title={`Rendre la ${trip.car_name}`}>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					ret.mutate();
				}}
				className="flex flex-col gap-1"
			>
				<Choice label={isElectric ? 'Et la batterie ?' : 'Il reste du carburant ?'} options={(isElectric ? BATTERY : FUEL).map(([value, label]) => ({ value, label }))} value={level} onChange={(v) => { setLevel(v); setPercent(''); }} required={!percent} />
				<Field label="Kilomètres au compteur" hint={mileage != null ? `Facultatif. Dernier relevé : ${mileage.toLocaleString('fr-FR')} km` : 'Facultatif'}>
					<input type="number" inputMode="numeric" className="input w-full" aria-label="Kilomètres au compteur" value={km} onChange={(e) => setKm(e.target.value)} min={0} />
				</Field>
				<More>
					<Field label={isElectric ? 'Batterie exacte (%)' : 'Niveau exact (%)'}>
						<input type="number" inputMode="numeric" className="input w-full" value={percent} onChange={(e) => { setPercent(e.target.value); if (e.target.value) setLevel(''); }} min={0} max={100} step={1} placeholder="50" />
					</Field>
					<Field label="Un mot pour les autres">
						<input className="input w-full" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Garée devant, rayure côté droit…" />
					</Field>
					<CarRulesReminder />
				</More>
				<Submit pending={ret.isPending}>Rendre la voiture</Submit>
			</form>
		</Modal>
	);
}

export function ReserveModal({ open, onClose, car }: { open: boolean; onClose: () => void; car: CarWithStatus }) {
	const [start, setStart] = useState(() => toLocalInput(roundUp(addHours(new Date(), 1))));
	const [end, setEnd] = useState(() => toLocalInput(roundUp(addHours(new Date(), 3))));
	const trip = useTripDetails();
	const reserve = useBooking('Réservation enregistrée', onClose);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		reserve.mutate({ path: `/cars/${car.id}/reserve`, body: { start_at: fromLocalInput(start), end_at: fromLocalInput(end), ...trip.body() } });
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
				<CarTripFields trip={trip} />
				<ConflictNotice error={reserve.error} />
				<Submit pending={reserve.isPending}>Réserver</Submit>
			</form>
		</Modal>
	);
}
