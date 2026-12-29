import { useEffect, type CSSProperties } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { Bell, House, Settings, Waves, type LucideIcon } from 'lucide-react';
import { ROOM_COLORS } from '../home/model';
import { useInbox } from '../lib/inbox';
import { useAppIcon } from '../lib/appIcon';
import { syncBars } from '../lib/bars';
import { autoEnablePush } from '../lib/push';
import { isIn, openRooms, type OpenRoom } from '../lib/rooms';
import type { Me } from '../lib/types';
import { Avatar } from './ui';

/** Pages outside the rooms. */
const PAGES: [path: string, title: string][] = [['/notifications', 'Boîte aux lettres'], ['/profile', 'Mon compte'], ['/admin', 'Réglages de la maison'], ['/house', 'Maison connectée']];
/** Rooms in the bottom bar, next to the house. The others are one tap further, in the house. */
const IN_DOCK = 5;

export default function Layout({ me }: { me: Me }) {
	const { pathname } = useLocation();
	const qc = useQueryClient();
	useEffect(() => {
		// A failure stays visible: the mailbox then offers to turn notifications on.
		void autoEnablePush(me.id).catch(() => {}).then(() => qc.invalidateQueries({ queryKey: ['push'] }));
	}, [me.id, qc]);
	useEffect(() => {
		// Not returned: recent browsers give a promise, which React would take for a cleanup.
		window.scrollTo(0, 0);
	}, [pathname]);
	useAppIcon(me);
	useEffect(syncBars);

	const inbox = useInbox();
	const rooms = openRooms(me);
	const room = rooms.find((r) => r.parts.some((p) => isIn(pathname, p.to)));
	const home = pathname === '/';
	const tabs = room && room.parts.length > 1 ? room.parts : [];
	const title = room?.label ?? PAGES.find(([path]) => isIn(pathname, path))?.[1] ?? '';
	const badge = (id: OpenRoom['id']) => (id === 'chat' ? inbox.dashboard?.chat?.unread ?? 0 : 0);
	const wide = isIn(pathname, '/agenda') ? 'max-w-none' : isIn(pathname, '/admin') ? 'max-w-7xl' : 'max-w-3xl';
	const vars = { '--room': room ? ROOM_COLORS[room.id] : 'var(--color-base-100)', '--top': `calc(${tabs.length ? '6.75rem' : '3.75rem'} + env(safe-area-inset-top))` } as CSSProperties;

	return (
		<div className="min-h-dvh bg-base-200 lg:flex" style={vars}>
			<aside className="hidden lg:flex lg:flex-col w-60 shrink-0 bg-base-100 border-r border-base-300 h-dvh sticky top-0 p-4 gap-2 overflow-y-auto">
				<ul className="menu w-full gap-1 p-0 text-base">
					<SideLink to="/" icon={House} label="Maison" active={home} />
					{rooms.map((r) => <SideLink key={r.id} to={r.parts[0]!.to} icon={r.icon} label={r.label} active={room?.id === r.id} count={badge(r.id)} />)}
					{me.features.includes('house') && <SideLink to="/house" icon={Waves} label="Maison connectée" active={isIn(pathname, '/house')} />}
				</ul>
				<ul className="menu w-full gap-1 p-0 text-base mt-auto">
					<SideLink to="/notifications" icon={Bell} label="Boîte aux lettres" active={isIn(pathname, '/notifications')} count={inbox.count} />
					{me.role === 'admin' && <SideLink to="/admin" icon={Settings} label="Réglages" active={isIn(pathname, '/admin')} />}
				</ul>
				<NavLink to="/profile" className="flex items-center gap-3 p-2 rounded-box hover:bg-base-200">
					<Avatar userId={me.id} avatarAt={me.avatar_at} face={me.face} name={me.name} color={me.color} size="md" />
					<span className="font-medium truncate">{me.name}</span>
				</NavLink>
			</aside>

			<div className="flex-1 min-w-0">
				{home ? <Outlet /> : (
					<>
						<header data-bar-top="" className={`${room ? 'room-top' : 'bg-base-100'} sticky top-0 z-30 pt-safe max-lg:border-b border-black/10 lg:static lg:bg-transparent! lg:text-base-content!`}>
							<div className="lg:hidden flex items-center gap-1 pl-4 pr-3 h-15">
								<span className="flex-1 min-w-0 truncate font-display font-bold text-2xl" aria-hidden="true">{title}</span>
								<Link to="/notifications" className="btn btn-ghost btn-circle relative" aria-label={inbox.count ? `Boîte aux lettres : ${inbox.count} à voir` : 'Boîte aux lettres'}>
									<Bell size={24} />
									{inbox.count > 0 && <Count n={inbox.count} className="absolute -top-0.5 -right-0.5" />}
								</Link>
								<Link to="/profile" aria-label="Mon compte" className="p-1"><Avatar userId={me.id} avatarAt={me.avatar_at} face={me.face} name={me.name} color={me.color} size="sm" /></Link>
							</div>
							{tabs.length > 0 && (
								<nav aria-label={title} className={`mx-auto w-full flex gap-1 px-3 h-12 lg:pt-6 lg:h-auto lg:px-4 lg:gap-2 ${wide}`}>
									{tabs.map((p) => (
										<NavLink key={p.to} to={p.to} className={({ isActive }) => `flex-1 lg:flex-none lg:px-6 lg:h-11 h-10 grid place-items-center rounded-full text-base font-semibold whitespace-nowrap ${isActive ? 'bg-base-100 text-base-content shadow-sm lg:bg-primary lg:text-primary-content' : 'opacity-75 lg:bg-base-100'}`}>{p.label}</NavLink>
									))}
								</nav>
							)}
						</header>
						<main className={`mx-auto w-full px-4 py-4 lg:py-8 pb-dock lg:pb-8 ${wide}`}>
							{inbox.alerts.length > 0 && !isIn(pathname, '/notifications') && !isIn(pathname, '/house') && (
								<Link to="/notifications" role="alert" className="alert alert-error mb-4 text-base font-semibold">{inbox.alerts[0]!.title}. Touche pour voir.</Link>
							)}
							<Outlet />
						</main>
						<nav aria-label="Pièces" data-bar-bottom="" className="dock-bar fixed inset-x-0 bottom-0 z-30 flex bg-base-100 border-t border-base-300 px-1 pb-[env(safe-area-inset-bottom)] lg:hidden">
							<DockLink to="/" icon={House} label="Maison" active={false} />
							{rooms.slice(0, IN_DOCK).map((r) => <DockLink key={r.id} to={r.parts[0]!.to} icon={r.icon} label={r.label} active={room?.id === r.id} color={ROOM_COLORS[r.id]} count={badge(r.id)} />)}
						</nav>
					</>
				)}
			</div>
		</div>
	);
}

interface NavProps {
	to: string;
	icon: LucideIcon;
	label: string;
	active: boolean;
	count?: number;
}

const Count = ({ n, className = '' }: { n: number; className?: string }) => (
	<span className={`min-w-5 h-5 px-1 rounded-full bg-error text-white text-xs font-bold grid place-items-center ${className}`}>{n > 9 ? '9+' : n}</span>
);

function SideLink({ to, icon: Icon, label, active, count = 0 }: NavProps) {
	return (
		<li>
			<Link to={to} className={active ? 'menu-active' : ''} aria-current={active ? 'page' : undefined}><Icon size={20} /> {label} {count > 0 && <Count n={count} />}</Link>
		</li>
	);
}

function DockLink({ to, icon: Icon, label, active, color, count = 0 }: NavProps & { color?: string }) {
	return (
		<Link to={to} aria-current={active ? 'page' : undefined} className="relative flex h-18 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 font-display">
			<span className={`relative grid h-8 w-12 place-items-center rounded-full ${active ? 'text-[#33241c]' : 'text-base-content/75'}`} style={active ? { background: color } : undefined}>
				<Icon size={23} />
				{count > 0 && <Count n={count} className="absolute -top-1 -right-1" />}
			</span>
			<span className={`text-[0.8125rem] leading-4 ${active ? 'font-bold' : 'font-medium text-base-content/75'}`}>{label}</span>
		</Link>
	);
}
