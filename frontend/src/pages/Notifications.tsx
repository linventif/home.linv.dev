import { useState } from 'react';
import { Link } from 'react-router';
import { CalendarClock, Check } from 'lucide-react';
import { post } from '../lib/api';
import { ago, dayTime } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import { useInbox, useIotAlerts } from '../lib/inbox';
import type { CarNotification } from '../lib/types';
import { ChoreList } from '../components/ChoreList';
import { InstallPrompt } from '../components/InstallPrompt';
import { IotAlerts } from '../components/IotAlerts';
import { PasskeyPrompt } from '../components/PasskeyPrompt';
import { PushPrompt } from '../components/PushPrompt';
import { TripModal } from '../components/TripModal';
import { Thing } from '../components/Thing';
import { Avatar, Empty, ErrorBox, Loading, More, PageHeader } from '../components/ui';
import { IssueRow } from './Issues';

/** The only place for notifications: what waits for you first, then what this phone still needs. */
export default function Notifications() {
	const me = useMe().data!;
	const inbox = useInbox();
	const alerts = useIotAlerts();
	const [tripId, setTripId] = useState<string | null>(null);
	const read = useAction((ids: string[]) => Promise.all(ids.map((id) => post(`/car-notifications/${id}/read`))), { invalidate: [['car-notifications']] });
	const chat = me.features.includes('chat');
	const unread = inbox.dashboard?.chat?.unread ?? 0;
	const openTrip = (n: CarNotification) => {
		setTripId(n.trip_id);
		if (!n.read_at) read.mutate([n.id]);
	};
	return (
		<div className="flex flex-col gap-4 deal">
			<PageHeader title="Boîte aux lettres" subtitle={inbox.loading || inbox.failed ? undefined : inbox.count ? `Tu as ${inbox.count} chose${inbox.count > 1 ? 's' : ''} à voir` : 'Rien pour toi, profite !'} />
			{inbox.failed && <ErrorBox error={inbox.failed.error} retry={() => inbox.failed?.refetch()} />}
			{inbox.loading && <Loading />}
			<IotAlerts query={alerts} />

			{inbox.cars.length > 0 && (
				<section className="flex flex-col gap-2">
					<div className="flex items-center justify-between gap-2">
						<h2 className="text-xl">Voitures</h2>
						{inbox.cars.length > 1 && <button className="btn btn-ghost btn-sm" disabled={read.isPending} onClick={() => read.mutate(inbox.cars.map((n) => n.id))}>Tout est vu</button>}
					</div>
					{inbox.cars.map((n) => (
						<article key={n.id} className="letter">
							<h3 className="text-xl leading-tight">{n.title.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '')}</h3>
							<p className="mt-1 whitespace-pre-wrap break-words">{n.body}</p>
							<p className="text-sm text-base-content/70 mt-1">{dayTime(n.created_at)}</p>
							<div className="flex flex-wrap gap-2 mt-3">
								<button className="btn btn-primary" onClick={() => openTrip(n)}><CalendarClock size={18} /> Voir</button>
								<button className="btn" disabled={read.isPending} onClick={() => read.mutate([n.id])}><Check size={18} /> C’est vu</button>
							</div>
						</article>
					))}
				</section>
			)}
			{inbox.chores.length > 0 && (
				<section className="flex flex-col gap-2">
					<h2 className="text-xl">C’est ton tour</h2>
					<ChoreList chores={inbox.chores} today={inbox.today} />
				</section>
			)}
			{inbox.issues.length > 0 && (
				<section className="flex flex-col gap-2">
					<h2 className="text-xl">Soucis pour toi</h2>
					{inbox.issues.map((i) => <IssueRow key={i.id} issue={i} />)}
				</section>
			)}
			{!inbox.loading && !inbox.failed && inbox.count === 0 && <Empty art="mailbox" title="Rien ne t’attend" />}

			{chat && (
				<Link to="/chat" className="btn btn-lg h-auto py-3 justify-start">
					<Thing name="sofa" size={34} /> {unread ? `${unread} message${unread > 1 ? 's' : ''} au salon` : 'Les nouvelles sont au salon'}
				</Link>
			)}
			<PushPrompt />
			<InstallPrompt />
			<PasskeyPrompt me={me} />

			{!chat && (inbox.dashboard?.activity.length ?? 0) > 0 && (
				<section className="flex flex-col gap-2">
					<h2 className="text-xl">Dernières nouvelles</h2>
					<ul className="paper rows [&>li]:px-3 [&>li]:py-2">
						{inbox.dashboard!.activity.map((a) => (
							<li key={a.id} className="flex items-center gap-3">
								<Avatar userId={a.user_id} name={a.user_name} color={a.user_color} size="xs" />
								<span className="flex-1 min-w-0"><b>{a.user_name ?? 'Quelqu’un'}</b> {a.summary}</span>
								<span className="text-sm text-base-content/70 shrink-0">{ago(a.created_at)}</span>
							</li>
						))}
					</ul>
				</section>
			)}
			{inbox.seenCars.length > 0 && (
				<More label="Déjà vues">
					<ul className="flex flex-col rows">
						{inbox.seenCars.slice(0, 30).map((n) => (
							<li key={n.id}>
								<button className="w-full text-left py-3" onClick={() => openTrip(n)}><b className="font-medium">{n.title}</b><span className="block text-sm text-base-content/65">{n.body}</span></button>
							</li>
						))}
					</ul>
				</More>
			)}
			{tripId && <TripModal tripId={tripId} onClose={() => setTripId(null)} />}
		</div>
	);
}
