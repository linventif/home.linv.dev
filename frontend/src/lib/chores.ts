import { useQuery } from '@tanstack/react-query';
import { get } from './api';
import { fmt } from './format';
import type { Chore, ChoreList } from './types';

export const CHORE_KEYS = [['chores'], ['chore-history'], ['chore-journal'], ['dashboard'], ['activity']];

export function useChores(enabled = true) {
	return useQuery({ queryKey: ['chores'], queryFn: () => get<ChoreList>('/chores'), enabled, refetchInterval: 30_000 });
}

/** Une date de calendrier ne doit pas être interprétée comme un minuit UTC. */
export function choreDate(date: string): string {
	return fmt(`${date}T12:00:00`, 'EEE d MMM');
}

export function choreSchedule(chore: Pick<Chore, 'frequency' | 'interval'>): string {
	if (chore.interval === 1) return { daily: 'Chaque jour', weekly: 'Chaque semaine', monthly: 'Chaque mois' }[chore.frequency];
	if (chore.frequency === 'weekly') return `Toutes les ${chore.interval} semaines`;
	return `Tous les ${chore.interval} ${chore.frequency === 'daily' ? 'jours' : 'mois'}`;
}

export function choreIsDue(chore: Chore, today: string): boolean {
	return !chore.paused && !chore.completed_today && chore.next_due <= today;
}

export function sortChores(chores: Chore[]): Chore[] {
	return [...chores].sort((a, b) => a.next_due.localeCompare(b.next_due) || (a.due_time ?? '23:59').localeCompare(b.due_time ?? '23:59') || a.title.localeCompare(b.title, 'fr'));
}
