/**
 * Pont avec l'appli Android (android/app/src/main/java/dev/linv/home/Bridge.kt). L'appli affiche ce même
 * site ; elle ajoute `window.MaisonNative` pour ce qu'une WebView ne sait pas faire seule.
 */
type Port = { postMessage: (message: string) => void; onmessage: ((event: MessageEvent<string>) => void) | null };
type Pending = { resolve: (value: never) => void; reject: (error: Error) => void };

const port = typeof window === 'undefined' ? undefined : (window as Window & { MaisonNative?: Port }).MaisonNative;

export const isNativeApp = !!port;
export const isAndroid = () => /Android/.test(navigator.userAgent);

/** « 1.12 » dans l'appli Android, `null` dans un navigateur. */
export const nativeVersion = (ua = navigator.userAgent): string | null => ua.match(/MaisonApp\/([\d.]+)/)?.[1] ?? null;

const pending = new Map<number, Pending>();
let lastId = 0;

if (port) {
	port.onmessage = (event) => {
		const { id, result, error } = JSON.parse(event.data) as { id: number; result?: never; error?: string };
		const call = pending.get(id);
		pending.delete(id);
		if (error !== undefined) call?.reject(new Error(error));
		else call?.resolve(result as never);
	};
}

export function callNative<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
	if (!port) return Promise.reject(new Error('Disponible seulement dans l’appli Android'));
	const id = ++lastId;
	return new Promise<T>((resolve, reject) => {
		pending.set(id, { resolve, reject });
		port.postMessage(JSON.stringify({ id, method, params }));
	});
}

/** Contenu du presse-papier du téléphone : une image, un texte, ou rien. */
export async function readNativeClipboard(): Promise<{ text?: string; file?: File }> {
	const { text, mime, base64 } = await callNative<{ text?: string; mime?: string; base64?: string }>('clipboard.read');
	if (!mime || !base64) return { text };
	const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
	return { file: new File([bytes], `capture.${mime.split('/')[1]}`, { type: mime }) };
}
