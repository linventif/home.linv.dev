import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, KeyRound, Pencil, Plus, Power, Trash2, X } from 'lucide-react';
import { useConfirm } from '../../components/confirm';
import { del, get, patch, post } from '../../lib/api';
import { DEVICE_KINDS, ago } from '../../lib/format';
import { useAction } from '../../lib/hooks';
import type { Device, DeviceAction, DeviceAlertRule } from '../../lib/types';
import { DeviceReports, StateView } from '../../components/DeviceCard';
import { DeviceAlertRules } from '../../components/DeviceAlertRules';
import { useToast } from '../../components/toast';
import { ErrorBox, Field, Loading, Modal } from '../../components/ui';
import { Thing } from '../../components/Thing';

const KEYS = [['admin', 'devices'], ['devices']];

/** Modèles d'actions pour démarrer vite. */
const PRESETS: Record<string, DeviceAction[]> = {
	pool: [
		{ key: 'pump_on', label: 'Pompe ON', payload: { forceState: 'ON' } },
		{ key: 'pump_off', label: 'Pompe OFF', payload: { forceState: 'OFF' } },
		{ key: 'pump_auto', label: 'Pompe AUTO', payload: { forceState: 'AUTO' } },
	],
	switch: [
		{ key: 'on', label: 'Allumer' },
		{ key: 'off', label: 'Éteindre' },
	],
	light: [
		{ key: 'on', label: 'Allumer' },
		{ key: 'off', label: 'Éteindre' },
	],
	heating: [
		{ key: 'comfort', label: 'Confort', payload: { mode: 'comfort' } },
		{ key: 'eco', label: 'Éco', payload: { mode: 'eco' } },
		{ key: 'off', label: 'Arrêt', payload: { mode: 'off' }, confirm: true },
	],
};

export default function DevicesTab() {
	const ask = useConfirm();
	const devices = useQuery({ queryKey: ['admin', 'devices'], queryFn: () => get<Device[]>('/admin/devices'), refetchInterval: 10_000 });
	const [editing, setEditing] = useState<Device | 'new' | null>(null);
	const [token, setToken] = useState<{ name: string; token: string } | null>(null);

	const rotate = useAction((d: Device) => post<{ token: string }>(`/admin/devices/${d.id}/token`).then((r) => ({ ...r, name: d.name })), {
		invalidate: KEYS,
		onSuccess: (r) => setToken({ name: r.name, token: r.token }),
	});
	const toggle = useAction((d: Device) => patch(`/admin/devices/${d.id}`, { disabled: !d.disabled }), { invalidate: KEYS });
	const remove = useAction((d: Device) => del(`/admin/devices/${d.id}`), { invalidate: KEYS, success: 'Appareil supprimé' });

	if (devices.isPending) return <Loading />;
	if (devices.isError) return <ErrorBox error={devices.error} />;

	return (
		<>
			<div className="flex flex-wrap justify-between items-center mb-3 gap-3">
				<p className="flex-1 basis-60 text-base-content/75">
					Chaque appareil a sa propre clé. Il publie son état et récupère les actions demandées depuis l'appli.
				</p>
				<button className="btn btn-primary max-sm:w-full" onClick={() => setEditing('new')}>
					<Plus size={16} /> Enregistrer un appareil
				</button>
			</div>
			{devices.data.length === 0 && <p className="text-sm text-base-content/65">Aucun appareil enregistré.</p>}
			<div className="grid grid-cols-1 gap-3 md:grid-cols-2">
				{devices.data.map((d) => (
					<div key={d.id} className={`card min-w-0 paper ${d.disabled ? 'opacity-60' : ''}`}>
						<div className="card-body min-w-0 p-4 gap-2">
							<div className="flex items-start justify-between gap-2">
								<div>
									<div className="text-lg font-bold flex items-center gap-2">
										<Thing name={DEVICE_KINDS[d.kind]?.art ?? 'device'} size={30} /> {d.name}
									</div>
									<div className="text-xs text-base-content/70 font-mono">
										{d.token_prefix}… · {d.last_seen_at ? `vu ${ago(d.last_seen_at)}` : 'jamais connecté'}
										{d.last_ip && ` · ${d.last_ip}`}
									</div>
								</div>
								<span className={`badge badge-sm badge-soft ${d.disabled ? 'badge-error' : d.online ? 'badge-success' : 'badge-ghost'}`}>
									{d.disabled ? 'Désactivé' : d.online ? 'En ligne' : 'Hors ligne'}
								</span>
							</div>
							<StateView state={d.last_state} />
							<DeviceReports deviceId={d.id} deviceName={d.name} />
							<section className="min-w-0 rounded-2xl bg-base-200 p-3 text-sm" aria-label={`Alertes automatiques de ${d.name}`}>
								<h3 className="font-semibold mb-2">Alertes automatiques</h3>
								{(d.alert_rules ?? []).length === 0 ? <p className="text-base-content/65">Aucune alerte automatique.</p> : (
									<ul className="flex flex-col gap-2">
										{d.alert_rules.map((rule) => <li key={rule.event} className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="font-medium break-words">{rule.title}</span><span className={`badge badge-sm ${rule.enabled ? 'badge-success badge-soft' : 'badge-ghost'}`}>{rule.enabled ? 'Activée' : 'Désactivée'}</span></div><p className="text-xs text-base-content/70 break-all">{rule.event} · Alerte pour tous les membres</p></li>)}
									</ul>
								)}
							</section>
							<div className="flex flex-wrap gap-1">
								{d.actions.map((a) => (
									<span key={a.key} className="badge badge-outline badge-sm font-mono" title={a.payload ? JSON.stringify(a.payload) : undefined}>
										{a.key} → {a.label}
									</span>
								))}
							</div>
							<div className="flex flex-wrap gap-1 mt-1">
								<button className="btn btn-xs" onClick={() => setEditing(d)}>
									<Pencil size={12} /> Modifier
								</button>
								<button
									className="btn btn-xs"
									onClick={() => ask(`Générer une nouvelle clé pour ${d.name} ? L'ancienne cessera de fonctionner.`, () => rotate.mutate(d))}
								>
									<KeyRound size={12} /> Nouvelle clé
								</button>
								<button className="btn btn-xs" onClick={() => toggle.mutate(d)}>
									<Power size={12} /> {d.disabled ? 'Réactiver' : 'Désactiver'}
								</button>
								<button className="btn btn-xs btn-error btn-soft" onClick={() => ask(`Supprimer ${d.name} et son historique ?`, () => remove.mutate(d))}>
									<Trash2 size={12} />
								</button>
							</div>
						</div>
					</div>
				))}
			</div>
			{editing && (
				<DeviceModal
					device={editing === 'new' ? null : editing}
					onClose={() => setEditing(null)}
					onCreated={(name, t) => setToken({ name, token: t })}
				/>
			)}
			{token && <TokenModal name={token.name} token={token.token} onClose={() => setToken(null)} />}
		</>
	);
}

function DeviceModal({ device, onClose, onCreated }: { device: Device | null; onClose: () => void; onCreated: (name: string, token: string) => void }) {
	const [name, setName] = useState(device?.name ?? '');
	const [kind, setKind] = useState(device?.kind ?? 'other');
	const [description, setDescription] = useState(device?.description ?? '');
	const [alertRules, setAlertRules] = useState<DeviceAlertRule[]>(() => (device?.alert_rules ?? []).map((rule) => ({ ...rule })));
	const [actions, setActions] = useState<(DeviceAction & { payloadText: string })[]>(
		(device?.actions ?? []).map((a) => ({ ...a, payloadText: a.payload ? JSON.stringify(a.payload) : '' })),
	);
	const [error, setError] = useState<string | null>(null);

	const save = useAction(
		() => {
			const parsed: DeviceAction[] = actions.map((a) => {
				let payload: unknown = undefined;
				if (a.payloadText.trim()) {
					try {
						payload = JSON.parse(a.payloadText);
					} catch {
						throw new Error(`Données JSON invalides pour l'action « ${a.key} »`);
					}
				}
				return { key: a.key, label: a.label, payload, confirm: a.confirm };
			});
			const alert_rules = alertRules.map((rule) => ({ ...rule, event: rule.event.trim(), title: rule.title.trim(), body: rule.body.trim() }));
			if (new Set(alert_rules.map((rule) => rule.event)).size !== alert_rules.length) throw new Error('Chaque événement ne peut avoir qu’une seule alerte automatique.');
			const body = { name, kind, description, actions: parsed, alert_rules };
			return device ? patch(`/admin/devices/${device.id}`, body).then(() => null) : post<{ token: string }>('/admin/devices', body);
		},
		{
			invalidate: KEYS,
			success: device ? 'Appareil mis à jour' : 'Appareil enregistré',
			onSuccess: (r) => {
				onClose();
				if (r) onCreated(name, r.token);
			},
		},
	);

	const setAction = (i: number, patchA: Partial<DeviceAction & { payloadText: string }>) =>
		setActions((list) => list.map((a, j) => (j === i ? { ...a, ...patchA } : a)));

	return (
		<Modal open onClose={onClose} title={device ? `Modifier ${device.name}` : 'Nouvel appareil'}>
			<form
				className="flex flex-col gap-1"
				onSubmit={(e) => {
					e.preventDefault();
					setError(null);
					save.mutate();
				}}
			>
				<div className="grid grid-cols-2 gap-3">
					<Field label="Nom">
						<input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="Pompe piscine" required />
					</Field>
					<Field label="Type">
						<select
							className="select w-full"
							value={kind}
							onChange={(e) => {
								setKind(e.target.value);
								const preset = PRESETS[e.target.value];
								if (preset && actions.length === 0) setActions(preset.map((a) => ({ ...a, payloadText: a.payload ? JSON.stringify(a.payload) : '' })));
							}}
						>
							{Object.entries(DEVICE_KINDS).map(([k, v]) => (
								<option key={k} value={k}>
									{v.label}
								</option>
							))}
						</select>
					</Field>
				</div>
				<Field label="Description (facultatif)">
					<input className="input w-full" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="ESP32 dans le local technique" />
				</Field>

				<fieldset className="fieldset">
					<legend className="fieldset-legend">Actions possibles</legend>
					<div className="flex flex-col gap-2">
						{actions.map((a, i) => (
							<div key={i} className="rounded-box bg-base-200 p-2 grid grid-cols-[1fr_1fr_auto] gap-2 items-center">
								<input
									className="input input-sm font-mono"
									value={a.key}
									onChange={(e) => setAction(i, { key: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })}
									placeholder="clé (pump_on)"
									required
								/>
								<input className="input input-sm" value={a.label} onChange={(e) => setAction(i, { label: e.target.value })} placeholder="Libellé (Pompe ON)" required />
								<button type="button" className="btn btn-ghost btn-sm btn-circle" onClick={() => setActions((l) => l.filter((_, j) => j !== i))} aria-label="Retirer">
									<X size={14} />
								</button>
								<input
									className="input input-sm font-mono col-span-2"
									value={a.payloadText}
									onChange={(e) => setAction(i, { payloadText: e.target.value })}
									placeholder='Données JSON envoyées (facultatif) : {"forceState":"ON"}'
								/>
								<label className="label text-xs gap-1 cursor-pointer">
									<input type="checkbox" className="checkbox checkbox-xs" checked={!!a.confirm} onChange={(e) => setAction(i, { confirm: e.target.checked })} />
									confirmer
								</label>
							</div>
						))}
						<button
							type="button"
							className="btn btn-sm btn-soft self-start"
							onClick={() => setActions((l) => [...l, { key: '', label: '', payloadText: '', confirm: false }])}
						>
							<Plus size={14} /> Ajouter une action
						</button>
					</div>
				</fieldset>
				<DeviceAlertRules rules={alertRules} onChange={setAlertRules} disabled={save.isPending} />
				{error && <p className="text-error text-sm">{error}</p>}
				<button className="btn btn-primary mt-4" disabled={save.isPending}>
					{device ? 'Enregistrer' : 'Enregistrer et générer la clé'}
				</button>
			</form>
		</Modal>
	);
}

function TokenModal({ name, token, onClose }: { name: string; token: string; onClose: () => void }) {
	const toast = useToast();
	const base = location.origin;
	const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast('Copié'), () => toast('Copie impossible', 'error'));
	const curl = `# Publier l'état et récupérer les commandes en attente
curl -s -X POST ${base}/api/device/report \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{"state": {"poolTemp": 24.5, "relayState": true}}'

# Confirmer une commande exécutée
curl -s -X POST ${base}/api/device/commands/<id>/ack \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" -d '{"ok": true}'`;
	const arduino = `// ESP32 (Arduino) — HTTPClient + ArduinoJson
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <ArduinoJson.h>

const char* HUB = "${base}";
const char* DEVICE_KEY = "${token}";

void reportAndPoll(float poolTemp, bool relay) {
  WiFiClientSecure client; client.setInsecure(); // ou setCACert(...)
  HTTPClient http;
  http.begin(client, String(HUB) + "/api/device/report");
  http.addHeader("Authorization", String("Bearer ") + DEVICE_KEY);
  http.addHeader("Content-Type", "application/json");
  JsonDocument body;
  body["state"]["poolTemp"] = poolTemp;
  body["state"]["relayState"] = relay;
  String out; serializeJson(body, out);
  if (http.POST(out) == 200) {
    JsonDocument res; deserializeJson(res, http.getString());
    for (JsonObject cmd : res["commands"].as<JsonArray>()) {
      const char* action = cmd["action"];   // ex. "pump_on"
      // ... exécuter l'action (cmd["payload"]) puis confirmer :
      HTTPClient ack;
      ack.begin(client, String(HUB) + "/api/device/commands/" + cmd["id"].as<String>() + "/ack");
      ack.addHeader("Authorization", String("Bearer ") + DEVICE_KEY);
      ack.addHeader("Content-Type", "application/json");
      ack.POST("{\\"ok\\":true}");
      ack.end();
    }
  }
  http.end();
}
// Appeler reportAndPoll(...) toutes les 10 à 30 s dans loop().`;
	return (
		<Modal open onClose={onClose} title={`Clé de ${name}`}>
			<div className="flex flex-col gap-3">
				<div className="alert alert-warning alert-soft text-sm">Copie cette clé maintenant : elle ne sera plus jamais affichée.</div>
				<div className="join w-full">
					<input className="input join-item w-full font-mono text-xs" readOnly value={token} onFocus={(e) => e.target.select()} />
					<button className="btn join-item" onClick={() => copy(token)} aria-label="Copier">
						<Copy size={16} />
					</button>
				</div>
				<details className="collapse collapse-arrow bg-base-200">
					<summary className="collapse-title text-sm font-medium">Exemple curl</summary>
					<div className="collapse-content">
						<pre className="text-xs overflow-x-auto whitespace-pre">{curl}</pre>
						<button className="btn btn-xs mt-2" onClick={() => copy(curl)}>
							<Copy size={12} /> Copier
						</button>
					</div>
				</details>
				<details className="collapse collapse-arrow bg-base-200">
					<summary className="collapse-title text-sm font-medium">Exemple ESP32 / Arduino</summary>
					<div className="collapse-content">
						<pre className="text-xs overflow-x-auto whitespace-pre">{arduino}</pre>
						<button className="btn btn-xs mt-2" onClick={() => copy(arduino)}>
							<Copy size={12} /> Copier
						</button>
					</div>
				</details>
				<p className="text-xs text-base-content/70">
					L'appareil appelle <code>/api/device/report</code> toutes les 10 à 30 s : c'est son battement de cœur (« en ligne »), sa publication
					d'état et la récupération des actions demandées. Une action non récupérée dans les 10 minutes expire.
				</p>
			</div>
		</Modal>
	);
}
