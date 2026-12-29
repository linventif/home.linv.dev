import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { startOfDay } from 'date-fns';
import { CalendarPlus, ChevronRight, ShoppingCart, TriangleAlert } from 'lucide-react';
import { get } from '../lib/api';
import { EVENT_CATEGORIES, ago, dayLabel, range } from '../lib/format';
import { useMe } from '../lib/hooks';
import { isNativeApp } from '../lib/native';
import type { Dashboard, Issue, Occurrence } from '../lib/types';
import { CarCard } from '../components/CarCard';
import { CarNotifications } from '../components/CarNotifications';
import { TodayChores } from '../components/TodayChores';
import { EventModal } from '../components/EventModal';
import { PushPrompt } from '../components/PushPrompt';
import { InstallPrompt } from '../components/InstallPrompt';
import { IotAlerts, useIotAlerts } from '../components/IotAlerts';
import { Avatar, ErrorBox, Loading } from '../components/ui';
import { IssueFormModal, IssueRow } from './Issues';
import { NoteCard } from './Notes';
import { ExpiryBadge } from './Inventory';

function greeting(): string {
	const h = new Date().getHours();
	if (h < 5) return 'Bonne nuit';
	if (h < 12) return 'Bonjour';
	if (h < 18) return 'Bon après-midi';
	return 'Bonsoir';
}

function Section({ title, to, children }: { title: string; to?: string; children: React.ReactNode }) {
	return (
		<section className="flex flex-col gap-2">
			<div className="flex items-center justify-between">
				<h2 className="font-semibold text-lg">{title}</h2>
				{to && (
					<Link to={to} className="btn btn-ghost btn-xs">
						Tout voir <ChevronRight size={14} />
					</Link>
				)}
			</div>
			{children}
		</section>
	);
}

function IssueSection({ issues, title = 'À faire à la maison' }: { issues: Issue[]; title?: string }) {
	if (issues.length === 0) return null;
	return (
		<Section title={title} to="/issues">
			<ul className="flex flex-col gap-2">
				{issues.slice(0, 4).map((i) => (
					<li key={i.id}>
						<IssueRow issue={i} />
					</li>
				))}
			</ul>
		</Section>
	);
}

export default function Home() {
	const alerts = useIotAlerts();
	const activeAlertCount = (alerts.data ?? []).filter((alert) => !alert.resolved_at).length;
	const allowInstallPopup = alerts.isSuccess && activeAlertCount === 0;
	return (
		<div className="flex min-w-0 flex-col gap-6">
			<IotAlerts query={alerts} />
			<HomeDashboard allowInstallPopup={allowInstallPopup} activeAlertCount={activeAlertCount} />
		</div>
	);
}

function HomeDashboard({ allowInstallPopup, activeAlertCount }: { allowInstallPopup: boolean; activeAlertCount: number }) {
	const me = useMe().data!;
	const dash = useQuery({
		queryKey: ['dashboard', me.id],
		queryFn: () => get<Dashboard>(`/dashboard?day_start=${startOfDay(new Date()).toISOString()}`),
		refetchInterval: 60_000,
	});
	const [reporting, setReporting] = useState(false);
	const [addingEvent, setAddingEvent] = useState(false);
	const [viewingEvent, setViewingEvent] = useState<Occurrence | null>(null);

	if (dash.isPending) return <Loading />;
	if (dash.isError) return <ErrorBox error={dash.error} retry={() => dash.refetch()} />;
	const d = dash.data;
	const firstName = me.name.split(' ')[0];
	const can = (feature: string) => me.features.includes(feature);
	const priorityIssues = d.open_issues.filter((i) => i.assigned_to === null || i.assigned_to === me.id);
	const otherIssues = d.open_issues.filter((i) => i.assigned_to !== null && i.assigned_to !== me.id);

	const prompts = (
		<>
			{allowInstallPopup && <InstallPrompt autoOpen />}
			<PushPrompt />
		</>
	);

	return (
		<div className="flex flex-col gap-6">
			<div>
				<h1 className="text-2xl font-bold">
					{greeting()} {firstName} 👋
				</h1>
				<p className="text-base-content/60 text-sm">
					{activeAlertCount > 0 ? `${activeAlertCount} alerte${activeAlertCount > 1 ? 's' : ''} à vérifier.` : d.open_issues.length === 0 ? 'Le point sur la maison aujourd’hui.' : `${d.open_issues.length} chose${d.open_issues.length > 1 ? 's' : ''} à faire à la maison.`}
				</p>
			</div>

			{/* Dans l'appli Android, les autorisations qui manquent passent en premier. */}
			{isNativeApp && prompts}
			<TodayChores />
			<CarNotifications />
			<IssueSection issues={priorityIssues} />
			{!isNativeApp && prompts}

			{(can('agenda') || can('issues')) && <div className={`grid gap-2 ${can('agenda') && can('issues') ? 'grid-cols-2' : 'grid-cols-1'}`}>
				{can('agenda') && <button className="btn btn-soft btn-primary h-auto py-3 flex-col gap-1" onClick={() => setAddingEvent(true)}>
					<CalendarPlus size={22} /> Ajouter à l'agenda
				</button>}
				{can('issues') && <button className="btn btn-soft btn-warning h-auto py-3 flex-col gap-1" onClick={() => setReporting(true)}>
					<TriangleAlert size={22} /> Signaler un souci
				</button>}
			</div>}

			{can('shopping') && <Link to="/shopping" className="flex items-center gap-3 rounded-box bg-base-100 border border-base-300 p-3 hover:border-primary transition">
				<div className="w-10 h-10 rounded-xl grid place-items-center bg-secondary/15 text-secondary shrink-0">
					<ShoppingCart size={20} />
				</div>
				<div className="min-w-0 flex-1">
					<div className="font-medium">
						{d.shopping.length === 0 ? 'Liste de courses vide' : `${d.shopping.length} article${d.shopping.length > 1 ? 's' : ''} à acheter`}
					</div>
					{d.shopping.length > 0 && <div className="text-xs text-base-content/60 truncate">{d.shopping.slice(0, 8).join(', ')}</div>}
				</div>
				<ChevronRight size={18} className="opacity-50" />
			</Link>}

			{(d.expiring.length > 0 || d.low_stock.length > 0) && (
				<Link to="/inventory" className="rounded-box bg-base-100 border border-warning/50 p-3 hover:border-warning transition flex flex-col gap-1.5">
					<div className="font-medium flex items-center gap-2">📦 Inventaire</div>
					{d.expiring.map((i) => (
						<div key={i.id} className="text-sm flex items-center gap-2">
							<ExpiryBadge date={i.expires_on} /> {i.name}
						</div>
					))}
					{d.low_stock.map((i) => (
						<div key={i.id} className="text-sm flex items-center gap-2">
							<span className="badge badge-sm badge-warning">Il en reste peu</span> {i.name}
						</div>
					))}
				</Link>
			)}

			{d.cars.length > 0 && (
				<Section title="Voitures" to="/cars">
					<div className="grid gap-3 sm:grid-cols-2">
						{d.cars.map((c) => (
							<CarCard key={c.id} car={c} compact />
						))}
					</div>
				</Section>
			)}

			{can('agenda') && <Section title="Aujourd'hui & demain" to="/agenda">
				{d.events.length === 0 ? (
					<p className="text-sm text-base-content/50">Rien dans l'agenda.</p>
				) : (
					<ul className="list bg-base-100 rounded-box border border-base-300">
						{d.events.slice(0, 8).map((o) => (
							<li key={o.key} className="list-row items-center py-2.5">
								<div className="w-1 self-stretch rounded-full" style={{ backgroundColor: o.user_color }} />
								<button className="min-w-0 text-left rounded-lg hover:bg-base-200 focus-visible:outline focus-visible:outline-primary" onClick={() => setViewingEvent(o)} aria-label={`Voir les détails de ${o.title}`}>
									<span className="block font-medium truncate">
										{EVENT_CATEGORIES[o.category]?.emoji} {o.title}
									</span>
									<span className="block text-xs text-base-content/60">
										<span className="capitalize">{dayLabel(o.occurrence_start)}</span> · {range(o.occurrence_start, o.occurrence_end, o.all_day)}
									</span>
								</button>
								<Avatar userId={o.user_id} name={o.user_name} color={o.user_color} size="xs" />
							</li>
						))}
					</ul>
				)}
			</Section>}

			<IssueSection issues={otherIssues} title={priorityIssues.length ? 'Autres signalements' : 'À faire à la maison'} />

			{d.pinned_notes.length > 0 && (
				<Section title="Notes épinglées" to="/notes">
					<div className="columns-1 sm:columns-2 gap-3 [&>*]:mb-3">
						{d.pinned_notes.map((n) => (
							<NoteCard key={n.id} note={n} />
						))}
					</div>
				</Section>
			)}

			{d.activity.length > 0 && (
				<Section title="Dernières nouvelles">
					<ul className="flex flex-col gap-2.5">
						{d.activity.map((a) => (
							<li key={a.id} className="flex items-center gap-3 text-sm">
								<Avatar userId={a.user_id} name={a.user_name} color={a.user_color} size="xs" />
								<span className="flex-1 min-w-0">
									<b>{a.user_name ?? 'Quelqu’un'}</b> {a.summary}
								</span>
								<span className="text-xs text-base-content/50 shrink-0">{ago(a.created_at)}</span>
							</li>
						))}
					</ul>
				</Section>
			)}

			{reporting && <IssueFormModal onClose={() => setReporting(false)} />}
			{addingEvent && <EventModal occurrence={null} defaultDay={null} onClose={() => setAddingEvent(false)} />}
			{viewingEvent && <EventModal occurrence={viewingEvent} defaultDay={null} onClose={() => setViewingEvent(null)} />}
		</div>
	);
}
