import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';

/** How the screen changes: walk into a room, go back out, or step to the room next door. */
export type Move = 'in' | 'out' | 'next' | 'prev';

let shown: (() => void) | null = null;
/** The layout says when the new page is on screen: the browser then animates from the old picture to it. */
export function pageShown() {
	shown?.();
	shown = null;
}

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Goes to a page with an animation when the browser knows how, and simply goes there otherwise. */
export function useMove() {
	const navigate = useNavigate();
	const { pathname } = useLocation();
	return useCallback((to: string, move: Move, { replace = false, from }: { replace?: boolean; from?: DOMRect } = {}) => {
		if (to === pathname) return window.scrollTo({ top: 0, behavior: 'smooth' });
		const go = () => void navigate(to, { replace });
		if (!document.startViewTransition || calm() || document.visibilityState !== 'visible') return go();
		const root = document.documentElement;
		if (from) {
			root.style.setProperty('--door-x', `${from.x + from.width / 2}px`);
			root.style.setProperty('--door-y', `${from.y + from.height / 2}px`);
		}
		root.dataset.move = move;
		const change = document.startViewTransition(() => new Promise<void>((resolve) => {
			// Never holds the screen if the page takes too long.
			const limit = setTimeout(resolve, 400);
			shown = () => {
				clearTimeout(limit);
				resolve();
			};
			go();
		}));
		change.ready.catch(() => {});
		change.finished.catch(() => {}).finally(() => {
			delete root.dataset.move;
		});
	}, [navigate, pathname]);
}

/** Opened straight on a page, from a notification for instance: the house is put before it, for the back gesture. */
export function houseFirst() {
	const here = location.pathname + location.search + location.hash;
	if (history.state || location.pathname === '/') return;
	history.replaceState(null, '', '/');
	history.pushState(null, '', here);
}
