import { useQuery } from '@tanstack/react-query';
import { get } from '../lib/api';
import { CAR_PRIORITIES, CAR_PRIORITY_RULE } from '../lib/carPriority';
import type { CarTripReason } from '../lib/types';
import { ErrorBox, Field, Loading } from './ui';

export function useCarReasons() {
	return useQuery({ queryKey: ['car-reasons'], queryFn: () => get<CarTripReason[]>('/car-reasons'), staleTime: 60_000 });
}

export function CarTripFields({
	reasonId,
	onReasonId,
	reason,
	onReason,
	publicTransportImpossible,
	onPublicTransportImpossible,
}: {
	reasonId: string;
	onReasonId: (value: string) => void;
	reason: string;
	onReason: (value: string) => void;
	publicTransportImpossible: boolean;
	onPublicTransportImpossible: (value: boolean) => void;
}) {
	const reasons = useCarReasons();
	const selected = reasons.data?.find((item) => item.id === reasonId);
	return (
		<>
			<Field label="Motif du trajet">
				<select className="select w-full" aria-label="Motif du trajet" value={reasonId} onChange={(e) => onReasonId(e.target.value)} required>
					<option value="" disabled>Choisir un motif</option>
					{reasons.data?.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
				</select>
				{reasons.isPending && <Loading label="Chargement des motifs…" />}
				{reasons.isError && <ErrorBox error={reasons.error} retry={() => reasons.refetch()} />}
				{selected && <p className="text-sm mt-1">Priorité : <span className={`badge badge-sm ${CAR_PRIORITIES[selected.priority].badge}`}>{CAR_PRIORITIES[selected.priority].label}</span></p>}
			</Field>
			{reasonId === 'other' && (
				<Field label="Précise le motif">
					<input className="input w-full" aria-label="Précise le motif" value={reason} onChange={(e) => onReason(e.target.value)} maxLength={160} placeholder="Cours de piano, aider un proche…" required pattern=".*\S.*" />
				</Field>
			)}
			<label className="flex items-center gap-3 cursor-pointer text-sm my-2">
				<input type="checkbox" className="checkbox checkbox-primary shrink-0" checked={publicTransportImpossible} onChange={(e) => onPublicTransportImpossible(e.target.checked)} />
				<span>Transports en commun impossibles</span>
			</label>
			<p className="text-sm text-base-content/65 mb-2">{CAR_PRIORITY_RULE}</p>
			<p className="text-sm text-base-content/65 mb-2">Si ta demande est plus prioritaire, les réservations concurrentes seront annulées et leurs titulaires seront avertis. Une voiture déjà sortie reste attribuée à la personne qui l’utilise.</p>
		</>
	);
}
