import { calm } from '../lib/move';

const COLORS = ['#e5533d', '#ffca3a', '#57c274', '#4fb8ec', '#7a6cf0', '#ff9cbf'];

/** A handful of paper bits around something that has just been done. */
export function party(from: Element, count = 16) {
	if (calm()) return;
	const { x, y, width, height } = from.getBoundingClientRect();
	for (let i = 0; i < count; i++) {
		const bit = document.createElement('i');
		bit.className = 'confetti';
		Object.assign(bit.style, { left: `${x + width / 2}px`, top: `${y + height / 2}px`, background: COLORS[i % COLORS.length], borderRadius: i % 3 ? '2px' : '50%' });
		document.body.append(bit);
		const angle = (i / count) * Math.PI * 2 + Math.random();
		const far = 42 + Math.random() * 62;
		const [dx, dy] = [Math.cos(angle) * far, Math.sin(angle) * far - 34];
		bit.animate([
			{ transform: 'translate(-50%, -50%) scale(.3)', opacity: 1 },
			{ transform: `translate(${dx}px, ${dy}px) rotate(${Math.random() * 300}deg)`, opacity: 1, offset: 0.45, easing: 'ease-in' },
			{ transform: `translate(${dx * 1.15}px, ${dy + 120}px) rotate(${Math.random() * 700}deg)`, opacity: 0 },
		], { duration: 850 + Math.random() * 450, easing: 'cubic-bezier(.1,.8,.3,1)' }).onfinish = () => bit.remove();
	}
}
