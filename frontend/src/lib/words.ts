import en from '../words/en.json';
import fr from '../words/fr.json';
import { ApiError, errorMessage } from './api';

export type WordKey = keyof typeof en;
const LANGUAGES: Record<string, Record<WordKey, string>> = { en, fr };

export const languageOf = (preferred: readonly string[]) => preferred.map((l) => l.slice(0, 2).toLowerCase()).find((l) => l in LANGUAGES) ?? 'en';

const language = languageOf(globalThis.navigator?.languages ?? []);

export function say(key: WordKey, values: Record<string, string | number> = {}, lang = language): string {
	return LANGUAGES[lang]![key].replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
}

export function sayError(e: unknown): string {
	const key = `error.${e instanceof ApiError ? e.code : ''}`;
	return key in en ? say(key as WordKey) : errorMessage(e);
}

export const sayDate = (iso: string) => new Date(iso).toLocaleString(language, { weekday: 'long', hour: '2-digit', minute: '2-digit' });
