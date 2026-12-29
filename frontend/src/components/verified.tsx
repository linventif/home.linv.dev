import { useState } from 'react';
import { ApiError, post } from '../lib/api';
import { useMe } from '../lib/hooks';
import { verifyWithPasskey } from '../lib/passkey';
import { Modal } from './ui';

export type WithVerify = <T>(fn: () => Promise<T>) => Promise<T>;

/**
 * Runs a sensitive request. When the server wants to be sure of who is there, asks for the fingerprint, or for
 * the password without one, then tries again. Place `dialog` anywhere in the page.
 */
export function useVerified(): { verified: WithVerify; dialog: React.ReactNode } {
	const me = useMe().data!;
	const [answer, setAnswer] = useState<((password: string | null) => void) | null>(null);
	const verified: WithVerify = async (fn) => {
		try {
			return await fn();
		} catch (e) {
			if (!(e instanceof ApiError) || e.code !== 'verify_required') throw e;
			if (me.passkeys > 0) {
				await verifyWithPasskey();
			} else {
				const password = await new Promise<string | null>((resolve) => setAnswer(() => resolve));
				if (!password) throw new Error('Vérification annulée');
				await post('/auth/verify/password', { password });
			}
			return await fn();
		}
	};
	const done = (password: string | null) => {
		answer?.(password);
		setAnswer(null);
	};
	return { verified, dialog: answer && <PasswordPrompt onDone={done} /> };
}

function PasswordPrompt({ onDone }: { onDone: (v: string | null) => void }) {
	const [pw, setPw] = useState('');
	return (
		<Modal open onClose={() => onDone(null)} title="C’est bien toi ?">
			<form
				className="flex flex-col gap-3"
				onSubmit={(e) => {
					e.preventDefault();
					onDone(pw);
				}}
			>
				<p className="text-base-content/70">Tape ton mot de passe. Pour utiliser ton empreinte à la place, active-la dans ton compte.</p>
				<input type="password" className="input w-full" autoComplete="current-password" aria-label="Mot de passe" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus required />
				<button className="btn btn-primary btn-lg">Confirmer</button>
			</form>
		</Modal>
	);
}
