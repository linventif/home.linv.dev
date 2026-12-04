import type { Priority } from './types';

export const CAR_PRIORITIES: Record<Priority, { label: string; badge: string }> = {
	low: { label: 'Faible', badge: 'badge-ghost' },
	normal: { label: 'Normale', badge: 'badge-info badge-soft' },
	high: { label: 'Haute', badge: 'badge-warning badge-soft' },
};

export const CAR_PRIORITY_RULE = 'La priorité du motif départage les demandes. À priorité égale, les transports en commun impossibles passent devant, puis la première réservation est conservée.';
