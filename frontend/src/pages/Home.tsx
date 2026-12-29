import { useEffect } from 'react';
import { Link } from 'react-router';
import { TriangleAlert } from 'lucide-react';
import { syncBars } from '../lib/bars';
import { fmt } from '../lib/format';
import { useMe } from '../lib/hooks';
import { useMove } from '../lib/move';
import { ROOMS, openRooms } from '../lib/rooms';
import { homeStyle } from '../home/styles';
import type { Place } from '../home/model';
import { useHome } from '../home/useHome';
import { Avatar } from '../components/ui';

export default function Home() {
	const me = useMe().data!;
	const move = useMove();
	const { model, now, query, alerts } = useHome();
	useEffect(syncBars);
	const { View } = homeStyle(me.house.style);
	const open = (place: Place, from?: DOMRect) => {
		const go = (to: string) => move(to, 'in', { from });
		if (place === 'mail') return go('/notifications');
		if (place === 'door') return go('/profile');
		if (place === 'outside') return go('/house');
		go((openRooms(me).find((r) => r.id === place) ?? ROOMS[place]).parts[0]!.to);
	};
	const date = fmt(now, 'EEEE d MMMM');
	return (
		<div className="h-dvh">
			<h1 className="sr-only">Maison</h1>
			<View {...model} onOpen={open}>
				<div className="flex-1 min-w-0 flex flex-col gap-2">
					<div className="flex items-center justify-between gap-3">
						<span className="truncate">{date[0]!.toUpperCase() + date.slice(1)}</span>
						<Link to="/profile" aria-label="Mon compte" className="rounded-full ring-3 ring-white/70 lg:hidden">
							<Avatar userId={me.id} avatarAt={me.avatar_at} face={me.face} name={me.name} color={me.color} size="md" />
						</Link>
					</div>
					{alerts.map((a) => (
						<Link key={a.id} to="/notifications" role="alert" className="flex items-center gap-3 rounded-2xl bg-error text-white px-4 py-3 text-lg leading-tight shadow-lg">
							<TriangleAlert size={26} className="shrink-0" /> <span className="min-w-0">{a.title}<small className="block font-medium">{a.device_name}. Touche pour voir.</small></span>
						</Link>
					))}
					{query.isError && (
						<button className="self-start rounded-2xl bg-white text-[#33241c] px-4 py-2 text-base font-semibold shadow" onClick={() => query.refetch()}>Pas de connexion. Réessayer</button>
					)}
				</div>
			</View>
		</div>
	);
}
