import { callNative, isNativeApp } from './native';

let last = '';

function hex(color: string): string {
	const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
	ctx.fillStyle = color;
	ctx.fillRect(0, 0, 1, 1);
	return `#${[...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

/** Colour of the element marked for this edge of the screen: the value of the mark, or its background. */
function edge(mark: 'data-bar-top' | 'data-bar-bottom'): string | null {
	const el = [...document.querySelectorAll<HTMLElement>(`[${mark}]`)].find((e) => e.getClientRects().length);
	return el ? hex(el.getAttribute(mark) || getComputedStyle(el).backgroundColor) : null;
}

/** The phone's own bars take the colours of the page: the sky above the house, the ground below. */
export function syncBars() {
	const top = edge('data-bar-top');
	const bottom = edge('data-bar-bottom');
	if (!top || !bottom || `${top}${bottom}` === last) return;
	last = `${top}${bottom}`;
	document.querySelector('meta[name=theme-color]')?.setAttribute('content', top);
	if (isNativeApp) void callNative('bars.set', { top, bottom }).catch(() => {});
}
