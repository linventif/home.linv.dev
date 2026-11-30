import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History, Zap } from 'lucide-react';
import { get, post } from '../lib/api';
import { COMMAND_STATUS, DEVICE_KINDS, ago } from '../lib/format';
import { useAction } from '../lib/hooks';
import type { Device, DeviceAction, DeviceCommand } from '../lib/types';

/** Affiche l'état publié par l'appareil : objet plat → liste clé / valeur, sinon JSON. */
export function StateView({ state }: { state: Device['last_state'] }) {
	if (state == null) return <p className="text-sm text-base-content/50">Aucun état reçu pour l'instant.</p>;
	if (typeof state !== 'object' || Array.isArray(state))
		return <pre className="text-xs bg-base-200 rounded-box p-2 overflow-x-auto">{JSON.stringify(state, null, 2)}</pre>;
	const fmt = (v: unknown) => {
		if (typeof v === 'boolean') return v ? '✅ oui' : '⛔ non';
		if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
		if (typeof v === 'string') return v;
		return JSON.stringify(v);
	};
	return (
		<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
			{Object.entries(state).map(([k, v]) => (
				<div key={k} className="contents">
					<dt className="text-base-content/60">{k}</dt>
					<dd className="font-medium break-all">{fmt(v)}</dd>
				</div>
			))}
		</dl>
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
	const run = useAction((a: DeviceAction) => post<DeviceCommand>(`/devices/${d.id}/actions/${a.key}`), {
		invalidate: [['device-commands', d.id], ['devices'], ['activity']],
		success: () => (d.online ? 'Commande envoyée' : "Commande en attente : l'appareil est hors ligne (expire dans 10 min)"),
		onSuccess: () => setShowLog(true),
	});
	const kind = DEVICE_KINDS[d.kind] ?? DEVICE_KINDS.other!;

	return (
		<div className="card bg-base-100 border border-base-300">
			<div className="card-body p-4 gap-3">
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
				{d.actions.length > 0 && (
					<div className="flex flex-wrap gap-2">
						{d.actions.map((a) => (
							<button
								key={a.key}
								className="btn btn-sm btn-primary btn-soft"
								disabled={run.isPending}
								onClick={() => (!a.confirm || confirm(`${a.label} sur ${d.name} ?`)) && run.mutate(a)}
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
					<ul className="text-xs flex flex-col gap-1">
						{commands.data?.length === 0 && <li className="text-base-content/50">Aucune commande.</li>}
						{commands.data?.map((c) => (
							<li key={c.id} className="flex items-center gap-2">
								<span className={`badge badge-xs badge-soft ${COMMAND_STATUS[c.status]?.badge}`}>{COMMAND_STATUS[c.status]?.label}</span>
								<span className="font-mono">{c.action}</span>
								<span className="text-base-content/50 truncate">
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
