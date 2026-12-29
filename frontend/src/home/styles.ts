import type { ComponentType } from 'react';
import { HouseScene } from './house/HouseScene';
import type { HomeViewProps } from './model';

/**
 * Ways to draw the home screen, chosen by the admin.
 *
 * To add one: create a folder next to `house/`, export a component that takes `HomeViewProps`, and list it here.
 * The data, the navigation and the admin page need no change. A name must match `[a-z-]{1,30}`.
 */
export const HOME_STYLES: Record<string, { label: string; View: ComponentType<HomeViewProps>; hasRoof?: boolean }> = {
	house: { label: 'La maison en coupe', View: HouseScene, hasRoof: true },
};

/** An unknown style can come from a newer or older server. */
export const homeStyle = (id: string) => HOME_STYLES[id] ?? HOME_STYLES.house!;
