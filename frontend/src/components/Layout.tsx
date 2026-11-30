import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import {
	CalendarDays,
	Car,
	ClipboardList,
	Ellipsis,
	Home,
	KeyRound,
	Package,
	House,
	LayoutDashboard,
	NotebookPen,
	ShoppingCart,
	TriangleAlert,
	User,
	Waves,
	type LucideIcon,
} from 'lucide-react';
import type { Me } from '../lib/types';
import { Avatar, Modal } from './ui';
import { PasskeyPrompt } from './PasskeyPrompt';

type Item = { to: string; label: string; icon: LucideIcon; end?: boolean; feature?: string };

// Barre du bas (mobile) : les écrans du quotidien, le reste dans « Plus ».
const DOCK: Item[] = [
	{ to: '/', label: 'Accueil', icon: Home, end: true },
	{ to: '/cars', label: 'Voitures', icon: Car, feature: 'cars' },
	{ to: '/agenda', label: 'Agenda', icon: CalendarDays, feature: 'agenda' },
	{ to: '/shopping', label: 'Courses', icon: ShoppingCart, feature: 'shopping' },
	{ to: '/issues', label: 'Signaler', icon: TriangleAlert, feature: 'issues' },
];

const MORE: Item[] = [
	{ to: '/inventory', label: 'Inventaire', icon: Package, feature: 'inventory' },
	{ to: '/notes', label: 'Notes', icon: NotebookPen, feature: 'notes' },
	{ to: '/vault', label: 'Coffre', icon: KeyRound, feature: 'vault' },
	{ to: '/share', label: 'Partage rapide', icon: ClipboardList, feature: 'share' },
	{ to: '/house', label: 'Maison connectée', icon: Waves, feature: 'house' },
	{ to: '/profile', label: 'Mon profil', icon: User },
];

const SIDEBAR: Item[] = [
	{ to: '/', label: 'Accueil', icon: Home, end: true },
	{ to: '/cars', label: 'Voitures', icon: Car, feature: 'cars' },
	{ to: '/agenda', label: 'Agenda', icon: CalendarDays, feature: 'agenda' },
	{ to: '/shopping', label: 'Courses', icon: ShoppingCart, feature: 'shopping' },
	{ to: '/inventory', label: 'Inventaire', icon: Package, feature: 'inventory' },
	{ to: '/notes', label: 'Notes', icon: NotebookPen, feature: 'notes' },
	{ to: '/issues', label: 'Signalements', icon: TriangleAlert, feature: 'issues' },
	{ to: '/vault', label: 'Coffre', icon: KeyRound, feature: 'vault' },
	{ to: '/share', label: 'Partage rapide', icon: ClipboardList, feature: 'share' },
	{ to: '/house', label: 'Maison connectée', icon: Waves, feature: 'house' },
];

export default function Layout({ me }: { me: Me }) {
	const { pathname } = useLocation();
	const [moreOpen, setMore] = useState(false);
	const isAdmin = pathname.startsWith('/admin');
	const isAgenda = pathname.startsWith('/agenda');
	const allowed = (i: Item) => !i.feature || me.features.includes(i.feature);
	const dock = DOCK.filter(allowed);
	const sidebar = SIDEBAR.filter(allowed);
	const more = MORE.filter(allowed);
	const moreItems = me.role === 'admin' ? [...more, { to: '/admin', label: 'Admin / debug', icon: LayoutDashboard }] : more;
	const moreActive = moreItems.some((i) => pathname.startsWith(i.to));

	return (
		<div className="min-h-dvh bg-base-200 lg:flex">
			{/* Menu latéral (PC) */}
			<aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-base-100 border-r border-base-300 h-dvh sticky top-0 p-4 gap-2">
				<div className="flex items-center gap-2 px-2 py-3 text-xl font-bold">
					<House className="text-primary" /> Maison
				</div>
				<ul className="menu w-full gap-1 p-0">
					{sidebar.map((n) => (
						<li key={n.to}>
							<NavLink to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'menu-active' : '')}>
								<n.icon size={18} /> {n.label}
							</NavLink>
						</li>
					))}
					{me.role === 'admin' && (
						<li>
							<NavLink to="/admin" className={({ isActive }) => (isActive ? 'menu-active' : '')}>
								<LayoutDashboard size={18} /> Admin / debug
							</NavLink>
						</li>
					)}
				</ul>
				<NavLink to="/profile" className="mt-auto flex items-center gap-3 p-2 rounded-box hover:bg-base-200">
					<Avatar userId={me.id} avatarAt={me.avatar_at} name={me.name} color={me.color} size="md" />
					<div className="min-w-0">
						<div className="font-medium truncate">{me.name}</div>
						<div className="text-xs text-base-content/60 truncate">@{me.username}</div>
					</div>
				</NavLink>
			</aside>

			<div className="flex-1 min-w-0">
				{/* Barre du haut (mobile) */}
				<header className="lg:hidden sticky top-0 z-30 bg-base-100/90 backdrop-blur border-b border-base-300 pt-safe">
					<div className="flex items-center justify-between px-4 h-14">
						<NavLink to="/" className="flex items-center gap-2 font-bold text-lg">
							<House className="text-primary" size={22} /> Maison
						</NavLink>
						<div className="flex items-center gap-1">
							{me.features.includes('vault') && (
								<NavLink to="/vault" className="btn btn-ghost btn-sm btn-circle" aria-label="Coffre">
									<KeyRound size={20} />
								</NavLink>
							)}
							<NavLink to="/profile" aria-label="Mon profil">
								<Avatar userId={me.id} avatarAt={me.avatar_at} name={me.name} color={me.color} />
							</NavLink>
						</div>
					</div>
				</header>

				<main className={`mx-auto w-full px-4 py-4 lg:py-8 pb-dock lg:pb-8 ${isAgenda ? 'max-w-none' : isAdmin ? 'max-w-7xl' : 'max-w-3xl'}`}>
					{!isAdmin && <PasskeyPrompt me={me} />}
					<Outlet />
				</main>

				{/* Barre de navigation du bas (mobile) */}
				<nav className="dock dock-md lg:hidden bg-base-100 border-t border-base-300 z-30 pb-[env(safe-area-inset-bottom)] h-auto">
					{dock.map((n) => (
						<NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `py-2 ${isActive ? 'dock-active text-primary' : ''}`}>
							<n.icon size={22} />
							<span className="dock-label">{n.label}</span>
						</NavLink>
					))}
					<button className={`py-2 ${moreActive ? 'dock-active text-primary' : ''}`} onClick={() => setMore(true)}>
						<Ellipsis size={22} />
						<span className="dock-label">Plus</span>
					</button>
				</nav>
			</div>

			<Modal open={moreOpen} onClose={() => setMore(false)} title="Plus">
				<div className="grid grid-cols-2 gap-2">
					{moreItems.map((n) => (
						<NavLink
							key={n.to}
							to={n.to}
							onClick={() => setMore(false)}
							className={({ isActive }) => `btn h-auto py-4 flex-col gap-2 ${isActive ? 'btn-primary' : 'btn-soft'}`}
						>
							<n.icon size={24} /> {n.label}
						</NavLink>
					))}
				</div>
			</Modal>
		</div>
	);
}
