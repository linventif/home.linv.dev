import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { ApiError, get } from '../lib/api';
import type { CarTripReason, Trip } from '../lib/types';
import { Choice, ErrorBox, Field, Loading, More } from './ui';

export function useCarReasons() {
	return useQuery({ queryKey: ['car-reasons'], queryFn: () => get<CarTripReason[]>('/car-reasons'), staleTime: 60_000 });
}

const LAST_REASON = 'maison-last-reason';
const USUAL = ['work', 'appointment', 'shopping', 'leisure'];

/** What a trip needs besides its times. */
export function useTripDetails(from?: Trip, editing = false) {
	const [reasonId, setReasonId] = useState(from?.reason_id ?? '');
	const [reason, setReason] = useState(from?.reason ?? '');
	const [noTransport, setNoTransport] = useState(from?.public_transport_impossible ?? false);
	const [destination, setDestination] = useState(from?.destination ?? '');
	const [note, setNote] = useState(editing ? from?.note ?? '' : '');
	return {
		reasonId, setReasonId, reason, setReason, noTransport, setNoTransport, destination, setDestination, note, setNote,
		body: () => {
			localStorage.setItem(LAST_REASON, reasonId);
			return { reason_id: reasonId, reason: reasonId === 'other' ? reason.trim() : null, public_transport_impossible: noTransport, destination, note };
		},
	};
}

export function CarTripFields({ trip: t }: { trip: ReturnType<typeof useTripDetails> }) {
	const reasons = useCarReasons();
	const [all, setAll] = useState(false);
	if (reasons.isPending) return <Loading label="Chargement…" />;
	if (reasons.isError) return <ErrorBox error={reasons.error} retry={() => reasons.refetch()} />;
	// Four buttons: the last one used comes first, then the most common ones.
	const first = [...new Set([localStorage.getItem(LAST_REASON), ...USUAL])].filter((id) => reasons.data.some((r) => r.id === id)).slice(0, 4);
	const short = !all && (!t.reasonId || first.includes(t.reasonId));
	const shown = short ? first.map((id) => reasons.data.find((r) => r.id === id)!) : reasons.data;
	return (
		<>
			<Choice label="C’est pour quoi ?" options={shown.map((r) => ({ value: r.id, label: r.label }))} value={t.reasonId} onChange={t.setReasonId} required />
			{short && reasons.data.length > shown.length && <button type="button" className="btn btn-ghost btn-sm self-start -ml-2" onClick={() => setAll(true)}>Autre chose</button>}
			{t.reasonId === 'other' && (
				<Field label="C’est quoi ?">
					<input className="input w-full" aria-label="C’est quoi ?" value={t.reason} onChange={(e) => t.setReason(e.target.value)} maxLength={160} placeholder="Cours de piano, aider un proche…" required pattern=".*\S.*" />
				</Field>
			)}
			<More open={t.noTransport || !!t.destination || !!t.note}>
				<label className="flex items-center gap-3 cursor-pointer min-h-11">
					<input type="checkbox" className="checkbox checkbox-primary shrink-0" checked={t.noTransport} onChange={(e) => t.setNoTransport(e.target.checked)} />
					<span>Impossible en transports en commun</span>
				</label>
				<Field label="Où vas-tu ?">
					<label className="input w-full">
						<MapPin size={16} className="opacity-50" />
						<input value={t.destination} onChange={(e) => t.setDestination(e.target.value)} placeholder="Adresse, ville, lieu…" />
					</label>
				</Field>
				<Field label="Un mot pour les autres">
					<textarea className="textarea w-full" value={t.note} onChange={(e) => t.setNote(e.target.value)} placeholder="Rendez-vous à heure fixe, covoiturage possible…" />
				</Field>
			</More>
		</>
	);
}

/** Explains the refusal. The priority rules only show up here, when there is a conflict. */
export function ConflictNotice({ error }: { error: unknown }) {
	if (!(error instanceof ApiError) || error.status !== 409 || error.code === 'confirm_replace') return null;
	return <div role="alert" className="alert alert-warning alert-soft mt-3 items-start"><span>{error.message}</span></div>;
}
