import { useSyncExternalStore } from 'react';

type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
type RelatedApp = { platform: string; url?: string; id?: string };
type InstallNavigator = Navigator & { standalone?: boolean; getInstalledRelatedApps?: () => Promise<RelatedApp[]> };
type InstallState = { canInstall: boolean; isInstalled: boolean; isChecking: boolean; installationPending: boolean };

// Une acceptation de la boîte de dialogue n'est pas une preuve d'installation terminée.
const PROOF_KEY = 'home-pwa-installed:v1';
const listeners = new Set<() => void>();
let deferred: InstallPromptEvent | null = null;
let proofRevision = 0;
let checking: Promise<boolean> | null = null;
let prompting: Promise<InstallOutcome> | null = null;

function storedProof(): boolean | null {
	try { return localStorage.getItem(PROOF_KEY) === '1'; } catch { return null; }
}

export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as InstallNavigator).standalone === true;

let confirmed = storedProof() === true || isStandalone();
let state: InstallState = { canInstall: false, isInstalled: confirmed, isChecking: true, installationPending: false };

function update(changes: Partial<InstallState> = {}) {
	const next = { ...state, ...changes };
	next.canInstall = !!deferred && !next.isInstalled && !next.installationPending;
	if (next.canInstall === state.canInstall && next.isInstalled === state.isInstalled
		&& next.isChecking === state.isChecking && next.installationPending === state.installationPending) return;
	state = next;
	listeners.forEach((listener) => listener());
}

function remember(installed: boolean) {
	confirmed = installed;
	try {
		if (installed) localStorage.setItem(PROOF_KEY, '1');
		else localStorage.removeItem(PROOF_KEY);
	} catch { /* L'état de cette fenêtre reste utilisable quand le stockage est bloqué. */ }
	if (installed) deferred = null;
	update({ isInstalled: installed, ...(installed ? { installationPending: false } : {}) });
}

function isThisApp(app: RelatedApp): boolean {
	if (app.platform !== 'webapp') return false;
	const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href;
	try {
		if (app.url && manifest) return new URL(app.url, location.href).href === new URL(manifest, location.href).href;
		return !app.url && !!app.id && new URL(app.id, location.href).href === new URL('/', location.origin).href;
	} catch { return false; }
}

/** Une API absente, refusée ou silencieuse n'invalide pas une preuve déjà obtenue sur cet appareil. */
async function relatedAppInstalled(): Promise<boolean> {
	const nav = navigator as InstallNavigator;
	if (!nav.getInstalledRelatedApps) return false;
	let timeout: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			nav.getInstalledRelatedApps().then((apps) => apps.some(isThisApp)),
			new Promise<boolean>((resolve) => { timeout = setTimeout(() => resolve(false), 1500); }),
		]);
	} catch { return false; }
	finally { clearTimeout(timeout); }
}

/** Revérifie les preuves ; cette fonction ne traite jamais un clic de confirmation comme une installation. */
function checkInstalled(): Promise<boolean> {
	if (isStandalone()) {
		remember(true);
		update({ isChecking: false });
		return Promise.resolve(true);
	}
	if (checking) return checking;
	update({ isChecking: true });
	const revision = proofRevision;
	checking = (async () => {
		if (storedProof() === true) remember(true);
		const related = await relatedAppInstalled();
		if (isStandalone() || (related && revision === proofRevision)) remember(true);
		update({ isInstalled: confirmed, isChecking: false });
		return state.isInstalled;
	})().finally(() => { checking = null; });
	return checking;
}

function install(): Promise<InstallOutcome> {
	if (prompting) return prompting;
	const event = deferred;
	if (!event || state.isInstalled || isStandalone()) return Promise.resolve('unavailable');
	deferred = null;
	update({ installationPending: true });
	prompting = (async (): Promise<InstallOutcome> => {
		try {
			// Appel immédiat, pendant le geste utilisateur : aucun await ne doit précéder prompt().
			await event.prompt();
			const { outcome } = await event.userChoice;
			if (outcome !== 'accepted') {
				update({ installationPending: false });
				return 'dismissed';
			}
			update({ installationPending: !state.isInstalled });
			void checkInstalled();
			return 'accepted';
		} catch {
			update({ installationPending: false });
			return 'unavailable';
		}
	})().finally(() => { prompting = null; });
	return prompting;
}

window.addEventListener('beforeinstallprompt', (event) => {
	event.preventDefault();
	proofRevision++;
	// Le navigateur repropose l'installation après une désinstallation : sa nouvelle preuve prime.
	if (!isStandalone()) remember(false);
	deferred = event as InstallPromptEvent;
	update({ installationPending: false });
});

window.addEventListener('appinstalled', () => {
	deferred = null;
	// Android peut émettre cet événement avant la fin de création du WebAPK.
	update({ installationPending: !state.isInstalled });
	void checkInstalled();
});

window.addEventListener('storage', (event) => {
	if (event.key !== PROOF_KEY && event.key !== null) return;
	proofRevision++;
	confirmed = isStandalone() || (event.key === PROOF_KEY && event.newValue === '1');
	if (confirmed) deferred = null;
	update({ isInstalled: confirmed, ...(confirmed ? { installationPending: false } : {}) });
	void checkInstalled();
});

window.addEventListener('focus', () => { void checkInstalled(); });
document.addEventListener('visibilitychange', () => {
	if (document.visibilityState === 'visible') void checkInstalled();
});
const standaloneDisplay = window.matchMedia('(display-mode: standalone)');
const displayChanged = () => { void checkInstalled(); };
if (standaloneDisplay.addEventListener) standaloneDisplay.addEventListener('change', displayChanged);
else standaloneDisplay.addListener?.(displayChanged);
void checkInstalled();

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => state;

export function useInstallPrompt() {
	return { ...useSyncExternalStore(subscribe, snapshot), install, checkInstalled };
}
