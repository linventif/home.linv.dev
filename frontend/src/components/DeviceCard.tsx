import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History, Zap } from 'lucide-react';
import { get, post } from '../lib/api';
import { COMMAND_STATUS, DEVICE_KINDS, ago, fmt } from '../lib/format';
import { useAction } from '../lib/hooks';
import type { Device, DeviceAction, DeviceCommand } from '../lib/types';
import { useConfirm } from './confirm';
import { ErrorBox, Loading } from './ui';

/** Affiche l'état publié par l'appareil : objet plat → liste clé / valeur, sinon JSON. */
export function StateView({ state }: { state: Device['last_state'] }) {
	if (state == null) return <p className="text-sm text-base-content/50">Aucun état reçu pour l'instant.</p>;
	if (typeof state !== 'object' || Array.isArray(state))
		return <pre className="min-w-0 max-w-full text-xs bg-base-200 rounded-box p-2 overflow-x-auto">{JSON.stringify(state, null, 2)}</pre>;
	const fmt = (v: unknown) => {
		if (typeof v === 'boolean') return v ? '✅ oui' : '⛔ non';
		if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
		if (typeof v === 'string') return v;
		return JSON.stringify(v);
	};
	return (
		<dl className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-4 gap-y-1 text-sm">
			{Object.entries(state).map(([k, v]) => (
				<div key={k} className="contents">
					<dt className="min-w-0 break-all text-base-content/60">{k}</dt>
					<dd className="min-w-0 font-medium break-all">{fmt(v)}</dd>
				</div>
			))}
		</dl>
	);
}

type DeviceReport = { at: string; state: Device['last_state'] };

/** Rapports envoyés par l'appareil, distincts des commandes demandées depuis l'appli. */
export function DeviceReports({ deviceId, deviceName }: { deviceId: string; deviceName: string }) {
	const [open, setOpen] = useState(false);
	const [hours, setHours] = useState(24);
	const [visible, setVisible] = useState(50);
	const reports = useQuery({
		queryKey: ['device-reports', deviceId, hours],
		queryFn: () => get<DeviceReport[]>(`/devices/${deviceId}/history?hours=${hours}`),
		enabled: open,
		refetchInterval: open ? 10_000 : false,
	});
	const newestFirst = useMemo(() => [...(reports.data ?? [])].reverse(), [reports.data]);

	return (
		<section className="flex min-w-0 flex-col gap-2" aria-label={`Rapports reçus de ${deviceName}`}>
			<button type="button" className="btn btn-ghost btn-xs self-start" aria-expanded={open} onClick={() => { setOpen((v) => !v); setVisible(50); }}>
				<History size={14} /> Rapports reçus
			</button>
			{open && (
				<div className="rounded-box border border-base-300 p-3 flex flex-col gap-3">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<h3 className="text-sm font-semibold">Historique des rapports</h3>
						<select className="select select-xs w-auto" aria-label="Période des rapports" value={hours} onChange={(e) => { setHours(Number(e.target.value)); setVisible(50); }}>
							<option value={24}>24 h</option>
							<option value={168}>7 j</option>
							<option value={720}>30 j</option>
						</select>
					</div>
					<p className="text-xs text-base-content/60">Les plus récents en premier · actualisation toutes les 10 s</p>
					{reports.isPending && <Loading label="Chargement des rapports…" />}
					{reports.isError && <ErrorBox error={reports.error} retry={() => { void reports.refetch(); }} />}
					{reports.isSuccess && newestFirst.length === 0 && <p className="text-sm text-base-content/60">Aucun rapport reçu sur cette période.</p>}
					{newestFirst.length > 0 && (
						<>
							<p className="text-xs text-base-content/60">{Math.min(visible, newestFirst.length)} sur {newestFirst.length.toLocaleString('fr-FR')} rapports</p>
							{newestFirst.length === 5000 && <p className="text-xs text-base-content/60">Historique limité aux 5 000 rapports les plus récents de cette période.</p>}
							<ol className="max-h-96 overflow-y-auto flex flex-col gap-3 pr-1" aria-label="Rapports du plus récent au plus ancien">
								{newestFirst.slice(0, visible).map((report, index) => (
									<li key={`${report.at}-${index}`} className="rounded-lg bg-base-200/60 p-3">
										<time dateTime={report.at} className="block text-xs font-medium mb-2">{fmt(report.at, 'dd/MM/yyyy HH:mm:ss')}</time>
										<StateView state={report.state} />
									</li>
								))}
							</ol>
							{visible < newestFirst.length && <button type="button" className="btn btn-sm btn-soft self-start" onClick={() => setVisible((v) => v + 50)}>Afficher plus</button>}
						</>
					)}
				</div>
			)}
		</section>
	);
}

export function DeviceCard({ device: d }: { device: Device }) {
	const [showLog, setShowLog] = useState(false);
	const commands = useQuery({
		queryKey: ['device-commands', d.id],
		queryFn: () => get<DeviceCommand[]>(`/devices/${d.id}/commands`),
		enabled: showLog,
		refetchInterval: showLog ? 3000 : false,
	});
	const ask = useConfirm();
	const run = useAction((a: DeviceAction) => post<DeviceCommand>(`/devices/${d.id}/actions/${a.key}`), {
		invalidate: [['device-commands', d.id], ['devices'], ['activity']],
		success: () => (d.online ? 'Commande envoyée' : "Commande en attente : l'appareil est hors ligne (expire dans 10 min)"),
		onSuccess: () => setShowLog(true),
	});
	const kind = DEVICE_KINDS[d.kind] ?? DEVICE_KINDS.other!;

	return (
		<div className="card min-w-0 bg-base-100 border border-base-300">
			<div className="card-body min-w-0 p-4 gap-3">
				<div className="flex items-start justify-between gap-2">
					<div className="flex items-center gap-3 min-w-0">
						<div className="text-2xl w-11 h-11 grid place-items-center rounded-xl bg-base-200 shrink-0">{kind.emoji}</div>
						<div className="min-w-0">
							<div className="font-semibold leading-tight truncate">{d.name}</div>
							<div className="text-xs text-base-content/60">
								{kind.label}
								{d.last_seen_at ? ` · vu ${ago(d.last_seen_at)}` : ' · jamais connecté'}
							</div>
						</div>
					</div>
					<span className={`badge badge-sm badge-soft shrink-0 ${d.online ? 'badge-success' : 'badge-ghost'}`}>
						{d.online ? 'En ligne' : 'Hors ligne'}
					</span>
				</div>
				{d.description && <p className="text-sm text-base-content/70">{d.description}</p>}
				<StateView state={d.last_state} />
				<DeviceReports deviceId={d.id} deviceName={d.name} />
				{d.actions.length > 0 && (
					<div className="flex flex-wrap gap-2">
						{d.actions.map((a) => (
							<button
								key={a.key}
								className="btn btn-sm btn-primary btn-soft"
								disabled={run.isPending}
								onClick={() => a.confirm ? ask(`${a.label} : ${d.name} ?`, () => run.mutate(a), { yes: `Oui, ${a.label.toLocaleLowerCase('fr-FR')}`, calm: true }) : run.mutate(a)}
							>
								<Zap size={14} /> {a.label}
							</button>
						))}
					</div>
				)}
				<button className="btn btn-ghost btn-xs self-start" onClick={() => setShowLog((v) => !v)}>
					<History size={14} /> {showLog ? 'Masquer' : 'Dernières commandes'}
				</button>
				{showLog && (
					<ul className="min-w-0 text-xs flex flex-col gap-1">
						{commands.data?.length === 0 && <li className="text-base-content/50">Aucune commande.</li>}
						{commands.data?.map((c) => (
							<li key={c.id} className="flex min-w-0 items-center gap-2">
								<span className={`badge badge-xs badge-soft shrink-0 ${COMMAND_STATUS[c.status]?.badge}`}>{COMMAND_STATUS[c.status]?.label}</span>
								<span className="min-w-0 break-all font-mono">{c.action}</span>
								<span className="min-w-0 flex-1 text-base-content/50 truncate">
									{c.requested_by_name} · {ago(c.created_at)}
									{c.result && ` · ${c.result}`}
								</span>
							</li>
						))}
					</ul>
				)}
			</div>
		</div>
	);
}
