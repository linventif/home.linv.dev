import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';

/** How the screen changes: walk into a room, go back out, or step to the room next door. */
export type Move = 'in' | 'out' | 'next' | 'prev';

/** The part of the page that slides. The decor and the tabs of a room stay where they are. */
const sheet = () => document.querySelector('main')?.getBoundingClientRect();

let shown: (() => void) | null = null;
/** The layout says when the new page is on screen: the browser then animates from the old picture to it. */
export function pageShown() {
	shown?.();
	shown = null;
}

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The page that the back gesture of the phone would show, when the browser can tell. */
export function pageBehind(): string | null {
	const url = window.navigation?.entries()[(window.navigation.currentEntry?.index ?? 0) - 1]?.url;
	return url ? new URL(url).pathname : null;
}

/** Goes to a page with an animation when the browser knows how, and simply goes there otherwise. */
export function useMove() {
	const navigate = useNavigate();
	const { pathname } = useLocation();
	return useCallback((to: string, move: Move, { replace = false, same = false, back = false, from }: { replace?: boolean; same?: boolean; back?: boolean; from?: DOMRect } = {}) => {
		if (to === pathname) return window.scrollTo({ top: 0, behavior: 'smooth' });
		// `back`: the page is the one before in the history, which must not grow.
		const go = () => void (back ? navigate(-1) : navigate(to, { replace }));
		if (!document.startViewTransition || calm() || document.visibilityState !== 'visible') return go();
		const root = document.documentElement;
		if (from) {
			root.style.setProperty('--door-x', `${from.x + from.width / 2}px`);
			root.style.setProperty('--door-y', `${from.y + from.height / 2}px`);
		}
		root.dataset.move = move;
		root.toggleAttribute('data-same', same);
		const before = sheet();
		const change = document.startViewTransition(() => new Promise<void>((resolve) => {
			// Never holds the screen if the page takes too long.
			const limit = setTimeout(resolve, 400);
			shown = () => {
				clearTimeout(limit);
				// The old page leaves from where it was, pulled by the finger or scrolled down.
				const after = sheet();
				root.style.setProperty('--old-x', `${before && after ? before.x - after.x : 0}px`);
				root.style.setProperty('--old-y', `${before && after ? before.y - after.y : 0}px`);
				resolve();
			};
			go();
		}));
		change.ready.catch(() => {});
		change.finished.catch(() => {}).finally(() => {
			delete root.dataset.move;
			root.removeAttribute('data-same');
		});
	}, [navigate, pathname]);
}

/** Opened straight on a page, from a notification for instance: the house is put before it, for the back gesture. */
export function houseFirst() {
	// The layout puts each page back where it was left.
	history.scrollRestoration = 'manual';
	const here = location.pathname + location.search + location.hash;
	if (history.state || location.pathname === '/') return;
	history.replaceState(null, '', '/');
	history.pushState(null, '', here);
}
