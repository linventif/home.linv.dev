import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { BatteryCharging, BatteryFull, CalendarClock, KeyRound, Pencil, PlugZap, Undo2, X } from 'lucide-react';
import { addHours, isAfter, isBefore, isSameDay } from 'date-fns';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, errorMessage, patch, post } from '../lib/api';
import { returnTimes } from '../lib/carTimes';
import { ago, dayLabel, dayTime, fromLocalInput, range, toLocalInput } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import type { CarWithStatus, ChargeStatus, Trip } from '../lib/types';
import { CarBolts, CarDrawing, CarPlug, carShape } from './CarShape';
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

/** The parking spot of a car: the car itself, its wall box when it is plugged in, and its number plate. */
function Bay({ car }: { car: CarWithStatus }) {
	const [failed, setFailed] = useState<string | null>(null);
	const photo = car.photo_at ? `/api/cars/${car.id}/photo?v=${encodeURIComponent(car.photo_at)}` : null;
	const charge = car.current ? null : car.charge;
	return (
		<Link to={`/cars/${car.id}`} className="bay" aria-label={`${car.name}, voir la fiche`}>
			{photo && photo !== failed ? <img src={photo} alt="" loading="lazy" onError={() => setFailed(photo)} /> : <span className="bay-wall" />}
			<svg viewBox="-24 -14 128 64" className={photo && photo !== failed ? 'small' : ''} aria-hidden="true">
				{charge && <CarPlug charge={charge} />}
				<g className={car.current ? undefined : 'mo-drive'}><CarDrawing shape={carShape(car)} color={car.color} away={!!car.current} /></g>
				{charge === 'charging' && <CarBolts />}
			</svg>
			{car.plate && <span className="plate">{car.plate}</span>}
		</Link>
	);
}

/** Says if the car is plugged in, and lets anyone near it change that. */
function Charge({ car }: { car: CarWithStatus }) {
	const set = useAction((charging: boolean) => post(`/cars/${car.id}/charge`, { charging }), { invalidate: CAR_KEYS, success: (_, charging) => (charging ? `La ${car.name} est en charge` : `La ${car.name} est chargée`) });
	const Icon = car.charge === 'charging' ? BatteryCharging : car.charge === 'charged' ? BatteryFull : PlugZap;
	const state = car.charge === 'charging' ? 'En charge' : car.charge === 'charged' ? 'Chargée' : car.last?.charge_status === 'needs_charge' ? 'À charger' : 'Pas branchée';
	return (
		<div className={`flex items-center gap-2.5 rounded-2xl px-3 py-2 ${car.charge ? 'bg-success/18' : 'bg-base-200'}`}>
			<Icon size={26} className={`shrink-0 ${car.charge ? 'text-success' : 'text-base-content/70'} ${car.charge === 'charging' ? 'charging' : ''}`} aria-hidden="true" />
			<p className="flex-1 min-w-0 leading-tight"><b>{state}</b>{car.charge_at && <span className="block text-sm text-base-content/70">{ago(car.charge_at)}</span>}</p>
			{car.charge === 'charging'
				? <button className="btn btn-sm" disabled={set.isPending} onClick={() => set.mutate(false)}>C’est chargé</button>
				: <button className="btn btn-sm" disabled={set.isPending} onClick={() => set.mutate(true)}><PlugZap size={18} /> Je la branche</button>}
		</div>
	);
}

export function CarCard({ car }: { car: CarWithStatus }) {
	const me = useMe().data!;
	const ask = useConfirm();
	const [modal, setModal] = useState<null | 'take' | 'return' | 'reserve'>(null);
	const [detailTripId, setDetailTripId] = useState<string | null>(null);
	const [editing, setEditing] = useState<Trip | null>(null);
	const cur = car.current;
	const mine = cur?.user_id === me.id;
	const next = car.upcoming[0];
	const nextIsMineSoon = next && next.user_id === me.id && isBefore(new Date(next.start_at), addHours(new Date(), 2));
	const late = cur?.end_at && isAfter(new Date(), new Date(cur.end_at));

	return (
		<article className="paper overflow-hidden flex flex-col">
			<Bay car={car} />
			<div className="p-4 flex flex-col gap-3 flex-1">
				<div className="flex items-center gap-2">
					<Link to={`/cars/${car.id}`} className="flex-1 min-w-0">
						<h2 className="text-2xl leading-none truncate">{car.name}</h2>
						<p className="text-sm text-base-content/70 mt-1">{[car.is_electric ? 'Électrique' : 'Essence ou diesel', car.mileage != null && `${car.mileage.toLocaleString('fr-FR')} km`].filter(Boolean).join(' · ')}</p>
					</Link>
					<span className={`badge badge-lg h-8 ${cur ? (late ? 'badge-error text-white' : 'badge-warning') : 'badge-success text-white'} shrink-0`}>{cur ? (late ? 'En retard' : 'Sortie') : 'Libre'}</span>
				</div>

				{cur && (
					<button className="flex items-center gap-3 rounded-2xl bg-base-200 p-3 text-left" onClick={() => setDetailTripId(cur.id)}>
						<Avatar name={cur.user_name} color={cur.user_color} userId={cur.user_id} size="md" />
						<span className="min-w-0 leading-snug">
							<b>{mine ? 'Tu l’as' : `${cur.user_name} l’a`}</b> depuis {dayTime(cur.start_at)}
							<span className="block text-sm text-base-content/70">{cur.end_at ? `Retour ${dayTime(cur.end_at)}` : 'Retour non précisé'}{(cur.destination || cur.reason) && ` · ${cur.destination || cur.reason}`}</span>
						</span>
					</button>
				)}

				{!cur && car.is_electric && !car.archived && <Charge car={car} />}
				{!cur && car.last && !(car.is_electric && (car.charge || car.last.charge_status !== 'level')) && <CarEnergyStatus trip={car.last} isElectric={car.is_electric} />}

				{car.upcoming.length > 0 && (
					<ul className="flex flex-col gap-1">
						{car.upcoming.slice(0, 3).map((t) => (
							<UpcomingRow key={t.id} trip={t} meId={me.id} isAdmin={me.role === 'admin'} onDetails={() => setDetailTripId(t.id)} onEdit={() => setEditing(t)} />
						))}
					</ul>
				)}

				<div className="flex gap-2 flex-wrap mt-auto pt-1">
					{cur ? (
						<>
							<button className={`btn flex-1 ${mine ? 'btn-primary' : ''}`} onClick={() => mine ? setModal('return') : ask(`C’est ${cur.user_name} qui a la ${car.name}. La rendre à sa place ?`, () => setModal('return'), { yes: 'Oui, elle est rentrée', calm: true })}>
								<Undo2 size={19} /> {mine ? 'Je la rends' : 'Elle est rentrée'}
							</button>
							{(mine || me.role === 'admin') && <button className="btn" onClick={() => setEditing(cur)}><Pencil size={18} /> Modifier</button>}
						</>
					) : (
						<button className="btn btn-primary flex-1 px-2 whitespace-nowrap" onClick={() => setModal('take')}>
							<KeyRound size={19} /> {nextIsMineSoon ? 'Je pars' : 'Je la prends'}
						</button>
					)}
					<button className="btn flex-1 px-2 whitespace-nowrap" onClick={() => setModal('reserve')}>
						<CalendarClock size={19} /> Réserver
					</button>
				</div>
			</div>

			{modal === 'take' && <TakeModal onClose={() => setModal(null)} car={car} />}
			{cur && modal === 'return' && <ReturnModal key={`${cur.id}-${car.is_electric}`} onClose={() => setModal(null)} trip={cur} mileage={car.mileage} isElectric={car.is_electric} />}
			{modal === 'reserve' && <ReserveModal open onClose={() => setModal(null)} car={car} />}
			{editing && <EditTripModal key={editing.id} trip={editing} onClose={() => setEditing(null)} />}
			{detailTripId && <TripModal tripId={detailTripId} onClose={() => setDetailTripId(null)} />}
		</article>
	);
}

/** Names the person whenever the booking isn't yours. */
export function cancelQuestion(trip: Trip, meId: string) {
	const when = dayTime(trip.start_at);
	return trip.user_id === meId
		? `Annuler ta réservation de la ${trip.car_name}, ${when} ?`
		: `Annuler la réservation de ${trip.user_name} ? La ${trip.car_name}, ${when}. ${trip.user_name} recevra une notification.`;
}

function UpcomingRow({ trip, meId, isAdmin, onDetails, onEdit }: { trip: Trip; meId: string; isAdmin: boolean; onDetails: () => void; onEdit: () => void }) {
	const ask = useConfirm();
	const cancel = useAction(() => post(`/trips/${trip.id}/cancel`), { invalidate: CAR_KEYS, success: 'Réservation annulée' });
	return (
		<li className="flex items-center gap-2 rounded-2xl bg-info/14 pl-2.5 pr-1 py-1.5">
			<Avatar name={trip.user_name} color={trip.user_color} userId={trip.user_id} />
			<button className="flex-1 min-w-0 text-left leading-snug" onClick={onDetails} aria-label={`Détails de la réservation de ${trip.user_name}`}>
				<b>{trip.user_id === meId ? 'Toi' : trip.user_name}</b>{(trip.destination || trip.reason) && ` · ${trip.destination || trip.reason}`}
				<span className="block text-sm text-base-content/75">
					{trip.end_at && isSameDay(new Date(trip.start_at), new Date(trip.end_at))
						? `${dayLabel(trip.start_at)} ${range(trip.start_at, trip.end_at)}`
						: `${dayTime(trip.start_at)}${trip.end_at ? ` → ${dayTime(trip.end_at)}` : ''}`}
				</span>
			</button>
			{(trip.user_id === meId || isAdmin) && (
				<>
					<button className="btn btn-ghost btn-sm btn-circle" aria-label="Modifier la réservation" onClick={onEdit}><Pencil size={18} /></button>
					<button className="btn btn-ghost btn-sm btn-circle" aria-label="Annuler la réservation" onClick={() => ask(cancelQuestion(trip, meId), () => cancel.mutate(), { yes: 'Oui, annuler', no: 'Non, la garder' })}><X size={20} /></button>
				</>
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
		mutationFn: ({ path, body, edit, replace }: { path: string; body: unknown; edit?: boolean; replace?: boolean }) => (edit ? patch : post)(`${path}${replace ? '?replace=true' : ''}`, body),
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
	const take = useBooking(`Bonne route avec la ${car.name}`, onClose);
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

/** Departure and return, with a return that follows the departure. */
function TimesFields({ start, end, setStart, setEnd }: { start: string; end: string; setStart: (v: string) => void; setEnd: (v: string) => void }) {
	const move = (value: string) => {
		setStart(value);
		// The trip keeps its length.
		if (value && value >= end) setEnd(toLocalInput(new Date(new Date(value).getTime() + Math.max(+new Date(end) - +new Date(start), 3600_000))));
	};
	return (
		<div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
			<Field label="Départ"><DateTimeInput label="Départ" value={start} onChange={move} required /></Field>
			<Field label="Retour"><DateTimeInput label="Retour" value={end} min={start} onChange={setEnd} required /></Field>
		</div>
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
				<TimesFields {...{ start, end, setStart, setEnd }} />
				<CarTripFields trip={trip} />
				<ConflictNotice error={reserve.error} />
				<Submit pending={reserve.isPending}>Réserver</Submit>
			</form>
		</Modal>
	);
}

/** Changes a booking, or the return of a trip in progress. */
export function EditTripModal({ trip: old, onClose }: { trip: Trip; onClose: () => void }) {
	const mine = useMe().data!.id === old.user_id;
	const away = old.status === 'ongoing';
	const [start, setStart] = useState(() => toLocalInput(new Date(old.start_at)));
	const [end, setEnd] = useState(() => toLocalInput(old.end_at && isAfter(new Date(old.end_at), new Date()) ? new Date(old.end_at) : roundUp(addHours(new Date(), 1))));
	const trip = useTripDetails(old, true);
	const save = useBooking(away ? 'Retour modifié' : 'Réservation modifiée', onClose);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		// The exact departure of a car already gone stays as it is.
		save.mutate({ edit: true, path: `/trips/${old.id}`, body: { start_at: away ? old.start_at : fromLocalInput(start), end_at: fromLocalInput(end), ...trip.body() } });
	};
	return (
		<Modal open onClose={onClose} title={!away ? 'Modifier la réservation' : mine ? 'Tu rentres quand ?' : `Retour de ${old.user_name}`}>
			<form onSubmit={submit} className="flex flex-col gap-1">
				<p className="text-base-content/70 -mt-2">{old.car_name}{away && `, partie ${dayTime(old.start_at)}`}</p>
				{away ? <Field label="Retour"><DateTimeInput label="Retour" value={end} onChange={setEnd} required /></Field> : <TimesFields {...{ start, end, setStart, setEnd }} />}
				<CarTripFields trip={trip} />
				<ConflictNotice error={save.error} />
				<Submit pending={save.isPending}>Enregistrer</Submit>
			</form>
		</Modal>
	);
}
