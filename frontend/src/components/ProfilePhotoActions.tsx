import { useRef } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { del } from '../lib/api';
import { useAction } from '../lib/hooks';
import { toJpeg, uploadJpeg } from '../lib/image';

export function ProfilePhotoActions({ hasPhoto }: { hasPhoto: boolean }) {
	const input = useRef<HTMLInputElement>(null);
	const upload = useAction(async (file: File) => uploadJpeg('/account/avatar', await toJpeg(file, 512, true)), {
		invalidate: [['me'], ['users']],
		success: 'Photo de profil mise à jour',
	});
	const remove = useAction(() => del('/account/avatar'), {
		invalidate: [['me'], ['users']],
		success: 'Photo de profil supprimée',
	});
	const busy = upload.isPending || remove.isPending;
	return (
		<div className="flex flex-col gap-1">
			<input ref={input} type="file" accept="image/*" className="hidden" aria-label="Choisir une photo de profil" onChange={(e) => {
				const file = e.target.files?.[0];
				e.target.value = '';
				if (file) upload.mutate(file);
			}} />
			<div className="flex flex-wrap gap-2">
				<button type="button" className="btn btn-sm btn-soft" onClick={() => input.current?.click()} disabled={busy}>
					{upload.isPending ? <span className="loading loading-spinner loading-sm" /> : <Camera size={16} />} {hasPhoto ? 'Changer ma photo' : 'Ajouter ma photo'}
				</button>
				{hasPhoto && <button type="button" className="btn btn-sm btn-ghost text-error" onClick={() => remove.mutate()} disabled={busy}><Trash2 size={16} /> Supprimer la photo</button>}
			</div>
			<p className="text-xs text-base-content/60">La photo est recadrée en carré au centre.</p>
		</div>
	);
}
