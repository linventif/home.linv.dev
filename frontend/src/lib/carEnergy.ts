import type { Trip } from './types';

type ReturnEnergy = Pick<Trip, 'charge_status' | 'battery_percent' | 'fuel_full' | 'fuel_percent' | 'fuel_low'>;

/** L'ancien indicateur d'essence ne permet pas de déduire qu'un plein a été fait. */
export function tripEnergy(trip: ReturnEnergy, isElectric?: boolean) {
	if (isElectric !== false) {
		if (trip.charge_status === 'needs_charge') return { icon: 'plug', label: 'À charger', warning: true } as const;
		if (trip.charge_status === 'charging') return { icon: 'charging', label: 'En charge', warning: false } as const;
		if (trip.charge_status === 'level' && trip.battery_percent != null) {
			return { icon: 'battery', label: `Batterie : ${trip.battery_percent} %`, warning: trip.battery_percent <= 20 } as const;
		}
	}
	if (isElectric !== true) {
		if (trip.fuel_full === true) return { icon: 'fuel', label: 'Plein fait', warning: false } as const;
		if (trip.fuel_full === false && trip.fuel_percent != null) {
			return { icon: 'fuel', label: `Plein non fait · Carburant : ${trip.fuel_percent} %`, warning: trip.fuel_percent <= 25 } as const;
		}
		if (trip.fuel_low) return { icon: 'fuel', label: 'Peu de carburant signalé', warning: true } as const;
	}
	return null;
}
