import { Battery, BatteryCharging, Fuel, PlugZap } from 'lucide-react';
import { tripEnergy } from '../lib/carEnergy';
import type { Trip } from '../lib/types';

const ICONS = { battery: Battery, charging: BatteryCharging, fuel: Fuel, plug: PlugZap };

export function CarEnergyStatus({ trip, isElectric, className = '' }: { trip: Trip; isElectric?: boolean; className?: string }) {
	const energy = tripEnergy(trip, isElectric);
	if (!energy) return null;
	const Icon = ICONS[energy.icon];
	return (
		<div className={`flex items-center gap-2 text-sm ${energy.warning ? 'text-warning' : 'text-base-content/70'} ${className}`}>
			<Icon size={16} className="shrink-0" aria-hidden="true" />
			<span>{energy.label}</span>
		</div>
	);
}
