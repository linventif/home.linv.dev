import { expect, test } from 'bun:test';
import { nativeVersion } from '../src/lib/native';

const webview = 'Mozilla/5.0 (Linux; Android 16; Pixel 9 Build/BP2A.250605; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0 Mobile Safari/537.36 MaisonApp/1.12';

test('reconnaît l’appli Android et sa version', () => expect(nativeVersion(webview)).toBe('1.12'));
test('un navigateur n’est pas l’appli', () => expect(nativeVersion(webview.replace(/ MaisonApp.*/, ''))).toBeNull());
