import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { homeStyle } from '../home/styles';
import { useHome } from '../home/useHome';
import { put } from '../lib/api';
import { useAction, useMe } from '../lib/hooks';
import { syncBars } from '../lib/bars';
import { callNative, isAndroid, isNativeApp } from '../lib/native';
import { deviceName, passkeysSupported, registerPasskey } from '../lib/passkey';
import { enablePush } from '../lib/push';
import { usePushSubscription } from '../lib/usePushSubscription';
import { useAndroidApp } from '../components/AndroidApp';
import { IconChoice } from '../components/IconChoice';
import { MyFace } from '../components/MyFace';
import { ThemeChoice } from '../components/ThemeChoice';
import { Thing } from '../components/Thing';
import { Loading } from '../components/ui';

// Only admins need these, once.
const SetupMembers = lazy(() => import('./admin/Setup').then((m) => ({ default: m.SetupMembers })));
const SetupHouse = lazy(() => import('./admin/Setup').then((m) => ({ default: m.SetupHouse })));

const key = (userId: string) => `maison-welcome:${userId}`;
export function needsWelcome(userId: string): boolean {
	try {
		return !localStorage.getItem(key(userId));
	} catch {
		return false;
	}
}

type Step = 'app' | 'members' | 'house' | 'push' | 'updates' | 'finger' | 'face' | 'taste' | 'end';

/** First launch on a phone: one question per screen, and only the ones that still need an answer. */
export default function Welcome({ onDone }: { onDone: () => void }) {
	const me = useMe().data!;
	const push = usePushSubscription(me.id);
	const android = useAndroidApp();
	const update = useQuery({ queryKey: ['native-update'], queryFn: () => callNative<{ needsPermission: boolean }>('update.status'), enabled: isNativeApp, retry: false, refetchOnWindowFocus: 'always' });
	const finger = useQuery({ queryKey: ['finger'], queryFn: async () => passkeysSupported() && !!(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.()), staleTime: Infinity, retry: false });
	const [steps, setSteps] = useState<Step[] | null>(null);
	const [at, setAt] = useState(0);

	const ready = !push.isLoading && !android.isLoading && !update.isLoading && !finger.isLoading;
	useEffect(() => {
		if (!ready || steps) return;
		const admin = me.role === 'admin' && !me.house.ready;
		const todo: (Step | false | undefined)[] = [
			isAndroid() && !isNativeApp && !!android.data && 'app',
			admin && 'members',
			admin && 'house',
			push.data?.supported && !push.data.enabled && push.data.permission !== 'denied' && 'push',
			update.data?.needsPermission && 'updates',
			finger.data && me.passkeys === 0 && 'finger',
			!me.face && !me.avatar_at && 'face',
			'taste',
			'end',
		];
		setSteps(todo.filter((s): s is Step => !!s));
	}, [ready, steps, me, android.data, push.data, update.data, finger.data]);

	const step = steps?.[at];
	const next = () => { window.scrollTo(0, 0); setAt((i) => i + 1); };
	const houseReady = useAction(() => put('/admin/settings', { house_ready: true }), { invalidate: [['me']], onSuccess: next });
	const allow = useAction(() => enablePush(me.id), { invalidate: [['push']], onSuccess: next });
	const addFinger = useAction(() => registerPasskey(deviceName()), { invalidate: [['me'], ['passkeys']], onSuccess: next });
	// Back from the settings of the phone with the permission: go on alone.
	useEffect(() => {
		if (step === 'updates' && update.data && !update.data.needsPermission) next();
	}, [step, update.data]);
	const finish = () => {
		try {
			localStorage.setItem(key(me.id), '1');
		} catch {
			/* Private browsing: it will simply show again. */
		}
		onDone();
	};

	if (!step) return <Loading />;
	const frame = { count: steps!.length, at };
	return (
		<Suspense fallback={<Loading />}>
			{step === 'app' && <Screen {...frame} art={<Thing name="house" size={104} />} title="Prends la vraie appli" text="Elle te prévient même téléphone en veille et se met à jour toute seule. Une fois téléchargée, ouvre maison.apk et connecte-toi."
				yes={<a href="/app/maison.apk" download className="btn btn-primary btn-xl">Télécharger l’appli</a>} no="Rester sur le site" onNo={next} />}
			{step === 'members' && <Screen {...frame} title="Qui habite ici ?" text="Ajoute chaque personne avec son premier mot de passe. Tu pourras le faire plus tard dans les réglages." yes={<button className="btn btn-primary btn-xl" onClick={next}>Continuer</button>}><SetupMembers /></Screen>}
			{step === 'house' && <Screen {...frame} wide title="Construis ta maison" text="Garde seulement ce qui vous sert. Tout le monde aura la même." yes={<button className="btn btn-primary btn-xl" disabled={houseReady.isPending} onClick={() => houseReady.mutate()}>C’est notre maison</button>}><SetupHouse /></Screen>}
			{step === 'push' && <Screen {...frame} art={<Thing name="mailbox" size={104} />} title="On te prévient ?" text="Seulement quand quelque chose t’attend : ta voiture, ton tour de poubelles, un message au salon." yes={<button className="btn btn-primary btn-xl" disabled={allow.isPending} onClick={() => allow.mutate()}>Oui, préviens-moi</button>} no="Pas maintenant" onNo={next} />}
			{step === 'updates' && <Screen {...frame} art={<Thing name="gear" size={104} />} title="Toujours à jour" text="Dans l’écran qui s’ouvre, active l’autorisation pour Maison, puis reviens ici. L’appli se mettra à jour toute seule." yes={<button className="btn btn-primary btn-xl" onClick={() => void callNative('update.allow')}>Autoriser</button>} no="Pas maintenant" onNo={next} />}
			{step === 'finger' && <Screen {...frame} art={<Thing name="key" size={104} />} title="Ton doigt fait la clé" text="La prochaine fois, ton empreinte ou le code du téléphone suffira pour entrer." yes={<button className="btn btn-primary btn-xl" disabled={addFinger.isPending} onClick={() => addFinger.mutate()}>Utiliser mon empreinte</button>} no="Pas maintenant" onNo={next} />}
			{step === 'face' && <Screen {...frame} title="Choisis ta tête" text="C’est elle que les autres verront. Tu pourras en changer quand tu veux." yes={<button className="btn btn-primary btn-xl" onClick={next}>{me.face || me.avatar_at ? 'Continuer' : 'Garder mon initiale'}</button>}><MyFace /></Screen>}
			{step === 'taste' && <Screen {...frame} title="À ton goût" text="Rien d’obligatoire : sans choix, tu gardes ceux de la maison." yes={<button className="btn btn-primary btn-xl" onClick={next}>Continuer</button>}><ThemeChoice /><IconChoice /></Screen>}
			{step === 'end' && <End {...frame} onEnter={finish} />}
		</Suspense>
	);
}

function Dots({ count, at }: { count: number; at: number }) {
	return <div className="flex justify-center gap-2" role="img" aria-label={`Étape ${at + 1} sur ${count}`}>{Array.from({ length: count }, (_, i) => <i key={i} className={`h-2 rounded-full transition-all ${i === at ? 'w-6 bg-primary' : 'w-2 bg-base-content/20'}`} />)}</div>;
}

function Screen({ count, at, art, title, text, children, yes, no, onNo, wide = false }: { count: number; at: number; art?: ReactNode; title: string; text: string; children?: ReactNode; yes: ReactNode; no?: string; onNo?: () => void; wide?: boolean }) {
	useEffect(syncBars);
	return (
		<div data-bar-top="" data-bar-bottom="" className="min-h-dvh bg-base-200 flex flex-col">
			<div className={`flex-1 flex flex-col w-full mx-auto px-5 pt-[calc(2rem+env(safe-area-inset-top))] ${wide ? 'max-w-4xl' : 'max-w-md'} ${children ? '' : 'justify-center text-center items-center'}`}>
				{art && <div className="size-44 rounded-full bg-[#f6e3c5] grid place-items-center mb-8 empty-art" aria-hidden="true">{art}</div>}
				<h1 className="text-4xl font-bold">{title}</h1>
				<p className="text-lg text-base-content/75 mt-2 mb-5">{text}</p>
				{children}
			</div>
			<div className="sticky bottom-0 bg-base-200 w-full max-w-md mx-auto px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] flex flex-col gap-3">
				<Dots count={count} at={at} />
				{yes}
				{no && <button className="btn btn-ghost btn-lg" onClick={onNo}>{no}</button>}
			</div>
		</div>
	);
}

/** The house itself, so that the next screen is already familiar. */
function End({ count, at, onEnter }: { count: number; at: number; onEnter: () => void }) {
	const me = useMe().data!;
	const { model } = useHome();
	const { View } = homeStyle(me.house.style);
	useEffect(syncBars);
	return (
		<div data-bar-bottom="" className="h-dvh flex flex-col bg-base-200">
			<div className="flex-1 min-h-0" aria-hidden="true" inert><View {...model} onOpen={() => {}} /></div>
			<div className="w-full max-w-md mx-auto px-5 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] flex flex-col gap-3">
				<div className="text-center">
					<h1 className="text-4xl font-bold">C’est chez toi</h1>
					<p className="text-lg text-base-content/75 mt-1">Touche une pièce pour y entrer. Ce qui t’attend est dans la boîte aux lettres.</p>
				</div>
				<Dots count={count} at={at} />
				<button className="btn btn-primary btn-xl" onClick={onEnter}>Entrer</button>
			</div>
		</div>
	);
}
