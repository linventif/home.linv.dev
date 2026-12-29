import { useState } from 'react';
import { currentTheme, setTheme, type Theme } from '../lib/theme';
import { Choice } from './ui';

export function ThemeChoice() {
	const [theme, set] = useState(currentTheme);
	return <Choice<Theme> label="Couleurs" options={[{ value: 'auto', label: 'Comme le téléphone' }, { value: 'light', label: 'Claires' }, { value: 'dark', label: 'Sombres' }]} value={theme} onChange={(v) => { set(v); setTheme(v); }} />;
}
