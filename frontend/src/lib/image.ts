const MAX_SIDE = 2560;

/** Réduit les grosses photos de téléphone avant l'envoi ; renvoie l'original si ce n'est pas utile. */
export async function shrinkImage(file: File): Promise<File> {
	if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.5 * 1024 * 1024) return file;
	try {
		const bmp = await createImageBitmap(file);
		const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(bmp.width * scale);
		canvas.height = Math.round(bmp.height * scale);
		canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
		const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
		if (!blob || blob.size >= file.size) return file;
		return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
	} catch {
		return file;
	}
}

/** Envoi multipart vers l'API (fetch direct : le corps n'est pas du JSON). */
export async function uploadForm(path: string, form: FormData): Promise<unknown> {
	const res = await fetch(`/api${path}`, { method: 'POST', body: form, credentials: 'same-origin' });
	const data = await res.json().catch(() => null);
	if (!res.ok) throw new Error(data?.error ?? (res.status === 413 ? 'Fichier trop lourd' : `Erreur ${res.status}`));
	return data;
}

export async function uploadIssuePhotos(issueId: string, files: File[]): Promise<void> {
	// Une requête par photo : une photo trop lourde n'empêche pas les autres.
	for (const f of files) {
		const form = new FormData();
		form.append('file', await shrinkImage(f));
		await uploadForm(`/issues/${issueId}/photos`, form);
	}
}

/**
 * Convertit une photo en JPEG, réduite à `maxSide` px. Avec `square`, recadre au centre en carré
 * (photo de profil).
 */
export async function toJpeg(file: File, maxSide: number, square = false): Promise<Blob> {
	const bmp = await createImageBitmap(file);
	let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
	if (square) {
		const side = Math.min(bmp.width, bmp.height);
		sx = (bmp.width - side) / 2;
		sy = (bmp.height - side) / 2;
		sw = sh = side;
	}
	const scale = Math.min(1, maxSide / Math.max(sw, sh));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(sw * scale);
	canvas.height = Math.round(sh * scale);
	canvas.getContext('2d')!.drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
	const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
	if (!blob) throw new Error('Impossible de lire cette photo');
	return blob;
}

export async function uploadJpeg(path: string, blob: Blob): Promise<void> {
	const form = new FormData();
	form.append('file', blob, 'photo.jpg');
	await uploadForm(path, form);
}
