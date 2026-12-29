import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { NavLink, Outlet, useLocation } from 'react-router';
import {
	CalendarDays,
	BookOpen,
	ListChecks,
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
import { autoEnablePush } from '../lib/push';
import type { Me } from '../lib/types';
import { Avatar, Modal } from './ui';
import { PasskeyPrompt } from './PasskeyPrompt';

type Item = { to: string; label: string; icon: LucideIcon; end?: boolean; feature?: string };

// Barre du bas (mobile) : les écrans du quotidien, le reste dans « Plus ».
const DOCK: Item[] = [
	{ to: '/cars', label: 'Voitures', icon: Car, feature: 'cars' },
	{ to: '/agenda', label: 'Agenda', icon: CalendarDays, feature: 'agenda' },
	{ to: '/shopping', label: 'Courses', icon: ShoppingCart, feature: 'shopping' },
];

const MORE: Item[] = [
	{ to: '/chores', label: 'Tâches', icon: ListChecks, feature: 'chores' },
	{ to: '/rules', label: 'Règles', icon: BookOpen, feature: 'rules' },
	{ to: '/issues', label: 'Signaler', icon: TriangleAlert, feature: 'issues' },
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
	{ to: '/chores', label: 'Tâches', icon: ListChecks, feature: 'chores' },
	{ to: '/rules', label: 'Règles', icon: BookOpen, feature: 'rules' },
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
	const qc = useQueryClient();
	useEffect(() => {
		// Un échec reste visible : l'accueil propose alors d'activer les notifications.
		void autoEnablePush(me.id).catch(() => {}).then(() => qc.invalidateQueries({ queryKey: ['push'] }));
	}, [me.id, qc]);
	const isAdmin = pathname.startsWith('/admin');
	const isAgenda = pathname.startsWith('/agenda');
	const allowed = (i: Item) => !i.feature || me.features.includes(i.feature);
	const dock = DOCK.filter(allowed);
	const leftDock = dock.filter((i) => i.to !== '/shopping');
	const rightDock = dock.filter((i) => i.to === '/shopping');
	// Remplit les groupes disponibles sans décaler le bouton central pour les comptes limités.
	if (leftDock.length === 0) {
		leftDock.push(rightDock.shift() ?? { to: '/profile', label: 'Mon profil', icon: User });
	}
	const sidebar = SIDEBAR.filter(allowed);
	const more = MORE.filter(allowed);
	const moreItems = me.role === 'admin' ? [...more, { to: '/admin', label: 'Admin / debug', icon: LayoutDashboard }] : more;
	const moreActive = moreItems.some((i) => pathname.startsWith(i.to)) && !leftDock.some((i) => pathname.startsWith(i.to));

	return (
		<div className="min-h-dvh bg-base-200 lg:flex">
			{/* Menu latéral (PC) */}
			<aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-base-100 border-r border-base-300 h-dvh sticky top-0 p-4 gap-2 overflow-y-auto">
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
				<nav aria-label="Navigation principale" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)] items-end bg-base-100 border-t border-base-300 px-2 pb-[env(safe-area-inset-bottom)] lg:hidden">
					<div className="flex min-w-0 items-end">
						{leftDock.map((n) => <DockLink key={n.to} item={n} />)}
					</div>
					<NavLink to="/" end className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-box py-2 text-primary hover:bg-base-200">
						{({ isActive }) => (
							<>
								<span className={`grid size-12 place-items-center rounded-full ${isActive ? 'bg-primary text-primary-content shadow-sm' : 'bg-primary/10'}`}>
									<Home size={30} />
								</span>
								<span className="text-xs font-semibold leading-4">Accueil</span>
							</>
						)}
					</NavLink>
					<div className="flex min-w-0 items-end">
						{rightDock.map((n) => <DockLink key={n.to} item={n} />)}
						<button className={`flex min-h-18 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-box py-2 hover:bg-base-200 ${moreActive ? 'text-primary' : 'text-base-content/70'}`} onClick={() => setMore(true)} aria-expanded={moreOpen} aria-haspopup="dialog">
							<span className={`grid h-8 w-10 place-items-center rounded-full ${moreActive ? 'bg-primary/10' : ''}`}><Ellipsis size={22} /></span>
							<span className="text-[0.6875rem] leading-4">Plus</span>
						</button>
					</div>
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

function DockLink({ item }: { item: Item }) {
	return (
		<NavLink to={item.to} end={item.end} className={({ isActive }) => `flex min-h-18 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-box py-2 hover:bg-base-200 ${isActive ? 'text-primary' : 'text-base-content/70'}`}>
			{({ isActive }) => (
				<>
					<span className={`grid h-8 w-10 place-items-center rounded-full ${isActive ? 'bg-primary/10' : ''}`}><item.icon size={22} /></span>
					<span className="text-[0.6875rem] leading-4">{item.label}</span>
				</>
			)}
		</NavLink>
	);
}
