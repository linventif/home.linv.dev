import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, Plus, X } from 'lucide-react';
import { errorMessage } from '../lib/api';
import { initials } from '../lib/format';
import { useMembers } from '../lib/hooks';

type AvatarProps = {
	name: string | null;
	color?: string | null;
	size?: 'xs' | 'sm' | 'md' | 'lg';
	userId?: string | null;
	avatarAt?: string | null;
};

export function Avatar(props: AvatarProps) {
	// Les listes métier n'embarquent pas la photo : une seule requête partagée résout les membres.
	if (props.userId && props.avatarAt === undefined) return <MemberAvatar {...props} />;
	return <AvatarView {...props} />;
}

function MemberAvatar(props: AvatarProps) {
	const members = useMembers();
	const member = members.data?.find((m) => m.id === props.userId);
	return <AvatarView {...props} avatarAt={member?.avatar_at ?? null} />;
}

function AvatarView({ name, color, size = 'sm', userId, avatarAt }: AvatarProps) {
	const [failedSrc, setFailedSrc] = useState<string | null>(null);
	const src = userId && avatarAt ? `/api/users/${encodeURIComponent(userId)}/avatar?v=${encodeURIComponent(avatarAt)}` : null;
	const showPhoto = src && failedSrc !== src;
	const cls = { xs: 'w-6 text-[0.6rem]', sm: 'w-8 text-xs', md: 'w-10 text-sm', lg: 'w-16 text-xl' }[size];
	return (
		<div className={`avatar ${showPhoto ? '' : 'avatar-placeholder'} shrink-0`} title={name ?? undefined}>
			<div className={`${cls} aspect-square rounded-full text-white font-semibold`} style={{ backgroundColor: color ?? '#64748b' }}>
				{showPhoto ? <img src={src} alt={name ?? ''} className="object-cover" onError={() => setFailedSrc(src)} /> : <span>{initials(name)}</span>}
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
					<h3 className="font-bold text-lg">{title}</h3>
					<button type="button" className="btn btn-sm btn-circle btn-ghost" onClick={onClose} aria-label="Fermer">
						<X size={18} />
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
		<div className="flex items-center justify-center gap-3 py-12 text-base-content/60">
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

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
	return (
		<div className="flex flex-col items-center text-center gap-2 py-10 px-6 text-base-content/60">
			<div className="text-4xl">{icon}</div>
			<p className="font-medium text-base-content/80">{title}</p>
			{children}
		</div>
	);
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
	return (
		<div className="flex items-end justify-between gap-3 mb-4">
			<div className="min-w-0">
				<h1 className="text-2xl font-bold tracking-tight">{title}</h1>
				{subtitle && <p className="text-sm text-base-content/60 mt-0.5">{subtitle}</p>}
			</div>
			{action}
		</div>
	);
}

/** Bouton flottant d'ajout, au-dessus de la barre de navigation mobile. */
export function Fab({ onClick, label }: { onClick: () => void; label: string }) {
	return (
		<button
			className="btn btn-primary btn-circle btn-lg fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] lg:bottom-8 lg:right-8 shadow-lg z-20"
			onClick={onClick}
			aria-label={label}
			title={label}
		>
			<Plus size={26} />
		</button>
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
