import { Plus, TriangleAlert, X } from 'lucide-react';
import type { DeviceAlertRule } from '../lib/types';
import { Field } from './ui';

const SHOWER_RULE: DeviceAlertRule = {
	event: 'high_water',
	title: 'Risque de débordement de la douche',
	body: 'Niveau d’eau haut détecté. Vérifie la douche et la pompe.',
	enabled: true,
};

export function DeviceAlertRules({ rules, onChange, disabled = false }: { rules: DeviceAlertRule[]; onChange: (rules: DeviceAlertRule[]) => void; disabled?: boolean }) {
	const update = (index: number, patch: Partial<DeviceAlertRule>) => onChange(rules.map((rule, i) => i === index ? { ...rule, ...patch } : rule));
	return (
		<fieldset className="fieldset min-w-0" disabled={disabled}>
			<legend className="fieldset-legend">Alertes automatiques</legend>
			<p className="text-sm text-base-content/70 mb-2">Quand l’appareil envoie cet événement, tous les membres voient une alerte et peuvent recevoir une notification.</p>
			<div className="flex min-w-0 flex-col gap-3">
				{rules.length === 0 && <p className="text-sm text-base-content/50">Aucune alerte automatique configurée.</p>}
				{rules.map((rule, index) => (
					<fieldset key={index} aria-label={`Alerte automatique ${index + 1}`} className="min-w-0 rounded-box bg-base-200 p-3">
						<div className="flex items-center justify-between gap-2">
							<label className="label cursor-pointer whitespace-normal gap-2">
								<input type="checkbox" aria-label="Alerte activée" className="toggle toggle-sm toggle-error" checked={rule.enabled} onChange={(e) => update(index, { enabled: e.target.checked })} />
								<span className="text-base-content">Alerte activée</span>
							</label>
							<button type="button" className="btn btn-ghost btn-sm btn-circle shrink-0" aria-label="Retirer l’alerte" onClick={() => onChange(rules.filter((_, i) => i !== index))}><X size={16} /></button>
						</div>
						<Field label="Événement" hint="Nom exact envoyé par l’appareil, par exemple high_water. Lettres, chiffres, tirets, points et underscores.">
							<input className="input input-sm w-full min-w-0 font-mono" aria-label="Événement" value={rule.event} onChange={(e) => update(index, { event: e.target.value })} maxLength={64} pattern="[A-Za-z0-9_.\-]+" placeholder="high_water" required />
						</Field>
						<Field label="Titre de l’alerte"><input className="input input-sm w-full min-w-0" aria-label="Titre de l’alerte" value={rule.title} onChange={(e) => update(index, { title: e.target.value })} maxLength={120} required /></Field>
						<Field label="Message (facultatif)"><textarea className="textarea w-full min-w-0" aria-label="Message" rows={2} value={rule.body} onChange={(e) => update(index, { body: e.target.value })} maxLength={1000} /></Field>
					</fieldset>
				))}
				<div className="flex flex-wrap gap-2">
					<button type="button" className="btn btn-sm btn-soft h-auto min-h-8 py-2 whitespace-normal" disabled={rules.length >= 20} onClick={() => onChange([...rules, { event: '', title: '', body: '', enabled: true }])}><Plus size={14} /> Ajouter une alerte</button>
					<button type="button" className="btn btn-sm btn-error btn-soft h-auto min-h-8 py-2 whitespace-normal" disabled={rules.length >= 20 || rules.some((rule) => rule.event.trim() === SHOWER_RULE.event)} onClick={() => onChange([...rules, { ...SHOWER_RULE }])}><TriangleAlert size={14} /> Risque débordement douche</button>
				</div>
			</div>
		</fieldset>
	);
}
