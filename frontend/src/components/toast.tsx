import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

type Kind = 'success' | 'error' | 'info';
type Toast = { id: number; kind: Kind; message: string };

const ToastCtx = createContext<(message: string, kind?: Kind) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
	const [toasts, setToasts] = useState<Toast[]>([]);
	const push = useCallback((message: string, kind: Kind = 'success') => {
		const id = Date.now() + Math.random();
		setToasts((t) => [...t.slice(-2), { id, kind, message }]);
		setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 5000 : 2500);
	}, []);
	const cls: Record<Kind, string> = { success: 'alert-success', error: 'alert-error', info: 'alert-info' };
	return (
		<ToastCtx.Provider value={push}>
			{children}
			<div className="toast toast-top toast-center z-[1000] pt-safe w-full max-w-md">
				{toasts.map((t) => (
					<div key={t.id} className={`alert ${cls[t.kind]} shadow-lg`}>
						<span>{t.message}</span>
					</div>
				))}
			</div>
		</ToastCtx.Provider>
	);
}

export const useToast = () => useContext(ToastCtx);
