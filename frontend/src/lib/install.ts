import { useEffect, useState } from 'react';

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

// Chrome Android déclenche cet événement quand l'appli peut être installée sur l'écran d'accueil.
window.addEventListener('beforeinstallprompt', (e) => {
	e.preventDefault();
	deferred = e as InstallPromptEvent;
	listeners.forEach((l) => l());
});
window.addEventListener('appinstalled', () => {
	deferred = null;
	listeners.forEach((l) => l());
});

export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches;

export function useInstallPrompt() {
	const [, force] = useState(0);
	useEffect(() => {
		const l = () => force((n) => n + 1);
		listeners.add(l);
		return () => void listeners.delete(l);
	}, []);
	return {
		canInstall: !!deferred && !isStandalone(),
		install: async () => {
			if (!deferred) return;
			await deferred.prompt();
			await deferred.userChoice;
			deferred = null;
			listeners.forEach((l) => l());
		},
	};
}
