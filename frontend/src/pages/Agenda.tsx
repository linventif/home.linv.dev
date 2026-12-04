import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { addDays, addWeeks, isSameDay, isToday, startOfWeek } from 'date-fns';
import { CalendarPlus, ChevronLeft, ChevronRight, Lock, MapPin, Repeat, Settings2 } from 'lucide-react';
import { get } from '../lib/api';
import { EVENT_CATEGORIES, dailyTimeRange, fmt } from '../lib/format';
import { useMe, useMembers } from '../lib/hooks';
import type { Occurrence, Trip } from '../lib/types';
import { Avatar, ErrorBox, Fab, Loading, PageHeader } from '../components/ui';
import { EventModal } from '../components/EventModal';
import { CalendarsModal } from '../components/CalendarsModal';
import { TripModal, TripPriority } from '../components/TripModal';
import { CarNotifications } from '../components/CarNotifications';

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
				subtitle="Les emplois du temps de tout le monde"
				action={
					<button className="btn btn-sm btn-ghost" onClick={() => setCalendars(true)}>
						<Settings2 size={16} /> <span className="hidden sm:inline">Mes calendriers</span>
					</button>
				}
			/>
			{canSeeCars && <CarNotifications />}

			<div className="flex items-center justify-between gap-2 mb-3">
				<button className="btn btn-sm btn-square" onClick={() => setWeekStart((w) => addWeeks(w, -1))} aria-label="Semaine précédente">
					<ChevronLeft size={18} />
				</button>
				<button
					className="btn btn-sm btn-ghost flex-1 font-semibold"
					onClick={() => setWeekStart(startOfWeek(new Date(), { weekStartsOn: 1 }))}
					title="Revenir à cette semaine"
				>
					{isCurrentWeek ? 'Cette semaine' : label}
				</button>
				<button className="btn btn-sm btn-square" onClick={() => setWeekStart((w) => addWeeks(w, 1))} aria-label="Semaine suivante">
					<ChevronRight size={18} />
				</button>
			</div>

			<div className="flex gap-2 overflow-x-auto pb-2 mb-2 -mx-4 px-4">
				<button className={`btn btn-xs rounded-full ${who === null ? 'btn-primary' : ''}`} onClick={() => setWho(null)}>
					Tout le monde
				</button>
				{members.data?.map((m) => (
					<button
						key={m.id}
						className={`btn btn-xs rounded-full gap-1.5 ${who === m.id ? 'btn-primary' : ''}`}
						onClick={() => setWho(who === m.id ? null : m.id)}
					>
						<span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: m.color }} />
						{m.id === me.id ? 'Moi' : m.name}
					</button>
				))}
				{canSeeCars && <button className={`btn btn-xs rounded-full ${showCars ? 'btn-secondary' : ''}`} onClick={() => setShowCars((v) => !v)}>
					🚗 Voitures
				</button>}
			</div>

			{events.isError && <ErrorBox error={events.error} retry={() => events.refetch()} />}
			{canSeeCars && showCars && trips.isError && <ErrorBox error={trips.error} retry={() => trips.refetch()} />}
			{canSeeCars && showCars && trips.isPending && <p className="text-sm text-base-content/60 mb-3">Chargement des réservations de voitures…</p>}
			{events.isPending ? (
				<Loading />
			) : (
				<div className="min-w-0 overflow-x-auto pb-2" role="region" aria-label="Agenda de la semaine" tabIndex={0}>
					<div className="grid gap-3 lg:min-w-[80rem] lg:grid-cols-7 lg:gap-2">
						{days.map((d, i) => (
							<section key={d.toISOString()} className={`min-w-0 rounded-box bg-base-100 border ${isToday(d) ? 'border-primary' : 'border-base-300'} p-3 lg:min-h-40`}>
								<header className="flex items-center justify-between gap-2 mb-2">
									<h3 className={`font-semibold capitalize lg:text-sm ${isToday(d) ? 'text-primary' : ''}`}>
										{fmt(d, 'EEEE d')}
										<span className="lg:hidden font-normal text-base-content/50"> {fmt(d, 'MMMM')}</span>
									</h3>
									<button
										className="btn btn-ghost btn-xs btn-circle shrink-0"
										aria-label="Ajouter ce jour-là"
										onClick={() => {
											setNewDay(d);
											setEditing('new');
										}}
									>
										<CalendarPlus size={15} />
									</button>
								</header>
								{byDay[i]!.length === 0 ? (
									<p className="text-xs text-base-content/40">Rien de prévu</p>
								) : (
									<ul className="flex flex-col gap-1.5">
										{byDay[i]!.map((it) =>
											it.type === 'event' ? (
												<EventRow key={it.key} occ={it.occ} day={d} onClick={() => setEditing(it.occ)} />
											) : (
												<TripRow key={it.key} trip={it.trip} start={it.start} end={it.end} day={d} onClick={() => openTrip(it.trip.id)} />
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

function EventRow({ occ, day, onClick }: { occ: Occurrence; day: Date; onClick: () => void }) {
	const start = new Date(occ.occurrence_start);
	const end = new Date(occ.occurrence_end);
	return (
		<li className="min-w-0">
			<button
				className="w-full min-w-0 text-left flex items-stretch gap-2 rounded-lg hover:bg-base-200 p-1.5 -m-0.5 transition"
				onClick={onClick}
			>
				<span className="w-1 rounded-full shrink-0" style={{ backgroundColor: occ.user_color }} />
				<span className="min-w-0 flex-1">
					<span className="flex items-center justify-between gap-2 mb-1">
						<span className="text-xs text-base-content/60 whitespace-nowrap">
							{occ.all_day ? 'Journée' : dailyTimeRange(start, end, day)}
						</span>
						<Avatar userId={occ.user_id} name={occ.user_name} color={occ.user_color} size="xs" />
					</span>
					<span className="block text-sm font-medium leading-snug break-words">
						{EVENT_CATEGORIES[occ.category]?.emoji} {occ.title}
					</span>
					{(occ.recurrence || occ.private || occ.feed_id) && (
						<span className="flex flex-wrap items-center gap-1 mt-1 text-base-content/60">
							{occ.recurrence && <Repeat size={11} className="shrink-0" aria-label="Récurrent" />}
							{occ.private && <Lock size={11} className="shrink-0" aria-label="Privé" />}
							{occ.feed_id && <span className="badge badge-ghost badge-xs">importé</span>}
						</span>
					)}
					{occ.location && (
						<span className="flex items-center gap-1 mt-1 text-xs text-base-content/50">
							<MapPin size={11} className="shrink-0" /> <span className="truncate">{occ.location}</span>
						</span>
					)}
				</span>
			</button>
		</li>
	);
}

function TripRow({ trip, start, end, day, onClick }: { trip: Trip; start: Date; end: Date; day: Date; onClick: () => void }) {
	// « Maintenant » sert à placer une sortie sans retour prévu, pas à inventer une heure de retour.
	const unknownEnd = trip.status === 'ongoing' && !trip.end_at && !trip.returned_at && isSameDay(end, day);
	return (
		<li className="min-w-0">
			<button type="button" className="w-full min-w-0 text-left flex items-stretch gap-2 p-1.5 -m-0.5 rounded-lg bg-base-200/60 hover:bg-base-200 transition" onClick={onClick} aria-label={`Voir les détails de ${trip.car_name}, réservation de ${trip.user_name}`}>
				<span className="w-1 rounded-full shrink-0" style={{ backgroundColor: trip.car_color }} />
				<span className="min-w-0 flex-1">
					<span className="flex items-center justify-between gap-2 mb-1">
						<span className="text-xs text-base-content/60 whitespace-nowrap">
							{dailyTimeRange(start, unknownEnd ? null : end, day)}
						</span>
						<Avatar userId={trip.user_id} name={trip.user_name} color={trip.user_color} size="xs" />
					</span>
					{(trip.status === 'planned' || trip.status === 'ongoing') && (
						<span className="block text-xs text-base-content/60 mb-1">{trip.status === 'planned' ? 'Réservée' : 'En cours'}</span>
					)}
					<span className="block text-sm font-medium leading-snug break-words">
						🚗 {trip.car_name}
						{trip.destination && <span className="font-normal text-base-content/60"> · {trip.destination}</span>}
					</span>
					{trip.reason && <span className="block text-sm text-base-content/70 mt-1 break-words">{trip.reason}</span>}
					<span className="flex flex-wrap gap-1 mt-1"><TripPriority priority={trip.priority} />{trip.public_transport_impossible && <span className="text-xs text-base-content/70">Transports impossibles</span>}</span>
				</span>
			</button>
		</li>
	);
}
