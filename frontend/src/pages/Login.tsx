import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fingerprint, KeyRound, Mail } from 'lucide-react';
import { iconOn } from '../home/look';
import { errorMessage, get, post } from '../lib/api';
import { iconUrl } from '../lib/appIcon';
import { syncBars } from '../lib/bars';
import { loginWithPasskey, passkeysSupported } from '../lib/passkey';

type Tab = 'email' | 'password';

export default function Login() {
	const qc = useQueryClient();
	useEffect(syncBars);
	const config = useQuery({
		queryKey: ['auth-config'],
		queryFn: () => get<{ app_name: string; email_login: boolean; email_delivery: boolean }>('/auth/config'),
	});
	const emailLogin = config.data?.email_login ?? false;
	const [tabChoice, setTab] = useState<Tab>('password');
	const tab: Tab = emailLogin ? tabChoice : 'password';
	const [email, setEmail] = useState(() => {
		try {
			return localStorage.getItem('last-login') ?? '';
		} catch {
			return '';
		}
	});
	const [password, setPassword] = useState('');
	const [code, setCode] = useState('');
	const [codeSent, setCodeSent] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const done = async () => {
		try {
			localStorage.setItem('last-login', email.trim());
		} catch {
			/* stockage indisponible */
		}
		await qc.invalidateQueries({ queryKey: ['me'] });
	};

	const run = async (fn: () => Promise<void>) => {
		setBusy(true);
		setError(null);
		try {
			await fn();
		} catch (e) {
			setError(errorMessage(e));
		} finally {
			setBusy(false);
		}
	};

	const passkey = () =>
		run(async () => {
			await loginWithPasskey();
			await qc.invalidateQueries({ queryKey: ['me'] });
		});

	const requestCode = (e?: FormEvent) => {
		e?.preventDefault();
		run(async () => {
			await post('/auth/email/request', { email });
			setCodeSent(true);
			setCode('');
		});
	};

	const verifyCode = (e: FormEvent) => {
		e.preventDefault();
		run(async () => {
			await post('/auth/email/verify', { email, code });
			await done();
		});
	};

	const loginPassword = (e: FormEvent) => {
		e.preventDefault();
		run(async () => {
			await post('/auth/password', { login: email, password });
			await done();
		});
	};

	const appName = config.data?.app_name ?? 'Maison';

	return (
		<div data-bar-top="" data-bar-bottom="" className="min-h-dvh bg-base-200 flex flex-col items-center justify-center p-4 pt-safe">
			<div className="w-full max-w-sm">
				<div className="text-center mb-8">
					<img src={iconUrl(iconOn(new Date()))} alt="" className="size-24 rounded-3xl mb-4 mx-auto" />
					<h1 className="text-3xl font-bold">{appName}</h1>
					<p className="text-base-content/60 mt-1">Entre, c’est ouvert</p>
				</div>

				<div className="card bg-base-100 shadow-xl">
					<div className="card-body gap-4">
						{passkeysSupported() && (
							<>
								<button className="btn btn-primary btn-lg w-full" onClick={passkey} disabled={busy}>
									<Fingerprint /> Utiliser mon empreinte
								</button>
								<div className="divider my-0 text-xs text-base-content/50">ou</div>
							</>
						)}

						{emailLogin && (
						<div role="tablist" className="tabs tabs-box tabs-sm grid grid-cols-2">
							<button role="tab" className={`tab gap-1 ${tab === 'email' ? 'tab-active' : ''}`} onClick={() => setTab('email')}>
								<Mail size={14} /> Code par e-mail
							</button>
							<button role="tab" className={`tab gap-1 ${tab === 'password' ? 'tab-active' : ''}`} onClick={() => setTab('password')}>
								<KeyRound size={14} /> Mot de passe
							</button>
						</div>
						)}

						{tab === 'email' && !codeSent && (
							<form onSubmit={requestCode} className="flex flex-col gap-3">
								<input
									type="email"
									className="input w-full"
									placeholder="ton@email.fr"
									autoComplete="email"
									value={email}
									onChange={(e) => setEmail(e.target.value)}
									required
								/>
								<button className="btn btn-neutral w-full" disabled={busy || !email}>
									{busy && <span className="loading loading-spinner loading-sm" />} Recevoir un code
								</button>
							</form>
						)}

						{tab === 'email' && codeSent && (
							<form onSubmit={verifyCode} className="flex flex-col gap-3">
								<p className="text-sm text-base-content/70">
									Si <b>{email}</b> fait partie de la maison, un code à 6 chiffres vient d'y être envoyé.
									{config.data && !config.data.email_delivery && (
										<span className="block mt-1 text-warning">
											(Envoi d'e-mails non configuré : le code est visible dans l'admin / les logs du serveur.)
										</span>
									)}
								</p>
								<input
									className="input input-lg w-full text-center tracking-[0.5em] font-mono"
									inputMode="numeric"
									autoComplete="one-time-code"
									maxLength={6}
									placeholder="••••••"
									value={code}
									onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
									autoFocus
									required
								/>
								<button className="btn btn-neutral w-full" disabled={busy || code.length !== 6}>
									{busy && <span className="loading loading-spinner loading-sm" />} Valider
								</button>
								<div className="flex justify-between text-sm">
									<button type="button" className="link link-hover" onClick={() => setCodeSent(false)}>
										Changer d'e-mail
									</button>
									<button type="button" className="link link-hover" onClick={() => requestCode()} disabled={busy}>
										Renvoyer le code
									</button>
								</div>
							</form>
						)}

						{tab === 'password' && (
							<form onSubmit={loginPassword} className="flex flex-col gap-3">
								<input
									className="input w-full"
									placeholder="Identifiant"
									autoComplete="username"
									autoCapitalize="none"
									autoCorrect="off"
									spellCheck={false}
									value={email}
									onChange={(e) => setEmail(e.target.value)}
									required
								/>
								<input
									type="password"
									className="input w-full"
									placeholder="Mot de passe"
									autoComplete="current-password"
									value={password}
									onChange={(e) => setPassword(e.target.value)}
									required
								/>
								<button className="btn btn-neutral w-full" disabled={busy}>
									{busy && <span className="loading loading-spinner loading-sm" />} Se connecter
								</button>
							</form>
						)}

						{error && (
							<div role="alert" className="alert alert-error alert-soft text-sm">
								{error}
							</div>
						)}
					</div>
				</div>
				<p className="text-center text-xs text-base-content/50 mt-6">
					Pas de compte ? Demande à l'admin de la maison de t'ajouter.
				</p>
			</div>
		</div>
	);
}
