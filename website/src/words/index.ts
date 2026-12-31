import en from './en.json';
import fr from './fr.json';

export type Words = typeof en;
export const WORDS: Record<'en' | 'fr', Words> = { en, fr };
