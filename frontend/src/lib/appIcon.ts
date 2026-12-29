import { useEffect } from 'react';
import { iconOn } from '../home/look';
import { callNative, isNativeApp } from './native';
import type { Me } from './types';

/** Icons on offer, drawn in icons/icons.mjs. */
export const APP_ICONS: Record<string, string> = {
	snow: 'Hiver', spring: 'Printemps', summer: 'Été', autumn: 'Automne', haunted: 'Hantée', gingerbread: 'Pain d’épices',
	chimney: 'Feu de cheminée', window: 'Fenêtre allumée', blueprint: 'Plan d’architecte', street: 'Trois façades', villa: 'Villa et piscine', chalet: 'Chalet', cat: 'Le chat', mushroom: 'Champignon', pixel: 'Pixel',
};
export const iconUrl = (id: string) => `/icons/${id}.svg`;

/** The person first, then the house, then the season. */
export const chosenIcon = (me: Pick<Me, 'icon' | 'house'>) => [me.icon, me.house.icon].find((i) => i && i in APP_ICONS) ?? 'auto';

export function useAppIcon(me: Pick<Me, 'icon' | 'house'>) {
	const icon = chosenIcon(me);
	useEffect(() => {
		// The Android app switches by itself with the seasons, even when nobody opens it. Older versions don't know how.
		if (isNativeApp) void callNative('icon.set', { icon }).catch(() => {});
		document.querySelector<HTMLLinkElement>('link[rel=icon]')?.setAttribute('href', iconUrl(icon === 'auto' ? iconOn(new Date()) : icon));
	}, [icon]);
}
