import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Settings2, Trash2 } from 'lucide-react';
import { del, errorMessage, get, patch, post } from '../lib/api';
import { COLORS } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import { toJpeg, uploadJpeg } from '../lib/image';
import type { Car, CarWithStatus } from '../lib/types';
import { CarCard } from '../components/CarCard';
import { CarReasonsModal } from '../components/CarReasonsModal';
import { CarNotifications } from '../components/CarNotifications';
import { TripModal } from '../components/TripModal';
import { PhotoPicker } from '../components/PhotoPicker';
import { ColorPicker, Empty, ErrorBox, Fab, Field, Loading, Modal, PageHeader } from '../components/ui';

export default function Cars() {
	const me = useMe().data!;
	const [searchParams, setSearchParams] = useSearchParams();
	const selectedTrip = searchParams.get('trip');
	const cars = useQuery({ queryKey: ['cars'], queryFn: () => get<CarWithStatus[]>('/cars'), refetchInterval: 60_000 });
	const [adding, setAdding] = useState(false);
	const [reasons, setReasons] = useState(false);
	const closeTrip = () => setSearchParams((current) => {
		const next = new URLSearchParams(current);
		next.delete('trip');
		return next;
	}, { replace: true });

	const out = cars.data?.filter((c) => c.current).length ?? 0;
	return (
		<>
			<PageHeader
				title="Voitures"
				subtitle={cars.data && (out === 0 ? 'Toutes les voitures sont là' : `${out} voiture${out > 1 ? 's' : ''} sortie${out > 1 ? 's' : ''}`)}
				action={me.role === 'admin' && <button className="btn btn-ghost btn-sm" onClick={() => setReasons(true)}><Settings2 size={16} /><span className="hidden sm:inline">Motifs et priorités</span><span className="sm:hidden">Priorités</span></button>}
			/>
			<CarNotifications />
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
			{adding && <CarFormModal open onClose={() => setAdding(false)} />}
			{reasons && <CarReasonsModal onClose={() => setReasons(false)} />}
			{selectedTrip && <TripModal tripId={selectedTrip} onClose={closeTrip} />}
		</>
	);
}

export function CarFormModal({ open, onClose, car }: { open: boolean; onClose: () => void; car?: CarWithStatus }) {
	const qc = useQueryClient();
	const [name, setName] = useState(car?.name ?? '');
	const [plate, setPlate] = useState(car?.plate ?? '');
	const [color, setColor] = useState(car?.color ?? COLORS[0]!);
	const [isElectric, setIsElectric] = useState(car?.is_electric ?? false);
	const [mileage, setMileage] = useState(car?.mileage?.toString() ?? '');
	const [seats, setSeats] = useState(car?.seats?.toString() ?? '');
	const [notes, setNotes] = useState(car?.notes ?? '');
	const [photo, setPhoto] = useState<File[]>([]);
	const [removePhoto, setRemovePhoto] = useState(false);
	// Conserve l'identifiant si l'envoi de la photo échoue après la création.
	const [savedId, setSavedId] = useState<string | null>(car?.id ?? null);
	const save = useAction(
		async () => {
			const jpeg = photo[0] ? await toJpeg(photo[0], 1600) : null;
			const body = {
				name,
				plate,
				color,
				is_electric: isElectric,
				mileage: mileage ? Number(mileage) : null,
				seats: seats ? Number(seats) : null,
				notes,
			};
			const saved = savedId ? await patch<Car>(`/cars/${savedId}`, body) : await post<Car>('/cars', body);
			setSavedId(saved.id);
			try {
				if (jpeg) await uploadJpeg(`/cars/${saved.id}/photo`, jpeg);
				else if (removePhoto) await del(`/cars/${saved.id}/photo`);
			} catch (e) {
				throw new Error(`Voiture enregistrée, mais la photo n'a pas été mise à jour : ${errorMessage(e)}. Tu peux réessayer.`);
			} finally {
				for (const queryKey of [['cars'], ['car'], ['dashboard']]) qc.invalidateQueries({ queryKey });
			}
			return saved;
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
				<Field label="Motorisation">
					<select className="select w-full" aria-label="Motorisation" value={isElectric ? 'electric' : 'fuel'} onChange={(e) => setIsElectric(e.target.value === 'electric')}>
						<option value="fuel">Thermique (carburant)</option>
						<option value="electric">Électrique</option>
					</select>
				</Field>
				<Field label="Photo de la voiture">
					{car?.photo_at && !removePhoto && photo.length === 0 && (
						<div className="relative mb-2">
							<img src={`/api/cars/${car.id}/photo?v=${encodeURIComponent(car.photo_at)}`} alt={car.name} className="w-full max-h-48 object-cover rounded-lg" />
							<button type="button" className="btn btn-sm btn-circle btn-neutral absolute top-2 right-2" onClick={() => setRemovePhoto(true)} aria-label="Supprimer la photo de la voiture">
								<Trash2 size={16} />
							</button>
						</div>
					)}
					<PhotoPicker files={photo} onChange={setPhoto} max={1} />
					{removePhoto && photo.length === 0 && <p className="text-xs text-base-content/60">La photo sera supprimée à l'enregistrement.</p>}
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
