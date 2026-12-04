import { expect, test } from 'bun:test';
import { tripEnergy } from '../src/lib/carEnergy';
import type { Trip } from '../src/lib/types';

const unknown: Pick<Trip, 'charge_status' | 'battery_percent' | 'fuel_full' | 'fuel_percent' | 'fuel_low'> = {
	charge_status: null,
	battery_percent: null,
	fuel_full: null,
	fuel_percent: null,
	fuel_low: false,
};

test('les anciens retours ne deviennent pas des pleins faits', () => {
	expect(tripEnergy(unknown)).toBeNull();
	expect(tripEnergy({ ...unknown, fuel_low: true })?.label).toBe('Peu de carburant signalé');
	expect(tripEnergy({ ...unknown, fuel_low: true }, true)).toBeNull();
});

test('les trois déclarations de batterie sont affichées, y compris 0 %', () => {
	expect(tripEnergy({ ...unknown, charge_status: 'needs_charge' })?.label).toBe('À charger');
	expect(tripEnergy({ ...unknown, charge_status: 'charging' })?.label).toBe('En charge');
	expect(tripEnergy({ ...unknown, charge_status: 'level', battery_percent: 0 })?.label).toBe('Batterie : 0 %');
	expect(tripEnergy({ ...unknown, charge_status: 'level', battery_percent: 100 })?.label).toBe('Batterie : 100 %');
});

test('le carburant distingue le plein fait du niveau restant', () => {
	expect(tripEnergy({ ...unknown, fuel_full: true })?.label).toBe('Plein fait');
	expect(tripEnergy({ ...unknown, fuel_full: false, fuel_percent: 0 })?.label).toBe('Plein non fait · Carburant : 0 %');
	expect(tripEnergy({ ...unknown, fuel_full: false, fuel_percent: 75 })?.warning).toBe(false);
});

test('la carte masque les états incompatibles après correction de la motorisation et conserve l’historique', () => {
	const fuel = { ...unknown, fuel_full: true };
	const battery = { ...unknown, charge_status: 'level' as const, battery_percent: 80 };
	expect(tripEnergy(fuel, true)).toBeNull();
	expect(tripEnergy(battery, false)).toBeNull();
	expect(tripEnergy(fuel)?.label).toBe('Plein fait');
	expect(tripEnergy(battery)?.label).toBe('Batterie : 80 %');
});
