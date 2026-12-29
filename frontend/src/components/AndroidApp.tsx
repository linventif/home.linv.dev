import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, RefreshCw, Smartphone } from 'lucide-react';
import { callNative, isAndroid, isNativeApp } from '../lib/native';
import { isStandalone } from '../lib/install';

const SNOOZE_KEY = 'home-android-app-snoozed';

/** Version de l'APK servi par le hub, `null` s'il n'en publie pas (il répond alors par la page d'accueil). */
export function useAndroidApp() {
	return useQuery({
		queryKey: ['android-app'],
		queryFn: async () => {
			const res = await fetch('/app/version.json');
			if (!res.ok || !res.headers.get('content-type')?.startsWith('application/json')) return null;
			return (await res.json()) as { versionCode: number; versionName: string };
		},
		enabled: isAndroid() && !isNativeApp,
		staleTime: Infinity,
		retry: false,
	});
}

export function AndroidApp({ dismissible }: { dismissible: boolean }) {
	const [hidden, setHidden] = useState(() => dismissible && sessionStorage.getItem(SNOOZE_KEY) === '1');
	const [started, setStarted] = useState(false);
	if (hidden) return null;
	return (
		<section className="card bg-base-100 border border-primary/30" aria-label="Appli Android">
			<div className="card-body p-4 gap-3">
				<h2 className="font-semibold flex items-center gap-2"><Smartphone size={18} className="text-primary shrink-0" /> Maison a sa vraie appli Android</h2>
				{started ? (
					<ol className="list-decimal pl-5 text-sm space-y-1">
						<li>Ouvre <b>maison.apk</b> depuis la notification de téléchargement.</li>
						<li>Si le téléphone le demande, autorise l’installation depuis ton navigateur.</li>
						<li>Connecte-toi dans l’appli et accepte les notifications.</li>
						{isStandalone() && <li>Désinstalle cette ancienne version, sinon tu recevras tout en double.</li>}
					</ol>
				) : (
					<p className="text-sm text-base-content/70">Les notifications arrivent même téléphone en veille, et l’appli se met à jour toute seule.</p>
				)}
				<div className="flex flex-wrap gap-2">
					<a href="/app/maison.apk" download className="btn btn-primary btn-sm" onClick={() => setStarted(true)}>
						<Download size={16} /> Télécharger l’appli
					</a>
					{dismissible && (
						<button className="btn btn-ghost btn-sm" onClick={() => { sessionStorage.setItem(SNOOZE_KEY, '1'); setHidden(true); }}>Plus tard</button>
					)}
				</div>
			</div>
		</section>
	);
}

/** Dans l'appli : Android ne la laisse se mettre à jour seule qu'après cet accord, demandé une seule fois. */
export function AutoUpdatePermission() {
	const status = useQuery({
		queryKey: ['native-update'],
		queryFn: () => callNative<{ needsPermission: boolean }>('update.status'),
		staleTime: 0,
		refetchOnWindowFocus: 'always',
		retry: false,
	});
	if (!status.data?.needsPermission) return null;
	return (
		<section className="card bg-base-100 border border-primary/30" aria-label="Mises à jour automatiques">
			<div className="card-body p-4 gap-3">
				<h2 className="font-semibold flex items-center gap-2"><RefreshCw size={18} className="text-primary shrink-0" /> Mises à jour automatiques</h2>
				<p className="text-sm text-base-content/70">Active l’autorisation pour Maison dans l’écran qui s’ouvre. L’appli se mettra ensuite à jour toute seule, sans rien te demander.</p>
				<button className="btn btn-primary btn-sm self-start" onClick={() => void callNative('update.allow')}>Autoriser</button>
			</div>
		</section>
	);
}
