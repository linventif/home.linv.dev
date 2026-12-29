import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { ART } from '../home/house/furniture';
import { paletteOf } from '../home/house/palette';
import { lookAt } from '../home/look';
import { ROOM_COLORS } from '../home/model';
import { useInbox } from '../lib/inbox';
import { useAppIcon } from '../lib/appIcon';
import { syncBars } from '../lib/bars';
import { pageShown, useMove } from '../lib/move';
import { autoEnablePush } from '../lib/push';
import { isIn, openRooms, stops, type Stop } from '../lib/rooms';
import { useSwipe, type Side } from '../lib/swipe';
import { useDark } from '../lib/theme';
import type { Me } from '../lib/types';
import { Count, Dock, RoomIcon } from './Dock';
import { RoomTop } from './RoomTop';
import { Thing, type ThingName } from './Thing';
import { Avatar, PageSay } from './ui';

/** Pages outside the rooms: their name, and the colour of their walls. */
const PAGES: Record<string, { title: string; color: string }> = {
	notifications: { title: 'Boîte aux lettres', color: '#a9c7e6' },
	profile: { title: 'Mon compte', color: '#efd9c4' },
	admin: { title: 'Réglages', color: '#cfe0ee' },
	house: { title: 'Maison connectée', color: '#a9c7e6' },
};

export default function Layout({ me }: { me: Me }) {
	const { pathname } = useLocation();
	const qc = useQueryClient();
	const back = useNavigate();
	const move = useMove();
	useEffect(() => {
		// A failure stays visible: the mailbox then offers to turn notifications on.
		void autoEnablePush(me.id).catch(() => {}).then(() => qc.invalidateQueries({ queryKey: ['push'] }));
	}, [me.id, qc]);
	const area = useRef<HTMLDivElement>(null);
	const page = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		// Not returned: recent browsers give a promise, which React would take for a cleanup.
		// The living room opens on the last message.
		if (pathname !== '/chat') window.scrollTo(0, 0);
		if (page.current) page.current.style.transform = '';
		pageShown();
	}, [pathname]);
	useAppIcon(me);
	const dark = useDark();
	useEffect(syncBars);

	const inbox = useInbox();
	const [say, setSay] = useState<HTMLElement | null>(null);
	const rooms = openRooms(me);
	const place = pathname.split('/')[1] ?? '';
	const room = rooms.find((r) => r.parts.some((p) => isIn(pathname, p.to)));
	const home = pathname === '/';
	const tabs = room && room.parts.length > 1 ? room.parts : [];
	const title = room?.label ?? PAGES[place]?.title ?? '';
	const path = stops(rooms);
	const here = path.findIndex((s) => s.to !== '/' && isIn(pathname, s.to));
	/** Deeper than the page of a room: a car, a problem. */
	const inside = here > 0 && path[here]!.to !== pathname;
	const counts = { chat: inbox.dashboard?.chat?.unread ?? 0 };
	const cars = inbox.dashboard?.cars ?? [];
	const wide = place === 'agenda' ? 'max-w-7xl' : place === 'admin' ? 'max-w-7xl' : 'max-w-3xl';

	// From room to room the history does not grow: going back always leads to the house.
	const step = (to: string) => {
		const next = path.findIndex((s) => s.to === to);
		if (to === '/') move('/', 'out');
		else move(to, home ? 'in' : here < 0 || next > here ? 'next' : 'prev', { replace: !home && !inside });
	};
	const sides: Partial<Record<Side, Stop>> = home || here < 0 || inside ? {} : { left: path[here - 1], right: path[here + 1] };
	const pull = useSwipe(area, page, { left: !!sides.left, right: !!sides.right }, (side) => step(sides[side]!.to));
	const pulled = pull && sides[pull.side];

	const look = { ...lookAt(new Date()), night: dark };
	const outdoor = !room && !!ART[place]?.outdoor;
	const color = room ? ROOM_COLORS[room.id] : outdoor ? paletteOf(look).sky[0] : PAGES[place]?.color ?? '#f4e6cf';
	const vars = { '--room': color, '--top': `calc(${tabs.length ? '7rem' : '3.75rem'} + env(safe-area-inset-top))` } as CSSProperties;
	const tap = (to: string) => (e: MouseEvent) => {
		if (e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		step(to);
	};

	return (
		<div data-bar-bottom={home ? undefined : ''} className={`${home ? 'bg-base-200' : 'room-page'} min-h-dvh lg:flex`} style={vars}>
			<aside className="hidden lg:flex lg:flex-col w-64 shrink-0 h-dvh sticky top-0 p-4 gap-1.5 overflow-y-auto side">
				<SideLink to="/" art="house" label="Maison" active={home} onClick={tap('/')} />
				{rooms.map((r) => <SideLink key={r.id} to={r.parts[0]!.to} icon={<RoomIcon room={r} cars={cars} size={28} />} label={r.label} color={ROOM_COLORS[r.id]} active={room?.id === r.id} count={r.id === 'chat' ? counts.chat : 0} onClick={tap(r.parts[0]!.to)} />)}
				{me.features.includes('house') && <SideLink to="/house" art="swim" label="Maison connectée" active={place === 'house'} />}
				<div className="mt-auto flex flex-col gap-1.5">
					<SideLink to="/notifications" art="mailbox" label="Boîte aux lettres" active={place === 'notifications'} count={inbox.count} />
					{me.role === 'admin' && <SideLink to="/admin" art="gear" label="Réglages" active={place === 'admin'} />}
					<SideLink to="/profile" icon={<Avatar userId={me.id} avatarAt={me.avatar_at} face={me.face} name={me.name} color={me.color} size="sm" />} label={me.name} active={place === 'profile'} />
				</div>
			</aside>

			<div ref={area} className={`flex-1 min-w-0 ${home ? '' : 'swipe-area'}`}>
				{home ? <Outlet /> : (
					<PageSay.Provider value={say}>
						<header data-bar-top="" className={`room-wall ${outdoor ? 'outdoor' : ''} sticky top-0 z-30 pt-safe lg:hidden`}>
							<div className="flex items-center gap-1 pl-4 pr-3 h-15">
								{inside && <button className="btn btn-ghost btn-circle -ml-3" onClick={() => back(-1)} aria-label="Retour"><ArrowLeft size={26} /></button>}
								<span className="flex-1 min-w-0 truncate font-bold text-[1.625rem]" aria-hidden="true">{title}</span>
								<Link to="/notifications" className="relative grid place-items-center size-12" aria-label={inbox.count ? `Boîte aux lettres : ${inbox.count} à voir` : 'Boîte aux lettres'}>
									<Thing name="mailbox" size={34} />
									{inbox.count > 0 && <Count n={inbox.count} className="absolute top-0 right-0 hop" />}
								</Link>
								<Link to="/profile" aria-label="Mon compte" className="p-1"><Avatar userId={me.id} avatarAt={me.avatar_at} face={me.face} name={me.name} color={me.color} size="md" /></Link>
							</div>
						</header>
						<div ref={page} className="room-content">
							<div className={`${outdoor ? 'outdoor' : ''} room-wall mx-auto lg:mt-6 lg:rounded-3xl lg:overflow-hidden ${wide}`} data-place={place}>
								<RoomTop key={place} place={place} me={me} cars={inside && place === 'cars' ? cars.filter((c) => pathname.endsWith(c.id)) : cars} look={look} mail={inbox.count} say={setSay} />
							</div>
							{tabs.length > 0 && (
								<nav aria-label={title} className={`room-tabs mx-auto ${wide}`}>
									{tabs.map((p) => <Link key={p.to} to={p.to} onClick={tap(p.to)} aria-current={isIn(pathname, p.to) ? 'page' : undefined}>{p.label}</Link>)}
								</nav>
							)}
							<main className={`mx-auto w-full px-4 pt-4 pb-dock lg:pb-10 ${wide}`}>
								{inbox.alerts.length > 0 && place !== 'notifications' && place !== 'house' && (
									<Link to="/notifications" role="alert" className="alert alert-error mb-4 text-base font-semibold">{inbox.alerts[0]!.title}. Touche pour voir.</Link>
								)}
								<Outlet />
							</main>
						</div>
						{pulled && (
							<div className={`next-door ${pull.side} ${pull.ready ? 'ready' : ''}`} style={{ '--room': pulled.room ? ROOM_COLORS[pulled.room] : '#f4e6cf' } as CSSProperties} aria-hidden="true">
								<Thing name={pulled.art} size={40} /><b>{pulled.label}</b>
							</div>
						)}
						<Dock me={me} rooms={rooms} at={room ? rooms.findIndex((r) => r.id === room.id) + 1 : -1} cars={cars} counts={counts} onGo={(to) => step(to)} />
					</PageSay.Provider>
				)}
			</div>
		</div>
	);
}

function SideLink({ to, art, icon, label, active, count = 0, color = '#f4e6cf', onClick }: { to: string; art?: ThingName; icon?: ReactNode; label: string; active: boolean; count?: number; color?: string; onClick?: (e: MouseEvent) => void }) {
	return (
		<Link to={to} onClick={onClick} className="side-link" style={{ '--c': color } as CSSProperties} aria-current={active ? 'page' : undefined}>
			<span className="grid place-items-center w-9 shrink-0">{icon ?? <Thing name={art!} size={30} />}</span>
			<span className="flex-1 min-w-0 truncate">{label}</span>
			{count > 0 && <Count n={count} />}
		</Link>
	);
}

