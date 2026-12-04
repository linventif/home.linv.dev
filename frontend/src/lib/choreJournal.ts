import { useQuery } from '@tanstack/react-query';
import { del, get, post } from './api';
import type { ChoreJournalData, ChoreLogEntry } from './types';

export const JOURNAL_KEYS = [['chore-journal'], ['chores'], ['chore-history'], ['dashboard'], ['activity']];

export function useChoreJournal(day?: string, enabled = true) {
	return useQuery({
		queryKey: ['chore-journal', day ?? 'today'],
		queryFn: () => get<ChoreJournalData>(`/chores/journal${day ? `?day=${encodeURIComponent(day)}` : ''}`),
		enabled,
		refetchInterval: 30_000,
	});
}

export function validJournalDay(day: string | null): day is string {
	if (!day || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day) || day.startsWith('0000-')) return false;
	const date = new Date(`${day}T12:00:00Z`);
	return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

/** Avance une date de calendrier, sans dépendre du fuseau du téléphone. */
export function shiftJournalDay(day: string, offset: number): string {
	const date = new Date(`${day}T12:00:00Z`);
	date.setUTCDate(date.getUTCDate() + offset);
	return date.toISOString().slice(0, 10);
}

export function journalTime(at: string, timezone: string): string {
	return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: timezone }).format(new Date(at));
}

export function normalizeActionTitle(title: string): string {
	return title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr-FR');
}

export async function undoJournalEntry(entry: ChoreLogEntry): Promise<unknown> {
	if (entry.source === 'quick') return del(`/chores/journal/${encodeURIComponent(entry.id)}`);
	if (!entry.chore_id || !entry.completion_id) throw new Error('Cette validation ne peut plus être annulée.');
	return post(`/chores/${encodeURIComponent(entry.chore_id)}/undo`, { completion_id: entry.completion_id });
}
