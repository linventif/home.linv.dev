import { NavLink, Outlet, useLocation } from 'react-router';
import { CalendarDays, Car, Home, House, LayoutDashboard, NotebookPen, TriangleAlert } from 'lucide-react';
import type { Me } from '../lib/types';
import { Avatar } from './ui';
import { PasskeyPrompt } from './PasskeyPrompt';

const NAV = [
	{ to: '/', label: 'Accueil', icon: Home, end: true },
	{ to: '/cars', label: 'Voitures', icon: Car },
	{ to: '/agenda', label: 'Agenda', icon: CalendarDays },
	{ to: '/notes', label: 'Notes', icon: NotebookPen },
	{ to: '/issues', label: 'Signaler', icon: TriangleAlert },
];

export default function Layout({ me }: { me: Me }) {
	const { pathname } = useLocation();
	const isAdmin = pathname.startsWith('/admin');

	return (
		<div className="min-h-dvh bg-base-200 lg:flex">
			{/* Menu latéral (PC) */}
			<aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-base-100 border-r border-base-300 h-dvh sticky top-0 p-4 gap-2">
				<div className="flex items-center gap-2 px-2 py-3 text-xl font-bold">
					<House className="text-primary" /> Maison
				</div>
				<ul className="menu w-full gap-1 p-0">
					{NAV.map((n) => (
						<li key={n.to}>
							<NavLink to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'menu-active' : '')}>
								<n.icon size={18} /> {n.label === 'Signaler' ? 'Signalements' : n.label}
							</NavLink>
						</li>
					))}
					<li>
						<NavLink to="/house" className={({ isActive }) => (isActive ? 'menu-active' : '')}>
							<House size={18} /> Maison connectée
						</NavLink>
					</li>
					{me.role === 'admin' && (
						<li>
							<NavLink to="/admin" className={({ isActive }) => (isActive ? 'menu-active' : '')}>
								<LayoutDashboard size={18} /> Admin / debug
							</NavLink>
						</li>
					)}
				</ul>
				<NavLink to="/profile" className="mt-auto flex items-center gap-3 p-2 rounded-box hover:bg-base-200">
					<Avatar name={me.name} color={me.color} size="md" />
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
							<NavLink to="/house" className="btn btn-ghost btn-sm btn-circle" aria-label="Maison connectée">
								🏊
							</NavLink>
							<NavLink to="/profile" aria-label="Mon profil">
								<Avatar name={me.name} color={me.color} />
							</NavLink>
						</div>
					</div>
				</header>

				<main className={`mx-auto w-full px-4 py-4 lg:py-8 pb-dock lg:pb-8 ${isAdmin ? 'max-w-7xl' : 'max-w-3xl'}`}>
					{!isAdmin && <PasskeyPrompt me={me} />}
					<Outlet />
				</main>

				{/* Barre de navigation du bas (mobile) */}
				<nav className="dock dock-md lg:hidden bg-base-100 border-t border-base-300 z-30 pb-[env(safe-area-inset-bottom)] h-auto">
					{NAV.map((n) => (
						<NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `py-2 ${isActive ? 'dock-active text-primary' : ''}`}>
							<n.icon size={22} />
							<span className="dock-label">{n.label}</span>
						</NavLink>
					))}
				</nav>
			</div>
		</div>
	);
}
