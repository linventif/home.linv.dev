import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Archive, Copy, KeyRound, RefreshCw } from 'lucide-react';
import { ErrorBox, Field, Loading, Modal, More } from '../../components/ui';
import { useVerified } from '../../components/verified';
import { get, post } from '../../lib/api';
import { ago, dayTime } from '../../lib/format';
import { useAction } from '../../lib/hooks';
import { say } from '../../lib/words';

interface Backups {
	on: boolean;
	running: boolean;
	missing: 'folder' | 'tool' | 'hosted' | null;
	found: boolean;
	hour: number;
	last: { at: string; error: string | null } | null;
	list: { id: string; at: string }[];
}

const KEY = ['admin', 'backups'];

export default function BackupsTab() {
	const q = useQuery({ queryKey: KEY, queryFn: () => get<Backups>('/admin/backups'), refetchInterval: (query) => (query.state.data?.running ? 2000 : 60_000) });
	const [phrase, setPhrase] = useState<string | null>(null);
	const [old, setOld] = useState('');
	const enable = useAction(() => post<{ phrase: string }>('/admin/backups/enable', { phrase: old || null }), {
		invalidate: [KEY],
		onSuccess: (r) => (old ? setOld('') : setPhrase(r.phrase)),
	});
	const run = useAction(() => post('/admin/backups/run'), { success: 'Sauvegarde lancée', onSuccess: () => setTimeout(() => q.refetch(), 500) });
	const { verified, dialog } = useVerified();
	const reveal = useAction(() => verified(() => get<{ phrase: string }>('/admin/backups/phrase')), { onSuccess: (r) => r && setPhrase(r.phrase) });

	if (q.isPending) return <Loading />;
	if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
	const b = q.data;
	const latest = b.list[0];
	return (
		<div className="flex flex-col gap-5 max-w-2xl">
			{b.missing === 'hosted' ? (
				<section className="card paper">
					<div className="card-body gap-3">
						<h2 className="text-2xl font-bold">{say('backup.hosted')}</h2>
						<p>{say('backup.hostedText')}</p>
					</div>
				</section>
			) : b.missing ? (
				<Setup missing={b.missing} />
			) : !b.on ? (
				<section className="card paper">
					<form className="card-body gap-3" onSubmit={(e) => { e.preventDefault(); enable.mutate(); }}>
						<Archive size={40} className="text-primary" />
						<h2 className="text-2xl font-bold">{b.found ? 'Des sauvegardes sont déjà là' : 'Ne perdez jamais rien'}</h2>
						<p>{b.found ? 'Donne leur phrase secrète pour continuer avec elles.' : `Chaque nuit vers ${b.hour} h, le hub met de côté une copie de tout : agenda, codes, photos. Elle est chiffrée : sans la phrase secrète, personne ne peut la lire.`}</p>
						{b.found && <Field label="Phrase secrète"><input className="input w-full font-mono" value={old} onChange={(e) => setOld(e.target.value)} autoCapitalize="none" autoComplete="off" required /></Field>}
						<button className="btn btn-primary btn-lg" disabled={enable.isPending}>{b.found ? 'Continuer' : 'Activer les sauvegardes'}</button>
					</form>
				</section>
			) : (
				<>
					<section className={`card paper ${b.last?.error ? 'hot' : ''}`}>
						<div className="card-body gap-3">
							<h2 className="text-2xl font-bold">{b.running ? 'Sauvegarde en cours…' : b.last?.error ? 'La dernière sauvegarde a raté' : latest ? `Tout est à l’abri, ${ago(latest.at)}` : 'Première sauvegarde à venir'}</h2>
							{b.last?.error && !b.running && <p>{b.last.error}{latest && ` La dernière bonne date de ${dayTime(latest.at)}.`}</p>}
							<div className="flex flex-wrap gap-2">
								<button className="btn btn-primary" disabled={b.running || run.isPending} onClick={() => run.mutate()}><RefreshCw size={18} className={b.running ? 'animate-spin' : ''} /> Sauvegarder maintenant</button>
								<button className="btn" disabled={reveal.isPending} onClick={() => reveal.mutate()}><KeyRound size={18} /> Revoir la phrase secrète</button>
							</div>
							{b.list.length > 0 && (
								<More label={`${b.list.length} sauvegarde${b.list.length > 1 ? 's' : ''} gardée${b.list.length > 1 ? 's' : ''}`}>
									<ul className="flex flex-col gap-1">{b.list.map((s) => <li key={s.id} className="flex justify-between gap-3"><span>{dayTime(s.at)}</span><code className="text-base-content/70">{s.id}</code></li>)}</ul>
								</More>
							)}
						</div>
					</section>
					<section className="text-base-content/75 flex flex-col gap-2">
						<h3 className="font-bold text-lg text-base-content">Pour tout retrouver</h3>
						<p>Sur ce serveur ou sur un nouveau, avec le dossier des sauvegardes et la phrase secrète :</p>
						<pre className="bg-base-300 rounded-box p-3 text-sm overflow-x-auto">{'docker compose stop app\ndocker compose run --rm app home-hub restore\ndocker compose up -d'}</pre>
						<p>Garde aussi une copie du dossier ailleurs que sur ce serveur : un disque externe, un autre ordinateur.</p>
					</section>
				</>
			)}
			{dialog}
			<Modal open={!!phrase} onClose={() => setPhrase(null)} title="La phrase secrète">
				<div className="flex flex-col gap-4">
					<p>Note-la sur un papier, ou dans ton gestionnaire de mots de passe. <b>Sans elle, les sauvegardes sont perdues</b>, et personne ne peut la refaire.</p>
					<code className="rounded-box bg-base-200 p-4 text-center text-xl break-words select-all">{phrase}</code>
					<button className="btn" onClick={() => void navigator.clipboard.writeText(phrase!)}><Copy size={18} /> Copier</button>
					<button className="btn btn-primary btn-lg" onClick={() => setPhrase(null)}>C’est noté</button>
				</div>
			</Modal>
		</div>
	);
}

/** Nothing can be saved yet: what to change on the server. */
function Setup({ missing }: { missing: 'folder' | 'tool' }) {
	return (
		<section className="card paper">
			<div className="card-body gap-3">
				<Archive size={40} className="text-primary" />
				<h2 className="text-2xl font-bold">Il manque un endroit où sauvegarder</h2>
				{missing === 'folder' ? (
					<>
						<p>Dans <code>compose.yml</code>, ajoute cette ligne sous <code>volumes:</code> de l’appli, puis relance avec <code>docker compose up -d</code> :</p>
						<pre className="bg-base-300 rounded-box p-3 text-sm overflow-x-auto">- /mnt/mon-disque:/backups</pre>
						<p className="text-base-content/75">Un disque externe ou un dossier du réseau protège mieux que le disque du serveur. Il doit appartenir à l’utilisateur 10001 : <code>chown 10001 /mnt/mon-disque</code>.</p>
					</>
				) : (
					<p>L’outil de sauvegarde Plakar n’est pas installé ici. Il est fourni avec l’image Docker de l’appli ; sinon, suis <a className="link" href="https://www.plakar.io/docs/" target="_blank" rel="noreferrer">son installation</a>.</p>
				)}
			</div>
		</section>
	);
}
