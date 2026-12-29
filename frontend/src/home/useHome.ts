import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { carShape } from '../components/CarShape';
import { get } from '../lib/api';
import { useChores } from '../lib/chores';
import { useMe } from '../lib/hooks';
import { useDashboard, useInbox } from '../lib/inbox';
import { ROOMS, openRooms } from '../lib/rooms';
import type { HomeOverview } from '../lib/types';
import { lookAt } from './look';
import type { HomeModel, Place, RoomId } from './model';
import { homeTags } from './tags';

const NAMES = {
	...(Object.fromEntries(Object.entries(ROOMS).map(([id, r]) => [id, r.label])) as Record<RoomId, string>),
	mail: 'Boîte aux lettres', door: 'Mon compte', outside: 'Maison connectée',
} satisfies Record<Place, string>;

/** The clock of the home screen: sky, date and times stay right on a screen left on. */
function useNow() {
	const [now, setNow] = useState(() => new Date());
	useEffect(() => {
		const timer = setInterval(() => setNow(new Date()), 60_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

/** Gathers everything a home style needs, whatever its drawing. */
export function useHome(): { model: HomeModel; now: Date; query: ReturnType<typeof useDashboard>; alerts: ReturnType<typeof useInbox>['alerts'] } {
	const me = useMe().data!;
	const now = useNow();
	const query = useDashboard(me);
	const chores = useChores(me.features.includes('chores'));
	const inbox = useInbox();
	const pool = me.features.includes('house') && me.house.equipment.includes('pool');
	const home = useQuery({ queryKey: ['home'], queryFn: () => get<HomeOverview>('/home'), refetchInterval: 60_000, enabled: pool });
	const open = useMemo(() => openRooms(me), [me]);
	const rooms = useMemo(() => open.map((r) => r.id), [open]);
	const temp = home.data?.pool?.poolTemp;
	return {
		now, query, alerts: inbox.alerts,
		model: {
			rooms, names: NAMES,
			tags: query.data ? homeTags(open, query.data, chores.data, me, now) : {},
			cars: query.data?.cars.map((c) => ({ id: c.id, name: c.name, color: c.color, shape: carShape(c), away: !!c.current, charge: c.charge })) ?? [],
			outside: me.features.includes('house') ? me.house.equipment.map((kind) => ({ kind, label: kind === 'pool' && temp != null ? `${Math.round(temp)}°` : undefined })) : [],
			roof: me.house.roof, look: lookAt(now), day: now.getDate(), mail: inbox.count,
		},
	};
}
