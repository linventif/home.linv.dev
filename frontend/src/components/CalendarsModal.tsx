import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, Link2, RefreshCw, Trash2 } from 'lucide-react';
import { useConfirm } from './confirm';
import { del, get, post } from '../lib/api';
import { EVENT_CATEGORIES, ago } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import type { Feed } from '../lib/types';
import { useToast } from './toast';
import { Field, Modal } from './ui';
import { Thing } from './Thing';

/** Calendriers externes importés + lien d'abonnement au calendrier familial. */
export function CalendarsModal({ onClose }: { onClose: () => void }) {
	const ask = useConfirm();
	const me = useMe().data!;
	const toast = useToast();
	const feeds = useQuery({ queryKey: ['feeds'], queryFn: () => get<Feed[]>('/calendar/feeds') });
	const [name, setName] = useState('');
	const [url, setUrl] = useState('');
	const [category, setCategory] = useState('work');

	const add = useAction(() => post<Feed>('/calendar/feeds', { name, url, category }), {
		invalidate: [['feeds'], ['events']],
		success: (f) => (f.last_error ? 'Calendrier ajouté, mais la synchro a échoué' : 'Calendrier importé'),
		onSuccess: () => {
			setName('');
			setUrl('');
		},
	});
	const sync = useAction((id: string) => post<{ events: number }>(`/calendar/feeds/${id}/sync`), {
		invalidate: [['feeds'], ['events']],
		success: (r) => `${r.events} événement(s) synchronisé(s)`,
	});
	const remove = useAction((id: string) => del(`/calendar/feeds/${id}`), { invalidate: [['feeds'], ['events']], success: 'Calendrier retiré' });

	const icsUrl = `${location.origin}/api/calendar/ics/${me.calendar_token}.ics`;
	const copy = async (text: string) => {
		try {
			await navigator.clipboard.writeText(text);
			toast('Lien copié');
		} catch {
			toast('Copie impossible, sélectionne le lien à la main', 'error');
		}
	};

	return (
		<Modal open onClose={onClose} title="Mes calendriers">
			<div className="flex flex-col gap-5">
				<section>
					<h4 className="font-semibold mb-1">Importer mon emploi du temps</h4>
					<p className="text-sm text-base-content/70 mb-2">
						Colle le lien ICS « secret » de ton agenda (Google Agenda : Paramètres → ton agenda → <i>Adresse secrète au format iCal</i> ; Outlook,
						Pronote, ENT… ont aussi un lien d'export). Il est resynchronisé toutes les 30 minutes.
					</p>
					<ul className="flex flex-col gap-2 mb-3">
						{feeds.data?.map((f) => (
							<li key={f.id} className="flex items-center gap-2 rounded-2xl bg-base-200 p-2.5">
								<Thing name={EVENT_CATEGORIES[f.category]?.art ?? 'pin'} size={32} />
								<div className="min-w-0 flex-1">
									<div className="font-bold truncate">
										{f.name}
									</div>
									<div className={`text-xs truncate ${f.last_error ? 'text-error' : 'text-base-content/70'}`}>
										{f.last_error ?? (f.last_sync_at ? `Synchronisé ${ago(f.last_sync_at)}` : 'Jamais synchronisé')}
									</div>
								</div>
								<button className="btn btn-ghost btn-sm btn-circle" onClick={() => sync.mutate(f.id)} disabled={sync.isPending} aria-label="Synchroniser">
									<RefreshCw size={16} className={sync.isPending && sync.variables === f.id ? 'animate-spin' : ''} />
								</button>
								<button
									className="btn btn-ghost btn-sm btn-circle text-error"
									onClick={() => ask(`Retirer « ${f.name} » et ses événements ?`, () => remove.mutate(f.id))}
									aria-label="Retirer"
								>
									<Trash2 size={16} />
								</button>
							</li>
						))}
					</ul>
					<form
						className="flex flex-col gap-1"
						onSubmit={(e) => {
							e.preventDefault();
							add.mutate();
						}}
					>
						<div className="grid grid-cols-2 gap-3">
							<Field label="Nom">
								<input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="Boulot, fac…" required />
							</Field>
							<Field label="Type">
								<select className="select w-full" value={category} onChange={(e) => setCategory(e.target.value)}>
									{Object.entries(EVENT_CATEGORIES).map(([k, v]) => (
										<option key={k} value={k}>
											{v.label}
										</option>
									))}
								</select>
							</Field>
						</div>
						<Field label="Lien ICS">
							<label className="input w-full">
								<Link2 size={16} className="opacity-50" />
								<input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… ou webcal://…" required />
							</label>
						</Field>
						<button className="btn btn-primary mt-2" disabled={add.isPending}>
							{add.isPending && <span className="loading loading-spinner loading-sm" />} Importer
						</button>
					</form>
				</section>

				<section>
					<h4 className="font-semibold mb-1">Voir l'agenda de la maison dans mon téléphone</h4>
					<p className="text-sm text-base-content/70 mb-2">
						Abonne-toi à ce lien depuis Google Agenda (<i>Autres agendas → À partir de l'URL</i>) ou le calendrier de ton téléphone : tu y verras
						les événements de tout le monde et les réservations de voitures. Garde-le pour toi, il donne accès à l'agenda.
					</p>
					<div className="join w-full">
						<input className="input join-item w-full font-mono text-xs" readOnly value={icsUrl} onFocus={(e) => e.target.select()} />
						<button className="btn join-item" onClick={() => copy(icsUrl)} aria-label="Copier">
							<Copy size={16} />
						</button>
					</div>
				</section>
			</div>
		</Modal>
	);
}
