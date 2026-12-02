import { useEffect, useMemo, useRef } from 'react';
import { Camera, ImagePlus, X } from 'lucide-react';

/**
 * Choix de photos : « Prendre une photo » ouvre directement l'appareil photo du téléphone,
 * « Galerie » permet d'en choisir plusieurs. Aperçus avec suppression.
 */
export function PhotoPicker({ files, onChange, max = 6 }: { files: File[]; onChange: (f: File[]) => void; max?: number }) {
	const camera = useRef<HTMLInputElement>(null);
	const gallery = useRef<HTMLInputElement>(null);
	const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
	useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);

	const add = (list: FileList | null) => {
		const imgs = Array.from(list ?? []).filter((f) => f.type.startsWith('image/'));
		onChange([...files, ...imgs].slice(0, max));
	};

	return (
		<div className="flex flex-col gap-2">
			<div className="flex flex-wrap gap-2">
				<input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => (add(e.target.files), (e.target.value = ''))} />
				<input ref={gallery} type="file" accept="image/*" multiple className="hidden" onChange={(e) => (add(e.target.files), (e.target.value = ''))} />
				<button type="button" className="btn btn-sm btn-soft" onClick={() => camera.current?.click()} disabled={files.length >= max}>
					<Camera size={16} /> Prendre une photo
				</button>
				<button type="button" className="btn btn-sm btn-soft" onClick={() => gallery.current?.click()} disabled={files.length >= max}>
					<ImagePlus size={16} /> Galerie
				</button>
			</div>
			{files.length > 0 && (
				<div className="flex gap-2 flex-wrap">
					{urls.map((u, i) => (
						<div key={u} className="relative">
							<img src={u} alt="" className="w-20 h-20 object-cover rounded-lg border border-base-300" />
							<button
								type="button"
								className="btn btn-xs btn-circle btn-neutral absolute -top-2 -right-2"
								onClick={() => onChange(files.filter((_, j) => j !== i))}
								aria-label="Retirer la photo"
							>
								<X size={12} />
							</button>
						</div>
					))}
				</div>
			)}
		</div>
	);
}
