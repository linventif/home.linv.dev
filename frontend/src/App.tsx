import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { useMe } from './lib/hooks';
import { reconcilePushAccount } from './lib/push';
import { ErrorBox, Loading } from './components/ui';
import Layout from './components/Layout';
import { LockScreen, PasskeyRequired } from './components/SecurityGates';
import Join from './pages/Join';
import Outside from './pages/Outside';
import Home from './pages/Home';
import Cars from './pages/Cars';
import Chat from './pages/Chat';
import Chores from './pages/Chores';
import Rules from './pages/Rules';
import CarDetail from './pages/CarDetail';
import Agenda from './pages/Agenda';
import Notes from './pages/Notes';
import Notifications from './pages/Notifications';
import Issues from './pages/Issues';
import IssueDetail from './pages/IssueDetail';
import House from './pages/House';
import PluginPage from './pages/PluginPage';
import Profile from './pages/Profile';
import Shopping from './pages/Shopping';
import Share from './pages/Share';
import Inventory from './pages/Inventory';
import Vault from './pages/Vault';
import Welcome, { needsWelcome } from './pages/Welcome';

// L'admin (surtout utilisé sur PC) est chargé à part pour alléger l'appli mobile.
const Admin = lazy(() => import('./pages/admin/Admin'));

export default function App() {
	const me = useMe();
	const { pathname } = useLocation();
	const [, setWelcomed] = useState(0);
	useEffect(() => {
		if (me.isSuccess) void reconcilePushAccount(me.data?.id ?? null).catch(() => {});
	}, [me.isSuccess, me.data?.id]);
	if (me.isPending) return <Loading label="Chargement…" />;
	if (me.isError)
		return (
			<div className="p-4 max-w-md mx-auto mt-10">
				<ErrorBox error={me.error} retry={() => me.refetch()} />
			</div>
		);
	if (pathname === '/join') return <Join />;
	if (!me.data) return <Outside />;
	if (me.data.locked) return <LockScreen me={me.data} />;
	if (me.data.must_add_passkey) return <PasskeyRequired me={me.data} />;
	if (needsWelcome(me.data.id)) return <Welcome key={me.data.id} onDone={() => setWelcomed((n) => n + 1)} />;
	const features = me.data.features;
	// Section non ouverte au groupe de l'utilisateur (entourage) : retour à l'accueil.
	const can = (feature: string, el: React.ReactElement) => (features.includes(feature) ? el : <Navigate to="/" replace />);

	return (
		<Routes>
			<Route element={<Layout me={me.data} />}>
				<Route index element={<Home />} />
				<Route path="notifications" element={<Notifications />} />
				<Route path="chat" element={can('chat', <Chat />)} />
				<Route path="cars" element={can('cars', <Cars />)} />
				<Route path="cars/:id" element={can('cars', <CarDetail />)} />
				<Route path="agenda" element={can('agenda', <Agenda />)} />
				<Route path="chores" element={can('chores', <Chores />)} />
				<Route path="rules" element={can('rules', <Rules />)} />
				<Route path="notes" element={can('notes', <Notes />)} />
				<Route path="issues" element={can('issues', <Issues />)} />
				<Route path="issues/:id" element={can('issues', <IssueDetail />)} />
				<Route path="shopping" element={can('shopping', <Shopping />)} />
				<Route path="share" element={can('share', <Share />)} />
				<Route path="inventory" element={can('inventory', <Inventory />)} />
				<Route path="vault" element={can('vault', <Vault />)} />
				<Route path="house" element={can('house', <House />)} />
				<Route path="plugins/:id" element={<PluginPage plugins={me.data.plugins} />} />
				<Route path="profile" element={<Profile />} />
				<Route
					path="admin/*"
					element={
						me.data.role === 'admin' ? (
							<Suspense fallback={<Loading />}>
								<Admin />
							</Suspense>
						) : (
							<Navigate to="/" replace />
						)
					}
				/>
				<Route path="*" element={<Navigate to="/" replace />} />
			</Route>
		</Routes>
	);
}
