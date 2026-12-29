import { useEffect, useRef, useState, type RefObject } from 'react';

export type Side = 'left' | 'right';
export interface Pull {
	side: Side;
	/** Far enough: letting go changes the page. */
	ready: boolean;
}

/** The edges of the screen belong to the back gesture of the phone. */
const EDGE = 28;
const FAR = 96;

/** Fields, windows and strips that scroll sideways keep the gesture for themselves. */
function busy(target: Element | null, area: Element): boolean {
	if (!target || target.closest('input, textarea, select, dialog, .modal, [data-noswipe]')) return true;
	for (let el: Element | null = target; el && el !== area; el = el.parentElement) {
		if (el.scrollWidth > el.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
	}
	return false;
}

/**
 * A finger that slides sideways pulls the page and shows the next room behind it.
 * `can` tells which sides lead somewhere; `go` is called when the finger lets go far enough.
 */
export function useSwipe(area: RefObject<HTMLElement | null>, page: RefObject<HTMLElement | null>, can: Record<Side, boolean>, go: (side: Side) => void): Pull | null {
	const [pull, setPull] = useState<Pull | null>(null);
	const now = useRef({ can, go });
	useEffect(() => {
		now.current = { can, go };
	});
	useEffect(() => {
		const el = area.current;
		if (!el) return;
		let start: { x: number; y: number; at: number; on: boolean } | null = null;
		let dx = 0;
		let shift = 0;
		const drop = () => {
			if (start?.on && page.current) {
				page.current.animate([{ transform: `translateX(${shift}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.3,1.4,.6,1)' });
				page.current.style.transform = '';
			}
			start = null;
			setPull(null);
		};
		const down = (e: TouchEvent) => {
			if (start) drop();
			const t = e.touches[0]!;
			if (e.touches.length > 1 || t.clientX < EDGE || t.clientX > window.innerWidth - EDGE || busy(e.target as Element, el)) return;
			start = { x: t.clientX, y: t.clientY, at: e.timeStamp, on: false };
			dx = 0;
		};
		const move = (e: TouchEvent) => {
			if (!start) return;
			if (e.touches.length > 1) return drop();
			const t = e.touches[0]!;
			dx = t.clientX - start.x;
			const dy = Math.abs(t.clientY - start.y);
			if (!start.on) {
				// Up or down: this is a scroll.
				if (dy > 10 && dy > Math.abs(dx)) start = null;
				if (!start || Math.abs(dx) < 14 || Math.abs(dx) < dy * 1.6) return;
				start.on = true;
			}
			if (e.cancelable) e.preventDefault();
			const side: Side = dx > 0 ? 'left' : 'right';
			const open = now.current.can[side];
			shift = open ? Math.sign(dx) * Math.min(Math.abs(dx) * 0.6, 130) : dx * 0.12;
			if (page.current) page.current.style.transform = `translateX(${shift}px)`;
			const ready = open && Math.abs(dx) > FAR;
			setPull((old) => (!open ? null : old?.side === side && old.ready === ready ? old : { side, ready }));
		};
		const up = (e: TouchEvent) => {
			if (!start) return;
			const side: Side = dx > 0 ? 'left' : 'right';
			const quick = Math.abs(dx) > 48 && e.timeStamp - start.at < 260;
			if (!start.on || !now.current.can[side] || (Math.abs(dx) <= FAR && !quick)) return drop();
			start = null;
			setPull(null);
			now.current.go(side);
		};
		el.addEventListener('touchstart', down, { passive: true });
		el.addEventListener('touchmove', move, { passive: false });
		el.addEventListener('touchend', up);
		el.addEventListener('touchcancel', drop);
		return () => {
			el.removeEventListener('touchstart', down);
			el.removeEventListener('touchmove', move);
			el.removeEventListener('touchend', up);
			el.removeEventListener('touchcancel', drop);
		};
	}, [area, page]);
	return pull;
}
