import { addDays, format, formatDistanceToNowStrict, isSameDay, isToday, isTomorrow, isYesterday, startOfDay } from 'date-fns';
import { fr } from 'date-fns/locale';

export const fmt = (d: Date | string, pattern: string) => format(new Date(d), pattern, { locale: fr });

export const time = (d: Date | string) => fmt(d, 'HH:mm');

/** Portion d'un créneau visible dans un jour du calendrier, en heure locale. */
export function dailyTimeRange(start: Date, end: Date | null, day: Date): string {
	const dayStart = startOfDay(day);
	const dayEnd = addDays(dayStart, 1);
	const visibleStart = start < dayStart ? dayStart : start;
	if (!end) return `${time(visibleStart)} – ?`;
	if (start <= dayStart && end >= dayEnd) return 'Journée entière';
	return `${time(visibleStart)} – ${end >= dayEnd ? '24:00' : time(end)}`;
}

/** « aujourd'hui », « demain », « lun. 3 déc. » */
export function dayLabel(d: Date | string): string {
	const date = new Date(d);
	if (isToday(date)) return "aujourd'hui";
	if (isTomorrow(date)) return 'demain';
	if (isYesterday(date)) return 'hier';
	return fmt(date, 'EEE d MMM');
}

/** « aujourd'hui 14:30 », « demain 08:00 », « lun. 3 déc. 09:00 » */
export const dayTime = (d: Date | string) => `${dayLabel(d)} ${time(d)}`;

export function range(start: string, end: string | null, allDay = false): string {
	if (allDay) return 'Toute la journée';
	if (!end) return `à partir de ${time(start)}`;
	if (isSameDay(new Date(start), new Date(end))) return `${time(start)} – ${time(end)}`;
	return `${dayTime(start)} → ${dayTime(end)}`;
}

export const ago = (d: Date | string) => `il y a ${formatDistanceToNowStrict(new Date(d), { locale: fr })}`;
export const inDelay = (d: Date | string) => `dans ${formatDistanceToNowStrict(new Date(d), { locale: fr })}`;

/** Valeur d'un <input type="datetime-local"> (heure locale du téléphone). */
export function toLocalInput(d: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function toDateInput(d: Date): string {
	return toLocalInput(d).slice(0, 10);
}

export const fromLocalInput = (v: string) => new Date(v).toISOString();

export function initials(name: string | null | undefined): string {
	if (!name) return '?';
	return name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((p) => p[0]!.toUpperCase())
		.join('');
}

export const ISSUE_CATEGORIES: Record<string, { label: string; emoji: string }> = {
	cleaning: { label: 'Ménage', emoji: '🧹' },
	kitchen: { label: 'Cuisine', emoji: '🍽️' },
	bathroom: { label: 'Salle de bain', emoji: '🚿' },
	breakdown: { label: 'Panne', emoji: '🔧' },
	supplies: { label: 'À racheter', emoji: '🛒' },
	garden: { label: 'Jardin', emoji: '🌿' },
	pool: { label: 'Piscine', emoji: '🏊' },
	car: { label: 'Voiture', emoji: '🚗' },
	other: { label: 'Autre', emoji: '📌' },
};

export const EVENT_CATEGORIES: Record<string, { label: string; emoji: string }> = {
	work: { label: 'Travail', emoji: '💼' },
	school: { label: 'Cours', emoji: '🎓' },
	sport: { label: 'Sport', emoji: '⚽' },
	health: { label: 'Santé', emoji: '🩺' },
	personal: { label: 'Perso', emoji: '🙂' },
	family: { label: 'Famille', emoji: '👨‍👩‍👧' },
	travel: { label: 'Voyage', emoji: '✈️' },
	other: { label: 'Autre', emoji: '📌' },
};

export const RECURRENCES: Record<string, string> = {
	daily: 'Tous les jours',
	weekly: 'Toutes les semaines',
	biweekly: 'Toutes les 2 semaines',
	monthly: 'Tous les mois',
};

export const PRIORITIES: Record<string, { label: string; badge: string }> = {
	low: { label: 'Pas urgent', badge: 'badge-ghost' },
	normal: { label: 'Normal', badge: 'badge-info' },
	high: { label: 'Urgent', badge: 'badge-error' },
};

export const STATUSES: Record<string, { label: string; badge: string }> = {
	open: { label: 'À faire', badge: 'badge-warning' },
	in_progress: { label: 'En cours', badge: 'badge-info' },
	resolved: { label: 'Réglé', badge: 'badge-success' },
};

export const COLORS = ['#6366f1', '#ec4899', '#14b8a6', '#f59e0b', '#8b5cf6', '#ef4444', '#22c55e', '#0ea5e9', '#64748b'];

/** Rayons, dans l'ordre d'un parcours de magasin. */
export const SHOPPING_CATEGORIES: Record<string, { label: string; emoji: string }> = {
	produce: { label: 'Fruits & légumes', emoji: '🥕' },
	bakery: { label: 'Boulangerie', emoji: '🥖' },
	fresh: { label: 'Frais & crèmerie', emoji: '🧀' },
	meat: { label: 'Viande & poisson', emoji: '🥩' },
	grocery: { label: 'Épicerie', emoji: '🥫' },
	frozen: { label: 'Surgelés', emoji: '🧊' },
	drinks: { label: 'Boissons', emoji: '🥤' },
	hygiene: { label: 'Hygiène', emoji: '🧴' },
	household: { label: 'Maison & ménage', emoji: '🧽' },
	baby: { label: 'Bébé', emoji: '🍼' },
	pets: { label: 'Animaux', emoji: '🐾' },
	other: { label: 'Autre', emoji: '🛒' },
};

export function fileSize(bytes: number | null): string {
	if (bytes == null) return '';
	if (bytes < 1024) return `${bytes} o`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
	return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

export const DEVICE_KINDS: Record<string, { label: string; emoji: string }> = {
	pool: { label: 'Piscine', emoji: '🏊' },
	garden: { label: 'Potager, arrosage', emoji: '🌱' },
	solar: { label: 'Panneaux solaires', emoji: '☀️' },
	sensor: { label: 'Capteur', emoji: '🌡️' },
	switch: { label: 'Prise / relais', emoji: '🔌' },
	light: { label: 'Lumière', emoji: '💡' },
	heating: { label: 'Chauffage', emoji: '🔥' },
	camera: { label: 'Caméra', emoji: '📷' },
	other: { label: 'Autre', emoji: '📟' },
};

export const COMMAND_STATUS: Record<string, { label: string; badge: string }> = {
	pending: { label: 'En attente', badge: 'badge-warning' },
	delivered: { label: 'Reçue', badge: 'badge-info' },
	done: { label: 'Faite', badge: 'badge-success' },
	failed: { label: 'Échec', badge: 'badge-error' },
	expired: { label: 'Expirée', badge: 'badge-ghost' },
};

export const LOCATIONS: Record<string, { label: string; emoji: string }> = {
	fridge: { label: 'Frigo', emoji: '🧊' },
	freezer: { label: 'Congélateur', emoji: '❄️' },
	pantry: { label: 'Placard', emoji: '🗄️' },
	cellar: { label: 'Cave / cellier', emoji: '🍷' },
	bathroom: { label: 'Salle de bain', emoji: '🛁' },
	cleaning: { label: 'Produits ménagers', emoji: '🧽' },
	garage: { label: 'Garage', emoji: '🔧' },
	other: { label: 'Autre', emoji: '📦' },
};

export function qty(q: number, unit: string | null): string {
	const n = Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
	return unit ? `${n} ${unit}` : n;
}

/** Jours avant péremption (négatif = périmé). */
export function daysLeft(date: string): number {
	const d = new Date(`${date}T00:00`);
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	return Math.round((d.getTime() - today.getTime()) / 86_400_000);
}
