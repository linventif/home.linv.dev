import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { useMe } from './lib/hooks';
import { ErrorBox, Loading } from './components/ui';
import Layout from './components/Layout';
import Login from './pages/Login';
import Home from './pages/Home';
import Cars from './pages/Cars';
import CarDetail from './pages/CarDetail';
import Agenda from './pages/Agenda';
import Notes from './pages/Notes';
import Issues from './pages/Issues';
import IssueDetail from './pages/IssueDetail';
import House from './pages/House';
import Profile from './pages/Profile';
import Shopping from './pages/Shopping';
import Share from './pages/Share';

// L'admin (surtout utilisé sur PC) est chargé à part pour alléger l'appli mobile.
const Admin = lazy(() => import('./pages/admin/Admin'));

export default function App() {
	const me = useMe();
	if (me.isPending) return <Loading label="Chargement…" />;
	if (me.isError)
		return (
			<div className="p-4 max-w-md mx-auto mt-10">
				<ErrorBox error={me.error} retry={() => me.refetch()} />
			</div>
		);
	if (!me.data) return <Login />;

	return (
		<Routes>
			<Route element={<Layout me={me.data} />}>
				<Route index element={<Home />} />
				<Route path="cars" element={<Cars />} />
				<Route path="cars/:id" element={<CarDetail />} />
				<Route path="agenda" element={<Agenda />} />
				<Route path="notes" element={<Notes />} />
				<Route path="issues" element={<Issues />} />
				<Route path="issues/:id" element={<IssueDetail />} />
				<Route path="shopping" element={<Shopping />} />
				<Route path="share" element={<Share />} />
				<Route path="house" element={<House />} />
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
