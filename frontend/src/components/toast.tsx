import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { Check, Info, X } from 'lucide-react';

type Kind = 'success' | 'error' | 'info';
type Toast = { id: number; kind: Kind; message: string; undo?: () => void };
type Push = (message: string, kind?: Kind, undo?: () => void) => void;

const ToastCtx = createContext<Push>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
	const [toasts, setToasts] = useState<Toast[]>([]);
	const drop = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));
	/** `undo` : pour les petits gestes, un bouton « Annuler » remplace la confirmation. */
	const push = useCallback<Push>((message, kind = 'success', undo) => {
		const id = Date.now() + Math.random();
		setToasts((t) => [...t.slice(-2), { id, kind, message, undo }]);
		setTimeout(() => drop(id), undo ? 6000 : kind === 'error' ? 5000 : 2500);
	}, []);
	const cls: Record<Kind, string> = { success: 'alert-success', error: 'alert-error', info: 'alert-info' };
	const marks = { success: Check, error: X, info: Info };
	return (
		<ToastCtx.Provider value={push}>
			{children}
			<div className="toast toast-top toast-center z-[1000] pt-safe w-full max-w-md" role="status">
				{toasts.map((t) => {
					const Mark = marks[t.kind];
					return (
					<div key={t.id} className={`alert ${cls[t.kind]}`}>
						<span className="mark"><Mark size={20} strokeWidth={3.5} /></span>
						<span className="min-w-0">{t.message}</span>
						{t.undo && <button className="btn btn-sm btn-primary" onClick={() => { drop(t.id); t.undo!(); }}>Annuler</button>}
					</div>
					);
				})}
			</div>
		</ToastCtx.Provider>
	);
}

export const useToast = () => useContext(ToastCtx);
