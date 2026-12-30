import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ChevronDown, Plus, X } from 'lucide-react';
import { errorMessage } from '../lib/api';
import { initials } from '../lib/format';
import { useMembers } from '../lib/hooks';
import { Face, knownFace } from './Face';
import { Thing, type ThingName } from './Thing';

type AvatarProps = {
	name: string | null;
	color?: string | null;
	size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
	userId?: string | null;
	avatarAt?: string | null;
	/** Chosen drawing, shown before the photo. */
	face?: string | null;
};

export function Avatar(props: AvatarProps) {
	// Les listes métier n'embarquent pas la photo : une seule requête partagée résout les membres.
	if (props.userId && props.avatarAt === undefined) return <MemberAvatar {...props} />;
	return <AvatarView {...props} />;
}

function MemberAvatar(props: AvatarProps) {
	const members = useMembers();
	const member = members.data?.find((m) => m.id === props.userId);
	return <AvatarView {...props} avatarAt={member?.avatar_at ?? null} face={member?.face} />;
}

function AvatarView({ name, color, size = 'sm', userId, avatarAt, face }: AvatarProps) {
	const [failedSrc, setFailedSrc] = useState<string | null>(null);
	const src = userId && avatarAt ? `/api/users/${encodeURIComponent(userId)}/avatar?v=${encodeURIComponent(avatarAt)}` : null;
	const drawn = knownFace(face);
	const showPhoto = !drawn && src && failedSrc !== src;
	const cls = { xs: 'w-6 text-[0.6rem]', sm: 'w-8 text-xs', md: 'w-10 text-sm', lg: 'w-16 text-xl', xl: 'w-24 text-3xl' }[size];
	return (
		<div className={`avatar ${showPhoto || drawn ? '' : 'avatar-placeholder'} shrink-0`} title={name ?? undefined}>
			<div className={`${cls} aspect-square rounded-full text-white font-semibold`} style={{ backgroundColor: color ?? '#64748b' }}>
				{drawn ? <Face face={face} /> : showPhoto ? <img src={src} alt={name ?? ''} className="object-cover" onError={() => setFailedSrc(src)} /> : <span>{initials(name)}</span>}
			</div>
		</div>
	);
}

export function Modal({
	open,
	onClose,
	title,
	children,
	actions,
}: {
	open: boolean;
	onClose: () => void;
	title: ReactNode;
	children: ReactNode;
	actions?: ReactNode;
}) {
	useEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [open, onClose]);
	if (!open) return null;
	return (
		<div className="modal modal-open modal-bottom sm:modal-middle" role="dialog" aria-modal="true">
			<div className="modal-box max-h-[90dvh] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
				<div className="flex items-center justify-between mb-4 gap-2">
					<h3 className="flex items-center gap-2 text-2xl">{title}</h3>
					<button type="button" className="btn btn-circle btn-ghost" onClick={onClose} aria-label="Fermer">
						<X size={24} strokeWidth={2.6} />
					</button>
				</div>
				{children}
				{actions && <div className="modal-action">{actions}</div>}
			</div>
			<div className="modal-backdrop bg-black/40" onClick={onClose} />
		</div>
	);
}

export function Loading({ label }: { label?: string }) {
	return (
		<div className="flex items-center justify-center gap-3 py-12 text-base-content/70">
			<span className="loading loading-spinner" />
			{label}
		</div>
	);
}

export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
	return (
		<div role="alert" className="alert alert-error alert-soft">
			<AlertTriangle size={18} />
			<span>{errorMessage(error)}</span>
			{retry && (
				<button className="btn btn-sm" onClick={retry}>
					Réessayer
				</button>
			)}
		</div>
	);
}

export function Empty({ art, title, children }: { art: ThingName; title: string; children?: ReactNode }) {
	return (
		<div className="flex flex-col items-center text-center gap-2 py-8 px-6 text-base-content/70">
			<div className="empty-art"><Thing name={art} size={84} /></div>
			<p className="font-bold text-xl text-base-content">{title}</p>
			{children}
		</div>
	);
}

/** Where a page speaks: a place in the drawing of its room, provided by the layout. */
export const PageSay = createContext<HTMLElement | null>(null);

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
	const room = useContext(PageSay);
	const words = (
		<>
			<h1 className="text-3xl font-extrabold leading-none max-lg:sr-only">{title}</h1>
			{subtitle && <p className="say">{subtitle}</p>}
			{action}
		</>
	);
	return room ? createPortal(words, room) : <div className="flex flex-wrap items-center gap-3 mb-4">{words}</div>;
}

/** Heading of a group of cards. */
export function Heading({ art, children, side }: { art?: ThingName; children: ReactNode; side?: ReactNode }) {
	return (
		<div className="flex items-center gap-2 mb-2 min-h-9">
			{art && <Thing name={art} size={30} />}
			<h2 className="flex-1 min-w-0 text-xl leading-tight">{children}</h2>
			{side}
		</div>
	);
}

/** How many things are waiting, in a red dot. */
export const Count = ({ n, className = '' }: { n: number; className?: string }) => (
	<span className={`min-w-5.5 h-5.5 px-1.5 rounded-full bg-secondary text-secondary-content text-[0.8125rem] leading-none font-bold grid place-items-center ${className}`}>{n > 9 ? '9+' : n}</span>
);

/** Floating add button. Outside the page, which moves under the finger. */
export function Fab({ onClick, label, art }: { onClick: () => void; label: string; art?: ReactNode }) {
	return createPortal(
		<button className="btn btn-primary fab" onClick={onClick} aria-label={label} title={label}>
			{art ?? <Plus size={30} strokeWidth={3} />}
		</button>,
		document.body,
	);
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
	return (
		<fieldset className="fieldset">
			<legend className="fieldset-legend">{label}</legend>
			{children}
			{hint && <p className="label whitespace-normal">{hint}</p>}
		</fieldset>
	);
}

export function ColorPicker({ value, onChange, colors }: { value: string; onChange: (c: string) => void; colors: string[] }) {
	return (
		<div className="flex flex-wrap gap-2">
			{colors.map((c) => (
				<button
					key={c}
					type="button"
					className={`w-8 h-8 rounded-full border-2 transition ${value === c ? 'border-base-content scale-110' : c ? 'border-transparent' : 'border-base-300'} ${c ? '' : 'bg-base-100'}`}
					style={c ? { backgroundColor: c } : undefined}
					onClick={() => onChange(c)}
					aria-label={c || 'Sans couleur'}
				/>
			))}
		</div>
	);
}

/** Everything that isn't needed most of the time. Opens by itself when one of these fields is already filled in. */
export function More({ label = 'Plus d’options', open = false, children }: { label?: string; open?: boolean; children: ReactNode }) {
	const [initial] = useState(open);
	return (
		<details className="mt-3 border-t-2 border-dashed border-base-300" open={initial}>
			<summary className="flex min-h-12 cursor-pointer items-center gap-2 font-medium text-base-content/75 [&::-webkit-details-marker]:hidden">
				<ChevronDown size={18} className="shrink-0 transition [[open]>summary>&]:rotate-180" /> {label}
			</summary>
			<div className="flex flex-col gap-1 pb-2">{children}</div>
		</details>
	);
}

/** A question answered with one tap. */
export function Choice<T extends string>({ label, options, value, onChange, required }: { label: string; options: { value: T; label: string }[]; value: T | ''; onChange: (value: T) => void; required?: boolean }) {
	const name = useId();
	return (
		<fieldset className="fieldset">
			<legend className="fieldset-legend text-base">{label}</legend>
			<div className="flex flex-wrap gap-2">
				{options.map((o) => (
					<input key={o.value} type="radio" name={name} className="btn h-auto min-h-11 px-4 text-base font-medium checked:btn-primary" aria-label={o.label} checked={value === o.value} onChange={() => onChange(o.value)} required={required} />
				))}
			</div>
		</fieldset>
	);
}
