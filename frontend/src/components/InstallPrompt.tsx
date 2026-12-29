import { useEffect, useState } from 'react';
import { Check, Download, Smartphone } from 'lucide-react';
import { errorMessage } from '../lib/api';
import { useInstallPrompt } from '../lib/install';
import { isAndroid, isNativeApp } from '../lib/native';
import { AndroidApp, AutoUpdatePermission, useAndroidApp } from './AndroidApp';
import { Modal } from './ui';

const SNOOZE_KEY = 'home-install-prompt-snoozed:v1';

function snoozed(): boolean {
	try { return sessionStorage.getItem(SNOOZE_KEY) === '1'; } catch { return false; }
}

function snooze() {
	try { sessionStorage.setItem(SNOOZE_KEY, '1'); } catch { /* La fermeture reste valable dans cette vue. */ }
}

/** Propose l'appli Android si le hub en publie une, sinon d'ajouter le site à l'écran d'accueil. */
export function InstallPrompt({ autoOpen = false }: { autoOpen?: boolean }) {
	const android = useAndroidApp();
	if (isNativeApp) return <AutoUpdatePermission />;
	if (android.isLoading) return null;
	if (isAndroid() && android.data) return <AndroidApp dismissible={autoOpen} />;
	return <HomeScreenPrompt autoOpen={autoOpen} />;
}

function HomeScreenPrompt({ autoOpen }: { autoOpen: boolean }) {
	const { canInstall, install, isInstalled, isChecking, checkInstalled, installationPending } = useInstallPrompt();
	const [open, setOpen] = useState(false);
	const [autoOpened, setAutoOpened] = useState(false);
	const [checkedOnce, setCheckedOnce] = useState(!isChecking);
	const [installing, setInstalling] = useState(false);
	const [verifying, setVerifying] = useState(false);
	const [message, setMessage] = useState('');
	const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	const busy = installing || verifying || isChecking;

	useEffect(() => { if (!isChecking) setCheckedOnce(true); }, [isChecking]);
	useEffect(() => { if (isInstalled) setOpen(false); }, [isInstalled]);
	useEffect(() => {
		if (installationPending && !installing) {
			snooze();
			setOpen(false);
		}
	}, [installationPending, installing]);
	useEffect(() => {
		if (!autoOpen || autoOpened || !checkedOnce || isChecking || isInstalled || installationPending || snoozed()) return;
		if (document.querySelector('[aria-modal="true"]')) return;
		setAutoOpened(true);
		setOpen(true);
	}, [autoOpen, autoOpened, checkedOnce, isChecking, isInstalled, installationPending]);

	const close = () => {
		snooze();
		setOpen(false);
	};
	const startInstall = async () => {
		setInstalling(true);
		setMessage('');
		try {
			const outcome = await install();
			if (outcome === 'accepted' || outcome === 'dismissed') close();
			else setMessage('Utilise le menu de ton navigateur pour ajouter Maison à ton écran d’accueil.');
		} catch (error) {
			setMessage(errorMessage(error));
		} finally {
			setInstalling(false);
		}
	};
	const verify = async () => {
		setVerifying(true);
		setMessage('');
		try {
			if (await checkInstalled()) close();
			else setMessage('Installation pas encore confirmée. Ouvre Maison depuis l’icône ajoutée sur ton écran d’accueil pour la confirmer.');
		} catch {
			setMessage('Ouvre Maison depuis sa nouvelle icône pour confirmer l’installation.');
		} finally {
			setVerifying(false);
		}
	};

	if (isInstalled || !checkedOnce) return null;
	return (
		<>
			<section className="card bg-base-100 border border-primary/30" aria-label="Installation de Maison">
				<div className="card-body p-4 gap-3">
					<h2 className="font-semibold flex items-center gap-2"><Smartphone size={18} className="text-primary shrink-0" /> Maison sur ton écran d’accueil</h2>
					<p className="text-sm text-base-content/70">
						{installationPending ? 'Installation demandée. Termine-la, puis ouvre Maison depuis sa nouvelle icône.' : 'Ajoute l’icône de Maison pour ouvrir l’appli directement, comme les autres applications.'}
					</p>
					<button className="btn btn-primary btn-sm self-start" onClick={() => { setMessage(''); setOpen(true); }} disabled={busy}>
						<Download size={16} /> Installer Maison
					</button>
				</div>
			</section>
			<Modal open={open} onClose={close} title="Installer Maison">
				<div className="flex flex-col gap-4">
					<div className="flex items-center gap-3 rounded-box bg-primary/10 p-4">
						<Smartphone size={32} className="text-primary shrink-0" />
						<p className="text-sm">Retrouve Maison sur ton écran d’accueil et ouvre-la en un geste.</p>
					</div>
					<ol className="list-decimal pl-5 text-sm space-y-2">
						<li>{ios ? 'Dans Safari, touche Partager, puis « Sur l’écran d’accueil ».' : canInstall ? 'Appuie sur « Installer l’application », puis confirme dans la fenêtre du navigateur.' : 'Dans le menu du navigateur, choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».'}</li>
						<li>Ouvre Maison depuis la nouvelle icône pour confirmer que l’installation est terminée.</li>
					</ol>
					{message && <p role="status" className="text-sm text-warning">{message}</p>}
					<div className="flex flex-wrap gap-2">
						{canInstall && <button className="btn btn-primary" onClick={() => { void startInstall(); }} disabled={busy}><Download size={16} /> Installer l’application</button>}
						<button className="btn btn-success btn-soft" onClick={() => { void verify(); }} disabled={busy}>
							{verifying ? <span className="loading loading-spinner loading-sm" /> : <Check size={16} />} C’est fait
						</button>
						<button className="btn btn-ghost" onClick={close}>Plus tard</button>
					</div>
				</div>
			</Modal>
		</>
	);
}
