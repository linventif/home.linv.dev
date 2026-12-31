import { useState, type FormEvent, type ReactNode } from 'react';
import { sayError } from '../lib/words';
import { Porch } from './Porch';

export function Doorstep({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
	return (
		<Porch>
			<div className="paper">
				<div className="card-body gap-4">
					<div className="text-center">
						<h1 className="text-4xl leading-none text-balance">{title}</h1>
						{text && <p className="text-lg text-base-content/75 mt-2">{text}</p>}
					</div>
					{children}
				</div>
			</div>
		</Porch>
	);
}

export function useAttempt() {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const attempt = async (work: () => Promise<void>) => {
		setBusy(true);
		setError(null);
		try {
			await work();
		} catch (e) {
			setError(sayError(e));
		} finally {
			setBusy(false);
		}
	};
	const onSubmit = (work: () => Promise<void>) => (e: FormEvent) => {
		e.preventDefault();
		void attempt(work);
	};
	return { busy, attempt, onSubmit, problem: error && <div role="alert" className="alert alert-error alert-soft">{error}</div> };
}

export function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
	return (
		<button className="btn btn-primary btn-lg w-full" disabled={busy}>
			{busy && <span className="loading loading-spinner loading-sm" />} {children}
		</button>
	);
}
