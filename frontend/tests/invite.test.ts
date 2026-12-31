import { expect, test } from 'bun:test';
import { qrPath } from '../src/components/QrCode';
import { appLink, houseHeader, readInvite, readableCode, serverAddress, usernameFor } from '../src/lib/invite';
import { languageOf, say } from '../src/lib/words';
import en from '../src/words/en.json';
import fr from '../src/words/fr.json';

test('an invitation carries the address of its own server', () => {
	expect(readInvite('https://home.example.com/join#secret')).toEqual({ origin: 'https://home.example.com', token: 'secret', house: null });
	expect(readInvite('https://maison.example/join#abcdefgh.secret')).toEqual({ origin: 'https://maison.example', token: 'abcdefgh.secret', house: 'abcdefgh' });
});

test('other links are not invitations', () => {
	for (const link of ['https://home.example.com/join', 'https://home.example.com/cars#x', 'http://home.example.com/join#x', 'javascript:alert(1)', 'WIFI:S:home;;', ''])
		expect(readInvite(link)).toBeNull();
});

test('only encrypted addresses are accepted, except on this computer', () => {
	expect(serverAddress(' home.example.com/ ')).toBe('https://home.example.com');
	expect(serverAddress('http://localhost:8080')).toBe('http://localhost:8080');
	for (const typed of ['http://home.example.com', 'ftp://home.example.com', 'home', '']) expect(serverAddress(typed)).toBeNull();
});

test('a shared server is told which house to look in', () => {
	expect(houseHeader('abcdefgh.secret')).toEqual({ 'X-Maison-House': 'abcdefgh' });
	expect(houseHeader('secret')).toEqual({});
});

test('the app link keeps the secret part of the invitation', () => {
	const link = 'https://home.example.com/join#a.b';
	expect(new URL(appLink(link)).searchParams.get('url')).toBe(link);
});

test('names become usernames, codes become readable', () => {
	expect(usernameFor('Élodie Martin')).toBe('elodie');
	expect(readableCode('abcdefgh')).toBe('abcd-efgh');
});

test('a QR code has its white border', () => {
	const { size, path } = qrPath('https://home.example.com/join#secret');
	expect(size).toBeGreaterThan(28);
	expect(path.startsWith('M4 4h1v1h-1z')).toBe(true);
});

test('both languages say the same things', () => {
	expect(Object.keys(fr)).toEqual(Object.keys(en));
	const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
	for (const key of Object.keys(en) as (keyof typeof en)[]) expect(holes(fr[key])).toEqual(holes(en[key]));
	expect(say('join.title', { house: 'Oak' }, 'en')).toBe('You are invited to Oak');
	expect(languageOf(['de-DE', 'fr-CA'])).toBe('fr');
	expect(languageOf(['de-DE'])).toBe('en');
});
