import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { get, patch, post } from '../lib/api';
import { COLORS } from '../lib/format';
import { useAction } from '../lib/hooks';
import type { CarWithStatus } from '../lib/types';
import { CarCard } from '../components/CarCard';
import { ColorPicker, Empty, ErrorBox, Fab, Field, Loading, Modal, PageHeader } from '../components/ui';

export default function Cars() {
	const cars = useQuery({ queryKey: ['cars'], queryFn: () => get<CarWithStatus[]>('/cars'), refetchInterval: 60_000 });
	const [adding, setAdding] = useState(false);

	const out = cars.data?.filter((c) => c.current).length ?? 0;
	return (
		<>
			<PageHeader
				title="Voitures"
				subtitle={cars.data && (out === 0 ? 'Toutes les voitures sont là' : `${out} voiture${out > 1 ? 's' : ''} sortie${out > 1 ? 's' : ''}`)}
			/>
			{cars.isPending && <Loading />}
			{cars.isError && <ErrorBox error={cars.error} retry={() => cars.refetch()} />}
			{cars.data?.length === 0 && (
				<Empty icon="🚗" title="Aucune voiture pour l'instant">
					<button className="btn btn-primary btn-sm mt-2" onClick={() => setAdding(true)}>
						Ajouter une voiture
					</button>
				</Empty>
			)}
			<div className="grid gap-4 sm:grid-cols-2">
				{cars.data?.map((c) => <CarCard key={c.id} car={c} />)}
			</div>
			<Fab onClick={() => setAdding(true)} label="Ajouter une voiture" />
			<CarFormModal open={adding} onClose={() => setAdding(false)} />
		</>
	);
}

export function CarFormModal({ open, onClose, car }: { open: boolean; onClose: () => void; car?: CarWithStatus }) {
	const [name, setName] = useState(car?.name ?? '');
	const [plate, setPlate] = useState(car?.plate ?? '');
	const [color, setColor] = useState(car?.color ?? COLORS[0]!);
	const [mileage, setMileage] = useState(car?.mileage?.toString() ?? '');
	const [seats, setSeats] = useState(car?.seats?.toString() ?? '');
	const [notes, setNotes] = useState(car?.notes ?? '');
	const save = useAction(
		() => {
			const body = {
				name,
				plate,
				color,
				mileage: mileage ? Number(mileage) : null,
				seats: seats ? Number(seats) : null,
				notes,
			};
			return car ? patch(`/cars/${car.id}`, body) : post('/cars', body);
		},
		{ invalidate: [['cars'], ['car'], ['dashboard']], success: car ? 'Voiture mise à jour' : 'Voiture ajoutée', onSuccess: () => onClose() },
	);
	return (
		<Modal open={open} onClose={onClose} title={car ? `Modifier ${car.name}` : 'Nouvelle voiture'}>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					save.mutate();
				}}
				className="flex flex-col gap-1"
			>
				<Field label="Nom">
					<input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="Clio, la Twingo de Léa…" required autoFocus />
				</Field>
				<div className="grid grid-cols-2 gap-3">
					<Field label="Plaque">
						<input className="input w-full uppercase" value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="AB-123-CD" />
					</Field>
					<Field label="Places">
						<input type="number" inputMode="numeric" className="input w-full" value={seats} onChange={(e) => setSeats(e.target.value)} min={1} max={9} />
					</Field>
				</div>
				<Field label="Kilométrage actuel">
					<input type="number" inputMode="numeric" className="input w-full" value={mileage} onChange={(e) => setMileage(e.target.value)} min={0} />
				</Field>
				<Field label="Couleur">
					<ColorPicker value={color} onChange={setColor} colors={COLORS} />
				</Field>
				<Field label="Infos utiles">
					<textarea className="textarea w-full" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Carte essence dans la boîte à gants, pneus…" />
				</Field>
				<button className="btn btn-primary mt-4" disabled={save.isPending}>
					{save.isPending && <span className="loading loading-spinner loading-sm" />} Enregistrer
				</button>
			</form>
		</Modal>
	);
}
