import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { differenceInHours } from 'date-fns';
import { Power } from 'lucide-react';
import { get } from '../lib/api';
import { ago, fmt } from '../lib/format';
import type { Device, HomeOverview, PoolReading } from '../lib/types';
import { DeviceCard } from '../components/DeviceCard';
import { useIotAlerts } from '../lib/inbox';
import { IotAlerts } from '../components/IotAlerts';
import { Thing } from '../components/Thing';
import { Empty, ErrorBox, Loading, PageHeader } from '../components/ui';

const MODE: Record<string, string> = { AUTO: 'Automatique', ON: 'Forcée allumée', OFF: 'Forcée éteinte' };

export function PoolSummary({ home, compact = false }: { home: HomeOverview; compact?: boolean }) {
	const p = home.pool;
	if (!p)
		return (
			<div className="alert alert-soft text-sm">
				<Thing name="swim" size={32} /> Piscine : {home.error ?? 'pas de mesure disponible'}
			</div>
		);
	const stale = differenceInHours(new Date(), new Date(p.createdAt)) >= 2;
	const body = (
		<div className="paper pool-card">
			<div className="card-body p-4 gap-3">
				<div className="flex items-center justify-between">
					<span className="font-semibold flex items-center gap-2">
						<Thing name="swim" size={34} /> <span className="text-xl font-bold">Piscine</span>
					</span>
					<span className={`badge badge-sm border-0 ${p.relayState ? 'bg-white/25' : 'bg-black/20'}`}>
						<Power size={12} /> Pompe {p.relayState ? 'en marche' : 'arrêtée'}
					</span>
				</div>
				<div className="grid grid-cols-2 gap-2">
					<div>
						<div className="text-3xl font-bold">{p.poolTemp.toFixed(1)}°</div>
						<div className="text-xs opacity-80">dans l'eau</div>
					</div>
					<div>
						<div className="text-3xl font-bold">{p.outTemp.toFixed(1)}°</div>
						<div className="text-xs opacity-80">dehors</div>
					</div>
				</div>
				<div className={`text-xs ${stale ? 'font-semibold' : 'opacity-80'}`}>
					Dernière mesure {ago(p.createdAt)}
					{!compact && ` · mode ${MODE[p.forceState] ?? p.forceState}`}
				</div>
			</div>
		</div>
	);
	return compact ? <Link to="/house">{body}</Link> : body;
}

export default function House() {
	const alerts = useIotAlerts();
	const home = useQuery({ queryKey: ['home'], queryFn: () => get<HomeOverview>('/home'), refetchInterval: 30_000 });
	const devices = useQuery({ queryKey: ['devices'], queryFn: () => get<Device[]>('/devices'), refetchInterval: 10_000 });
	const [hours, setHours] = useState(24);
	const history = useQuery({
		queryKey: ['pool-history', hours],
		queryFn: () => get<PoolReading[]>(`/home/pool/history?hours=${hours}`),
		enabled: !!home.data?.iot_configured,
	});

	return (
		<>
			<PageHeader title="Maison connectée" subtitle="Ce que disent les capteurs" />
			<IotAlerts query={alerts} showHistory />
			{home.isPending && <Loading />}
			{home.isError && <ErrorBox error={home.error} />}
			{devices.isPending && <Loading label="Chargement des appareils…" />}
			{devices.isError && <ErrorBox error={devices.error} retry={() => { void devices.refetch(); }} />}
			{devices.data && devices.data.length > 0 && (
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 mb-4">
					{devices.data.map((d) => (
						<DeviceCard key={d.id} device={d} />
					))}
				</div>
			)}
			{home.data && !home.data.iot_configured && devices.data?.length === 0 && (
				<Empty art="plug" title="Aucun appareil connecté">
					<p className="text-sm">Un admin peut enregistrer un appareil dans Réglages → Appareils.</p>
				</Empty>
			)}
			{home.data?.iot_configured && (
				<div className="flex flex-col gap-4">
					<PoolSummary home={home.data} />
					<div className="paper">
						<div className="card-body p-4">
							<div className="flex items-center justify-between mb-2">
								<h2 className="text-xl flex items-center gap-2">
									<Thing name="thermometer" size={30} /> Températures
								</h2>
								<div className="join">
									{[24, 24 * 7, 24 * 30].map((h) => (
										<button key={h} className={`btn btn-xs join-item ${hours === h ? 'btn-primary' : ''}`} onClick={() => setHours(h)}>
											{h === 24 ? '24 h' : h === 168 ? '7 j' : '30 j'}
										</button>
									))}
								</div>
							</div>
							{history.isPending && <Loading />}
							{history.isError && <ErrorBox error={history.error} />}
							{history.data && <TempChart data={history.data} />}
						</div>
					</div>
				</div>
			)}
		</>
	);
}

/** Petit graphique SVG eau / extérieur, sans dépendance. */
function TempChart({ data }: { data: PoolReading[] }) {
	const points = useMemo(
		() => [...data].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)).map((r) => ({ t: +new Date(r.createdAt), pool: r.poolTemp, out: r.outTemp })),
		[data],
	);
	if (points.length < 2) return <p className="text-sm text-base-content/65 py-6 text-center">Pas assez de mesures sur cette période.</p>;

	const W = 600, H = 200, P = 28;
	const t0 = points[0]!.t, t1 = points[points.length - 1]!.t;
	const temps = points.flatMap((p) => [p.pool, p.out]);
	const lo = Math.floor(Math.min(...temps) - 1), hi = Math.ceil(Math.max(...temps) + 1);
	const x = (t: number) => P + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
	const y = (v: number) => H - P - ((v - lo) / Math.max(1, hi - lo)) * (H - 2 * P);
	const path = (k: 'pool' | 'out') => points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' ');
	const ticks = [lo, (lo + hi) / 2, hi];

	return (
		<div>
			<svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Historique des températures">
				{ticks.map((v) => (
					<g key={v}>
						<line x1={P} x2={W - P} y1={y(v)} y2={y(v)} className="stroke-base-300" strokeDasharray="4 4" />
						<text x={4} y={y(v) + 4} className="fill-base-content/50 text-[11px]">
							{v.toFixed(0)}°
						</text>
					</g>
				))}
				<path d={path('out')} fill="none" strokeWidth={2} className="stroke-warning" />
				<path d={path('pool')} fill="none" strokeWidth={2.5} className="stroke-info" />
				<text x={P} y={H - 6} className="fill-base-content/50 text-[11px]">
					{fmt(new Date(t0), 'd MMM HH:mm')}
				</text>
				<text x={W - P} y={H - 6} textAnchor="end" className="fill-base-content/50 text-[11px]">
					{fmt(new Date(t1), 'd MMM HH:mm')}
				</text>
			</svg>
			<div className="flex gap-4 text-xs mt-1">
				<span className="flex items-center gap-1">
					<span className="w-3 h-1 rounded bg-info" /> Eau
				</span>
				<span className="flex items-center gap-1">
					<span className="w-3 h-1 rounded bg-warning" /> Extérieur
				</span>
			</div>
		</div>
	);
}
