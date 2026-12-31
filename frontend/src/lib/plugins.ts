import type { Plugin } from './types';

const READ: Record<string, string> = {
	agenda: '/events',
	shopping: '/shopping',
	inventory: '/inventory',
	chores: '/chores',
	issues: '/issues',
	notes: '/notes',
	rules: '/rules',
	cars: '/cars',
	people: '/users',
};
const ADD: Record<string, string> = { agenda: '/events', shopping: '/shopping', issues: '/issues', notes: '/notes' };

export interface Ask {
	maison: 'ask';
	id: number;
	action: string;
	section?: unknown;
	content?: unknown;
}
export interface Call {
	method: 'GET' | 'POST' | 'PUT';
	path: string;
	body?: unknown;
}

export const isAsk = (data: unknown): data is Ask => {
	const ask = data as Partial<Ask> | null;
	return ask?.maison === 'ask' && typeof ask.id === 'number' && typeof ask.action === 'string';
};

export function callFor(plugin: Pick<Plugin, 'id' | 'reads' | 'adds'>, { action, section, content }: Omit<Ask, 'maison' | 'id'>): Call {
	const allowed = (list: string[], paths: Record<string, string>) => {
		if (typeof section !== 'string' || !list.includes(section) || !Object.hasOwn(paths, section)) throw new Error(`plugin.json does not allow this: ${action} ${String(section)}`);
		return paths[section]!;
	};
	if (action === 'load') return { method: 'GET', path: `/plugins/${plugin.id}/store` };
	if (action === 'save') return { method: 'PUT', path: `/plugins/${plugin.id}/store`, body: content ?? null };
	if (action === 'add') return { method: 'POST', path: allowed(plugin.adds, ADD), body: content };
	if (action !== 'read') throw new Error(`Unknown request: ${action}`);
	const path = allowed(plugin.reads, READ);
	if (section !== 'agenda') return { method: 'GET', path };
	const { from, to } = (content ?? {}) as Record<string, unknown>;
	return { method: 'GET', path: `${path}?${new URLSearchParams({ from: String(from), to: String(to) })}` };
}
