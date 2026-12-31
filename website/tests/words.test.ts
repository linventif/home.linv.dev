import { expect, test } from 'bun:test';
import { qrPath } from '../src/scripts/qr';
import { WORDS } from '../src/words';

const keysOf = (value: unknown, at = ''): string[] =>
	value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => keysOf(v, `${at}.${k}`)) : [at];
const textsOf = (value: unknown): string[] => (value && typeof value === 'object' ? Object.values(value).flatMap(textsOf) : [String(value)]);

test('both languages say the same things', () => {
	expect(keysOf(WORDS.fr)).toEqual(keysOf(WORDS.en));
	for (const words of Object.values(WORDS)) expect(textsOf(words).every((text) => text.trim().length > 0)).toBe(true);
});

test('the QR code has its three corners', () => {
	const { size, path } = qrPath('https://maison.linv.dev/');
	for (const [x, y] of [[0, 0], [size - 1, 0], [0, size - 1]]) expect(path).toContain(`M${x} ${y}h1v1h-1z`);
});
