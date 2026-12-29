import { useMemo, useState, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { addDays, addWeeks, isSameDay, isToday, startOfWeek } from 'date-fns';
import { ChevronLeft, ChevronRight, Lock, MapPin, Repeat, Settings2 } from 'lucide-react';
import { get } from '../lib/api';
import { EVENT_CATEGORIES, dailyTimeRange, fmt } from '../lib/format';
import { useMe, useMembers } from '../lib/hooks';
import type { CarWithStatus, Occurrence, Trip } from '../lib/types';
import { Avatar, ErrorBox, Fab, Loading, PageHeader } from '../components/ui';
import { EventModal } from '../components/EventModal';
import { CalendarsModal } from '../components/CalendarsModal';
import { TripModal, TripPriority } from '../components/TripModal';
import { CarPicture, carShape } from '../components/CarShape';
import { Thing } from '../components/Thing';

type Item =
	| { type: 'event'; key: string; start: Date; end: Date; occ: Occurrence }
	| { type: 'trip'; key: string; start: Date; end: Date; trip: Trip };

export default function Agenda() {
	const me = useMe().data!;
	const members = useMembers();
	const canSeeCars = me.features.includes('cars');
	const [searchParams, setSearchParams] = useSearchParams();
	const selectedTrip = searchParams.get('trip');
	const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }));
	const [who, setWho] = useState<string | null>(null);
	const [showCars, setShowCars] = useState(true);
	const [editing, setEditing] = useState<Occurrence | 'new' | null>(null);
	const [newDay, setNewDay] = useState<Date | null>(null);
	const [calendars, setCalendars] = useState(false);

	const from = weekStart;
	const to = addDays(weekStart, 7);
	const events = useQuery({
		queryKey: ['events', from.toISOString(), who],
		queryFn: () =>
			get<Occurrence[]>(`/events?from=${from.toISOString()}&to=${to.toISOString()}${who ? `&user_id=${who}` : ''}`),
		refetchInterval: 30_000,
	});
	const trips = useQuery({
		queryKey: ['trips', from.toISOString()],
		queryFn: () => get<Trip[]>(`/trips?from=${from.toISOString()}&to=${to.toISOString()}`),
		enabled: showCars && canSeeCars,
		refetchInterval: 30_000,
	});
	const cars = useQuery({ queryKey: ['cars'], queryFn: () => get<CarWithStatus[]>('/cars'), enabled: showCars && canSeeCars, staleTime: 60_000 });
	const shapes = Object.fromEntries(cars.data?.map((c) => [c.id, carShape(c)]) ?? []);
	const openTrip = (id: string) => setSearchParams((current) => {
		const next = new URLSearchParams(current);
		next.set('trip', id);
		return next;
	});
	const closeTrip = () => setSearchParams((current) => {
		const next = new URLSearchParams(current);
		next.delete('trip');
		return next;
	}, { replace: true });

	const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);

	const byDay = useMemo(() => {
		const items: Item[] = [];
		for (const occ of events.data ?? [])
			items.push({ type: 'event', key: occ.key, start: new Date(occ.occurrence_start), end: new Date(occ.occurrence_end), occ });
		if (showCars && canSeeCars)
			for (const t of trips.data ?? []) {
				if (who && t.user_id !== who) continue;
				const start = new Date(t.start_at);
				const endIso = t.returned_at ?? t.end_at;
				const end = endIso ? new Date(endIso) : t.status === 'ongoing' ? new Date() : new Date(start.getTime() + 3600_000);
				items.push({ type: 'trip', key: `trip-${t.id}`, start, end: end > start ? end : new Date(start.getTime() + 1800_000), trip: t });
			}
		return days.map((d) => {
			const dEnd = addDays(d, 1);
			return items
				.filter((it) => it.start < dEnd && it.end > d)
				.sort((a, b) => {
					const ad = a.type === 'event' && a.occ.all_day ? 0 : 1;
					const bd = b.type === 'event' && b.occ.all_day ? 0 : 1;
					return ad - bd
						|| Math.max(a.start.getTime(), d.getTime()) - Math.max(b.start.getTime(), d.getTime())
						|| a.start.getTime() - b.start.getTime();
				});
		});
	}, [events.data, trips.data, days, showCars, canSeeCars, who]);

	const label = `${fmt(weekStart, 'd MMM')} – ${fmt(addDays(weekStart, 6), 'd MMM yyyy')}`;
	const isCurrentWeek = startOfWeek(new Date(), { weekStartsOn: 1 }).getTime() === weekStart.getTime();

	return (
		<>
			<PageHeader
				title="Agenda"
				subtitle="Le programme de tout le monde"
				action={
					<button className="btn btn-sm btn-ghost" onClick={() => setCalendars(true)}>
						<Settings2 size={18} /> Calendriers
					</button>
				}
			/>

			<div className="flex items-center justify-between gap-2 mb-3">
				<button className="btn btn-square" onClick={() => setWeekStart((w) => addWeeks(w, -1))} aria-label="Semaine précédente">
					<ChevronLeft size={24} strokeWidth={3} />
				</button>
				<button
					className="btn btn-ghost flex-1 text-xl"
					onClick={() => setWeekStart(startOfWeek(new Date(), { weekStartsOn: 1 }))}
					title="Revenir à cette semaine"
				>
					{isCurrentWeek ? 'Cette semaine' : label}
				</button>
				<button className="btn btn-square" onClick={() => setWeekStart((w) => addWeeks(w, 1))} aria-label="Semaine suivante">
					<ChevronRight size={24} strokeWidth={3} />
				</button>
			</div>

			<div className="strip mb-3">
				<button className={`btn btn-sm rounded-full ${who === null ? 'btn-primary' : ''}`} onClick={() => setWho(null)}>
					Tout le monde
				</button>
				{members.data?.map((m) => (
					<button
						key={m.id}
						className={`btn btn-sm rounded-full gap-2 pl-1.5 ${who === m.id ? 'btn-primary' : ''}`}
						onClick={() => setWho(who === m.id ? null : m.id)}
					>
						<Avatar userId={m.id} avatarAt={m.avatar_at} face={m.face} name={m.name} color={m.color} size="xs" />
						{m.id === me.id ? 'Moi' : m.name}
					</button>
				))}
				{canSeeCars && <button className={`btn btn-sm rounded-full pl-2 ${showCars ? 'btn-secondary' : ''}`} onClick={() => setShowCars((v) => !v)}>
					<Thing name="car" size={24} /> Voitures
				</button>}
			</div>

			{events.isError && <ErrorBox error={events.error} retry={() => events.refetch()} />}
			{canSeeCars && showCars && trips.isError && <ErrorBox error={trips.error} retry={() => trips.refetch()} />}
			{canSeeCars && showCars && trips.isPending && <p className="text-sm text-base-content/70 mb-3">Chargement des réservations de voitures…</p>}
			{events.isPending ? (
				<Loading />
			) : (
				<div className="min-w-0 overflow-x-auto pb-2" role="region" aria-label="Agenda de la semaine" tabIndex={0}>
					<div className="week grid gap-3.5 lg:min-w-[54rem] lg:grid-cols-7 lg:gap-2 deal">
						{days.map((d, i) => (
							<section key={d.toISOString()} className="min-w-0 flex gap-3 lg:flex-col lg:gap-2">
								<button
									className={`leaf ${isToday(d) ? 'today' : ''}`}
									aria-label={`Ajouter le ${fmt(d, 'EEEE d MMMM')}`}
									onClick={() => {
										setNewDay(d);
										setEditing('new');
									}}
								>
									<span>{fmt(d, 'EEE').replace('.', '')}</span>
									<b>{fmt(d, 'd')}</b>
								</button>
								{byDay[i]!.length === 0 ? (
									<p className="self-center lg:self-auto lg:text-center text-base-content/55">Rien de prévu</p>
								) : (
									<ul className="flex-1 min-w-0 flex flex-col gap-2">
										{byDay[i]!.map((it) =>
											it.type === 'event' ? (
												<EventRow key={it.key} occ={it.occ} day={d} onClick={() => setEditing(it.occ)} />
											) : (
												<TripRow key={it.key} shape={shapes[it.trip.car_id] ?? 'city'} trip={it.trip} start={it.start} end={it.end} day={d} onClick={() => openTrip(it.trip.id)} />
											),
										)}
									</ul>
								)}
							</section>
						))}
					</div>
				</div>
			)}

			<Fab
				onClick={() => {
					setNewDay(null);
					setEditing('new');
				}}
				label="Ajouter un événement"
			/>
			{editing && (
				<EventModal
					key={editing === 'new' ? 'new' : editing.key}
					occurrence={editing === 'new' ? null : editing}
					defaultDay={newDay}
					onClose={() => setEditing(null)}
				/>
			)}
			{calendars && <CalendarsModal onClose={() => setCalendars(false)} />}
			{canSeeCars && selectedTrip && <TripModal key={selectedTrip} tripId={selectedTrip} onClose={closeTrip} />}
		</>
	);
}

const tint = (color: string) => ({ '--c': color }) as CSSProperties;

function EventRow({ occ, day, onClick }: { occ: Occurrence; day: Date; onClick: () => void }) {
	const start = new Date(occ.occurrence_start);
	const end = new Date(occ.occurrence_end);
	return (
		<li className="min-w-0">
			<button className="slip" style={tint(occ.user_color)} onClick={onClick}>
				<Thing name={EVENT_CATEGORIES[occ.category]?.art ?? 'pin'} size={30} />
				<span className="min-w-0 flex-1">
					<span className="block font-bold leading-tight break-words">{occ.title}</span>
					<span className="flex flex-wrap items-center gap-x-2 text-sm text-base-content/75">
						<span className="whitespace-nowrap">{occ.all_day ? 'Journée' : dailyTimeRange(start, end, day)}</span>
						{occ.location && <span className="flex items-center gap-1 min-w-0"><MapPin size={14} className="shrink-0" /> <span className="truncate">{occ.location}</span></span>}
						{occ.recurrence && <Repeat size={14} className="shrink-0" aria-label="Récurrent" />}
						{occ.private && <Lock size={14} className="shrink-0" aria-label="Privé" />}
						{occ.feed_id && <span>importé</span>}
					</span>
				</span>
				<Avatar userId={occ.user_id} name={occ.user_name} color={occ.user_color} size="xs" />
			</button>
		</li>
	);
}

function TripRow({ trip, shape, start, end, day, onClick }: { trip: Trip; shape: string; start: Date; end: Date; day: Date; onClick: () => void }) {
	// « Maintenant » sert à placer une sortie sans retour prévu, pas à inventer une heure de retour.
	const unknownEnd = trip.status === 'ongoing' && !trip.end_at && !trip.returned_at && isSameDay(end, day);
	return (
		<li className="min-w-0">
			<button type="button" className="slip" style={tint(trip.user_color)} onClick={onClick} aria-label={`Voir les détails de ${trip.car_name}, réservation de ${trip.user_name}`}>
				<CarPicture shape={shape} color={trip.car_color} className="w-9 shrink-0" />
				<span className="min-w-0 flex-1">
					<span className="block font-bold leading-tight break-words">{trip.car_name}{(trip.destination || trip.reason) && <span className="font-medium"> · {trip.destination || trip.reason}</span>}</span>
					<span className="flex flex-wrap items-center gap-x-2 text-sm text-base-content/75">
						<span className="whitespace-nowrap">{dailyTimeRange(start, unknownEnd ? null : end, day)}</span>
						{trip.status === 'ongoing' && <span>en ce moment</span>}
						{trip.status === 'planned' && trip.priority === 'high' && <TripPriority priority={trip.priority} />}
						{trip.public_transport_impossible && <span>pas de transports</span>}
					</span>
				</span>
				<Avatar userId={trip.user_id} name={trip.user_name} color={trip.user_color} size="xs" />
			</button>
		</li>
	);
}
