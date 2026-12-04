import { patch } from '../lib/api';
import { CAR_PRIORITIES, CAR_PRIORITY_RULE } from '../lib/carPriority';
import { useAction } from '../lib/hooks';
import type { Priority } from '../lib/types';
import { useCarReasons } from './CarTripFields';
import { ErrorBox, Loading, Modal } from './ui';

export function CarReasonsModal({ onClose }: { onClose: () => void }) {
	const reasons = useCarReasons();
	const save = useAction(({ id, priority }: { id: string; priority: Priority }) => patch(`/car-reasons/${id}`, { priority }), {
		invalidate: [['car-reasons'], ['cars'], ['car'], ['trips'], ['trip'], ['dashboard']],
		success: 'Priorité du motif mise à jour',
	});
	return (
		<Modal open onClose={onClose} title="Motifs et priorités">
			<p className="text-sm text-base-content/70 mb-4">{CAR_PRIORITY_RULE}</p>
			{reasons.isPending ? <Loading /> : reasons.isError ? <ErrorBox error={reasons.error} retry={() => reasons.refetch()} /> : (
				<div className="flex flex-col gap-3">
					{reasons.data.map((item) => (
						<label key={item.id} className="flex items-center justify-between gap-3 text-sm">
							<span className="font-medium">{item.label}</span>
							<select className="select w-36" aria-label={`Priorité : ${item.label}`} value={item.priority} disabled={save.isPending} onChange={(e) => save.mutate({ id: item.id, priority: e.target.value as Priority })}>
								{(['high', 'normal', 'low'] as const).map((priority) => <option key={priority} value={priority}>{CAR_PRIORITIES[priority].label}</option>)}
							</select>
						</label>
					))}
				</div>
			)}
			<p className="text-sm text-base-content/65 mt-4">Le classement s’applique aux nouvelles demandes et aux réservations à venir. Les trajets déjà commencés ou terminés conservent leur priorité.</p>
		</Modal>
	);
}
