import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { get, put } from '../../lib/api';
import { useAction } from '../../lib/hooks';
import { ROOMS, openRooms } from '../../lib/rooms';
import type { HouseConfig } from '../../lib/types';
import { HOME_STYLES, homeStyle } from '../../home/styles';
import { lookAt } from '../../home/look';
import { useHome } from '../../home/useHome';
import type { RoomId } from '../../home/model';
import { IconChoice } from '../../components/IconChoice';
import { Choice, ErrorBox, Loading } from '../../components/ui';

export interface HouseSettings {
	settings: Record<string, string>;
	features: string[];
	extended_features: string[];
	disabled_features: string[];
	house: HouseConfig;
	env: { iot_api_url: string | null };
}
export const useHouseSettings = () => useQuery({ queryKey: ['admin', 'settings'], queryFn: () => get<HouseSettings>('/admin/settings') });

/** Same rooms, in the same order, for everyone. */
export default function HouseTab() {
	const settings = useHouseSettings();
	if (settings.isPending) return <Loading />;
	if (settings.isError) return <ErrorBox error={settings.error} retry={() => settings.refetch()} />;
	return (
		<>
			<HouseEditor settings={settings.data} />
			<section className="mt-8 max-w-3xl"><IconChoice house /><p className="text-base-content/70 mt-1">Chacun peut en prendre une autre dans son compte.</p></section>
		</>
	);
}

export function HouseEditor({ settings }: { settings: HouseSettings }) {
	const { model } = useHome();
	const hasDevices = settings.house.equipment.length > 0;
	const [order, setOrder] = useState(settings.house.rooms);
	const [off, setOff] = useState(settings.disabled_features);
	const [roof, setRoof] = useState(settings.house.roof);
	const [style, setStyle] = useState(settings.house.style);
	const save = useAction((body: Record<string, unknown>) => put('/admin/settings', body), { invalidate: [['admin', 'settings'], ['me'], ['dashboard']] });
	// On failure, what is shown must match what everyone sees.
	useEffect(() => {
		if (!save.isError) return;
		setOrder(settings.house.rooms);
		setOff(settings.disabled_features);
		setRoof(settings.house.roof);
		setStyle(settings.house.style);
	}, [save.isError, settings]);

	const move = (id: RoomId, by: number) => {
		const next = [...order];
		const i = next.indexOf(id);
		[next[i], next[i + by]] = [next[i + by]!, next[i]!];
		setOrder(next);
		save.mutate({ room_order: next });
	};
	const toggle = (features: string[], on: boolean) => {
		const next = on ? off.filter((f) => !features.includes(f)) : [...new Set([...off, ...features])];
		setOff(next);
		save.mutate({ disabled_features: next });
	};
	const rooms = useMemo(
		() => openRooms({ features: settings.features.filter((f) => !off.includes(f)), house: { ...settings.house, rooms: order } }).map((r) => r.id),
		[settings, order, off],
	);
	const { View, hasRoof } = homeStyle(style);

	return (
		<div className="grid gap-6 lg:grid-cols-[22rem_1fr] items-start">
			<div className="order-first lg:sticky lg:top-6 h-120 lg:h-160 rounded-box overflow-hidden border border-base-300" aria-hidden="true" inert>
				<View {...model} rooms={rooms} roof={roof} outside={off.includes('house') ? [] : model.outside.length || !hasDevices ? model.outside : settings.house.equipment.map((kind) => ({ kind }))} look={{ ...lookAt(new Date()), night: false }} mail={0} onOpen={() => {}} />
			</div>
			<div className="flex flex-col gap-6 min-w-0">
				<section className="flex flex-col gap-2">
					<h2 className="font-bold text-xl">Les pièces</h2>
					<p className="text-base-content/70">La première a la plus belle place. Les cinq premières sont aussi dans la barre du bas.</p>
					<ul className="flex flex-col gap-2">
						{order.map((id, i) => {
							const room = ROOMS[id];
							if (!room) return null;
							const on = room.parts.some((p) => !off.includes(p.feature));
							return (
								<li key={id} className="rounded-box bg-base-100 border border-base-300 p-3">
									<div className="flex items-center gap-1">
										<span className={`flex items-center gap-3 flex-1 min-w-0 ${on ? '' : 'opacity-50'}`}><room.icon size={22} className="shrink-0" /><span className="min-w-0"><b className="block text-lg leading-tight">{room.label}</b><small className="text-base-content/65">{room.place}</small></span></span>
										<button className="btn btn-ghost btn-circle" disabled={i === 0} onClick={() => move(id, -1)} aria-label={`Monter ${room.label}`}><ArrowUp size={20} /></button>
										<button className="btn btn-ghost btn-circle" disabled={i === order.length - 1} onClick={() => move(id, 1)} aria-label={`Descendre ${room.label}`}><ArrowDown size={20} /></button>
										<input type="checkbox" className="toggle toggle-lg toggle-primary ml-1" checked={on} onChange={(e) => toggle(room.parts.map((p) => p.feature), e.target.checked)} aria-label={`Afficher ${room.label}`} />
									</div>
									{on && room.parts.length > 1 && (
										<div className="flex flex-wrap gap-2 mt-2.5">
											{room.parts.map((p) => <input key={p.feature} type="checkbox" className="btn btn-sm rounded-full checked:btn-primary" aria-label={p.label} checked={!off.includes(p.feature)} onChange={(e) => toggle([p.feature], e.target.checked)} />)}
										</div>
									)}
									{id === 'cars' && on && !settings.house.has_cars && <Link to="/cars" className="btn btn-sm mt-2.5">Ajouter une voiture pour voir le garage</Link>}
								</li>
							);
						})}
						{hasDevices && (
							<li className="rounded-box bg-base-100 border border-base-300 p-3 flex items-center gap-3">
								<span className={`flex-1 min-w-0 ${off.includes('house') ? 'opacity-50' : ''}`}><b className="block text-lg leading-tight">Maison connectée</b><small className="text-base-content/65">dehors, d’après vos appareils</small></span>
								<input type="checkbox" className="toggle toggle-lg toggle-primary" checked={!off.includes('house')} onChange={(e) => toggle(['house'], e.target.checked)} aria-label="Afficher la maison connectée" />
							</li>
						)}
					</ul>
				</section>
				{hasRoof && <Choice label="Tu habites" options={[{ value: 'pitched', label: 'Une maison' }, { value: 'flat', label: 'Un appartement' }]} value={roof} onChange={(v) => { setRoof(v); save.mutate({ roof: v }); }} />}
				{Object.keys(HOME_STYLES).length > 1 && <Choice label="Style de l’accueil" options={Object.entries(HOME_STYLES).map(([value, s]) => ({ value, label: s.label }))} value={style} onChange={(v) => { setStyle(v); save.mutate({ home_style: v }); }} />}
			</div>
		</div>
	);
}
