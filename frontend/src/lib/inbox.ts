import { useQuery } from '@tanstack/react-query';
import { get } from './api';
import { choreIsDue, sortChores, useChores } from './chores';
import { useMe } from './hooks';
import type { CarNotification, Dashboard, IotAlert, Me } from './types';
import { startOfDay } from 'date-fns';

export function useDashboard(me: Pick<Me, 'id'>) {
	return useQuery({
		queryKey: ['dashboard', me.id],
		queryFn: () => get<Dashboard>(`/dashboard?day_start=${startOfDay(new Date()).toISOString()}`),
		refetchInterval: 30_000,
	});
}

/** Alerts go to everyone, even without access to the connected home. */
export function useIotAlerts() {
	const me = useMe().data!;
	return useQuery({ queryKey: ['iot-alerts', me.id], queryFn: () => get<IotAlert[]>('/iot-alerts'), refetchInterval: 10_000 });
}

/** Everything that waits for this person, in one place. The rest is news: it goes to the living room. */
export function useInbox() {
	const me = useMe().data!;
	const can = (feature: string) => me.features.includes(feature);
	const alertsQuery = useIotAlerts();
	const carQuery = useQuery({ queryKey: ['car-notifications'], queryFn: () => get<CarNotification[]>('/car-notifications'), enabled: can('cars'), refetchInterval: 30_000 });
	const choreQuery = useChores(can('chores'));
	const dash = useDashboard(me);
	const today = choreQuery.data?.today ?? '';
	const alerts = (alertsQuery.data ?? []).filter((a) => !a.resolved_at);
	const cars = (carQuery.data ?? []).filter((n) => !n.read_at);
	const chores = sortChores((choreQuery.data?.chores ?? []).filter((c) => c.assigned_to === me.id && choreIsDue(c, today)));
	const issues = (dash.data?.open_issues ?? []).filter((i) => i.assigned_to === me.id);
	const queries = [alertsQuery, carQuery, choreQuery, dash];
	return {
		alerts, cars, chores, issues, today,
		seenCars: (carQuery.data ?? []).filter((n) => n.read_at),
		dashboard: dash.data,
		count: alerts.length + cars.length + chores.length + issues.length,
		loading: queries.some((q) => q.isLoading),
		/** First source that can't be read: an empty mailbox must never hide a failure. */
		failed: queries.find((q) => q.isError),
	};
}
