import { addDays, format, formatDistanceToNowStrict, isSameDay, isToday, isTomorrow, isYesterday, startOfDay } from 'date-fns';
import { fr } from 'date-fns/locale';
import type { ThingName } from '../components/Thing';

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

export const ago = (d: Date | string) => Date.now() - +new Date(d) < 60_000 ? 'à l’instant' : `il y a ${formatDistanceToNowStrict(new Date(d), { locale: fr })}`;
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

export const ISSUE_CATEGORIES: Record<string, { label: string; art: ThingName }> = {
	cleaning: { label: 'Ménage', art: 'broom' },
	kitchen: { label: 'Cuisine', art: 'plate' },
	bathroom: { label: 'Salle de bain', art: 'shower' },
	breakdown: { label: 'Panne', art: 'wrench' },
	supplies: { label: 'À racheter', art: 'basket' },
	garden: { label: 'Jardin', art: 'leaf' },
	pool: { label: 'Piscine', art: 'swim' },
	car: { label: 'Voiture', art: 'car' },
	other: { label: 'Autre', art: 'pin' },
};

export const EVENT_CATEGORIES: Record<string, { label: string; art: ThingName }> = {
	work: { label: 'Travail', art: 'briefcase' },
	school: { label: 'Cours', art: 'school' },
	sport: { label: 'Sport', art: 'ball' },
	health: { label: 'Santé', art: 'health' },
	personal: { label: 'Perso', art: 'smile' },
	family: { label: 'Famille', art: 'family' },
	travel: { label: 'Voyage', art: 'plane' },
	other: { label: 'Autre', art: 'pin' },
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
export const SHOPPING_CATEGORIES: Record<string, { label: string; art: ThingName }> = {
	produce: { label: 'Fruits & légumes', art: 'carrot' },
	bakery: { label: 'Boulangerie', art: 'bread' },
	fresh: { label: 'Frais & crèmerie', art: 'cheese' },
	meat: { label: 'Viande & poisson', art: 'fish' },
	grocery: { label: 'Épicerie', art: 'can' },
	frozen: { label: 'Surgelés', art: 'ice' },
	drinks: { label: 'Boissons', art: 'drink' },
	hygiene: { label: 'Hygiène', art: 'soap' },
	household: { label: 'Maison & ménage', art: 'sponge' },
	baby: { label: 'Bébé', art: 'bottle' },
	pets: { label: 'Animaux', art: 'paw' },
	other: { label: 'Autre', art: 'basket' },
};

export function fileSize(bytes: number | null): string {
	if (bytes == null) return '';
	if (bytes < 1024) return `${bytes} o`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
	return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

export const DEVICE_KINDS: Record<string, { label: string; art: ThingName }> = {
	pool: { label: 'Piscine', art: 'swim' },
	garden: { label: 'Potager, arrosage', art: 'plant' },
	solar: { label: 'Panneaux solaires', art: 'solar' },
	sensor: { label: 'Capteur', art: 'thermometer' },
	switch: { label: 'Prise / relais', art: 'plug' },
	light: { label: 'Lumière', art: 'bulb' },
	heating: { label: 'Chauffage', art: 'fire' },
	camera: { label: 'Caméra', art: 'camera' },
	other: { label: 'Autre', art: 'device' },
};

export const COMMAND_STATUS: Record<string, { label: string; badge: string }> = {
	pending: { label: 'En attente', badge: 'badge-warning' },
	delivered: { label: 'Reçue', badge: 'badge-info' },
	done: { label: 'Faite', badge: 'badge-success' },
	failed: { label: 'Échec', badge: 'badge-error' },
	expired: { label: 'Expirée', badge: 'badge-ghost' },
};

export const LOCATIONS: Record<string, { label: string; art: ThingName }> = {
	fridge: { label: 'Frigo', art: 'fridge' },
	freezer: { label: 'Congélateur', art: 'freezer' },
	pantry: { label: 'Placard', art: 'cupboard' },
	cellar: { label: 'Cave / cellier', art: 'wine' },
	bathroom: { label: 'Salle de bain', art: 'bath' },
	cleaning: { label: 'Produits ménagers', art: 'sponge' },
	garage: { label: 'Garage', art: 'wrench' },
	other: { label: 'Autre', art: 'box' },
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
