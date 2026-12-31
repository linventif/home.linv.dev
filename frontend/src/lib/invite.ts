export interface Invite {
	origin: string;
	token: string;
	house: string | null;
}

const isLocal = (host: string) => host === 'localhost' || host === '127.0.0.1';

export function serverAddress(typed: string): string | null {
	const text = typed.trim();
	try {
		const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
		if (!url.hostname.includes('.') && !isLocal(url.hostname)) return null;
		return url.protocol === 'https:' || (url.protocol === 'http:' && isLocal(url.hostname)) ? url.origin : null;
	} catch {
		return null;
	}
}

export function houseOfToken(token: string): string | null {
	const [house, secret] = token.split('.');
	return house && secret ? house : null;
}

export function readInvite(link: string): Invite | null {
	const origin = serverAddress(link);
	if (!origin || !URL.canParse(link)) return null;
	const url = new URL(link);
	const token = url.hash.slice(1);
	return url.pathname === '/join' && token ? { origin, token, house: houseOfToken(token) } : null;
}

export const houseHeader = (token: string): Record<string, string> => {
	const house = houseOfToken(token);
	return house ? { 'X-Maison-House': house } : {};
};

export const appLink = (link: string) => `maison://open?url=${encodeURIComponent(link)}`;

export const readableCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

export const usernameFor = (name: string) =>
	name.trim().split(/\s+/)[0]!.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
