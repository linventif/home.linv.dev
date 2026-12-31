export class ApiError extends Error {
	status: number;
	/** Code machine éventuel : `locked`, `verify_required`, `passkey_required`, `passkey_only`… */
	code: string | null;
	constructor(status: number, message: string, code: string | null = null) {
		super(message);
		this.status = status;
		this.code = code;
	}
}

type Options = { method?: string; body?: unknown; signal?: AbortSignal; headers?: Record<string, string> };

/** Appel JSON vers l'API du hub (même origine, cookie de session). */
export async function api<T = unknown>(path: string, opts: Options = {}): Promise<T> {
	const res = await fetch(`/api${path}`, {
		method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
		headers: { ...(opts.body !== undefined && { 'Content-Type': 'application/json' }), ...opts.headers },
		body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
		credentials: 'same-origin',
		signal: opts.signal,
	});
	if (res.status === 204) return undefined as T;
	const text = await res.text();
	let data: unknown = undefined;
	try {
		data = text ? JSON.parse(text) : undefined;
	} catch {
		/* réponse non JSON */
	}
	if (!res.ok) {
		const msg =
			(data as { error?: string } | undefined)?.error ??
			(res.status >= 500 ? 'Le serveur ne répond pas correctement' : `Erreur ${res.status}`);
		throw new ApiError(res.status, msg, (data as { code?: string | null } | undefined)?.code ?? null);
	}
	return data as T;
}

export const get = <T>(path: string) => api<T>(path);
export const post = <T>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
export const patch = <T>(path: string, body: unknown) => api<T>(path, { method: 'PATCH', body });
export const put = <T>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body });
export const del = <T>(path: string) => api<T>(path, { method: 'DELETE' });

export function errorMessage(e: unknown): string {
	if (e instanceof ApiError) return e.message;
	if (e instanceof Error) {
		if (e.name === 'NotAllowedError') return 'Opération annulée ou non autorisée';
		if (e.message === 'Failed to fetch') return 'Pas de connexion au serveur';
		return e.message;
	}
	return 'Erreur inattendue';
}
