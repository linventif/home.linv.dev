import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

interface Question {
	/** The question, then an optional explanation after the first « ? ». */
	text: string;
	yes: string;
	no: string;
	onYes: () => void;
	/** Nothing is lost: no red button. */
	calm?: boolean;
}
type Ask = (text: string, onYes: () => void, labels?: { yes?: string; no?: string; calm?: boolean }) => void;

const ConfirmCtx = createContext<Ask>(() => {});
/** Asks before an action that can't be undone or that affects someone else. */
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
	const [question, setQuestion] = useState<Question | null>(null);
	const no = useRef<HTMLButtonElement>(null);
	const ask = useCallback<Ask>((text, onYes, labels) => {
		// « Supprimer cette note ? » is answered by « Oui, supprimer ».
		const verb = text.split(' ')[0]!.toLocaleLowerCase('fr-FR');
		setQuestion({ text, onYes, yes: labels?.yes ?? `Oui, ${verb}`, no: labels?.no ?? 'Non', calm: labels?.calm });
	}, []);
	const close = () => setQuestion(null);
	useEffect(() => {
		if (!question) return;
		const before = document.activeElement as HTMLElement | null;
		no.current?.focus();
		// Captured first: Escape answers the question without closing the form behind it.
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			e.stopImmediatePropagation();
			close();
		};
		window.addEventListener('keydown', onKey, true);
		return () => {
			window.removeEventListener('keydown', onKey, true);
			before?.focus?.();
		};
	}, [question]);
	const end = question ? question.text.indexOf('?') + 1 || question.text.length : 0;
	return (
		<ConfirmCtx.Provider value={ask}>
			{children}
			{question && (
				<div className="modal modal-open modal-bottom sm:modal-middle z-[1001]" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
					<div className="modal-box pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
						<h3 id="confirm-title" className="font-bold text-xl leading-snug break-words">{question.text.slice(0, end)}</h3>
						{question.text.slice(end).trim() && <p className="mt-2 text-base-content/75 whitespace-pre-wrap break-words">{question.text.slice(end).trim()}</p>}
						<div className="flex flex-col gap-2 mt-6">
							<button type="button" className={`btn ${question.calm ? 'btn-primary' : 'btn-error'} btn-lg h-auto min-h-12 py-3`} onClick={() => { close(); question.onYes(); }}>{question.yes}</button>
							<button ref={no} type="button" className="btn btn-lg h-auto min-h-12 py-3" onClick={close}>{question.no}</button>
						</div>
					</div>
					<div className="modal-backdrop bg-black/40" onClick={close} />
				</div>
			)}
		</ConfirmCtx.Provider>
	);
}
