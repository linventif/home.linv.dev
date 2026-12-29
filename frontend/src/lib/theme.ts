/** Light or dark, chosen on each device. Without a choice, the app follows the device. */
export type Theme = 'auto' | 'light' | 'dark';

const KEY = 'maison-theme';
const NAMES: Record<Theme, string | null> = { auto: null, light: 'maison', dark: 'maison-dark' };

export function currentTheme(): Theme {
	const saved = localStorage.getItem(KEY);
	return saved === 'light' || saved === 'dark' ? saved : 'auto';
}

export function applyTheme(theme: Theme = currentTheme()) {
	const name = NAMES[theme];
	if (name) document.documentElement.dataset.theme = name;
	else delete document.documentElement.dataset.theme;
}

export function setTheme(theme: Theme) {
	if (theme === 'auto') localStorage.removeItem(KEY);
	else localStorage.setItem(KEY, theme);
	applyTheme(theme);
}
