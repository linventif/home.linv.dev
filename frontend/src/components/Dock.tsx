import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ROOM_COLORS } from '../home/model';
import type { OpenRoom } from '../lib/rooms';
import type { Dashboard, Me } from '../lib/types';
import { CarPicture, carShape } from './CarShape';
import { Thing } from './Thing';
import { Avatar } from './ui';

export const Count = ({ n, className = '' }: { n: number; className?: string }) => (
	<span className={`min-w-5.5 h-5.5 px-1.5 rounded-full bg-secondary text-secondary-content text-[0.8125rem] leading-none font-bold grid place-items-center ${className}`}>{n > 9 ? '9+' : n}</span>
);

export function RoomIcon({ room, cars, size = 30 }: { room: OpenRoom; cars?: Dashboard['cars']; size?: number }): ReactNode {
	const car = room.id === 'cars' ? cars?.[0] : undefined;
	return car ? <span className="grid place-items-end shrink-0" style={{ width: size * 1.15, height: size }}><CarPicture shape={carShape(car)} color={car.color} className="w-full" /></span> : <Thing name={room.art} size={size} />;
}

const HOUSE = '#f4e6cf';

/**
 * The bottom bar is a slice of the house: every room is one tap away, and the person using the phone walks from one to the next.
 */
export function Dock({ me, rooms, at, cars, counts, onGo }: { me: Me; rooms: OpenRoom[]; at: number; cars?: Dashboard['cars']; counts: Partial<Record<OpenRoom['id'], number>>; onGo: (to: string, index: number) => void }) {
	const cells = [{ key: 'home', to: '/', label: 'Maison', color: HOUSE, art: <Thing name="house" size={30} />, count: 0 }, ...rooms.map((r) => ({ key: r.id, to: r.parts[0]!.to, label: r.label, color: ROOM_COLORS[r.id], art: <RoomIcon room={r} cars={cars} />, count: counts[r.id] ?? 0 }))];
	const tap = (to: string, i: number) => (e: MouseEvent) => {
		if (e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		onGo(to, i);
	};
	return (
		<nav aria-label="Pièces" className="rail lg:hidden" style={{ '--cells': cells.length } as CSSProperties}>
			{at >= 0 && <Walker at={at}><Avatar userId={me.id} avatarAt={me.avatar_at} face={me.face} name={me.name} color={me.color} size="sm" /></Walker>}
			<div className="rail-rooms">
				{cells.map((c, i) => (
					<Link key={c.key} to={c.to} onClick={tap(c.to, i)} aria-current={i === at ? 'page' : undefined} className="rail-room" style={{ '--c': c.color } as CSSProperties}>
						<span className="rail-art">{c.art}{c.count > 0 && <Count n={c.count} className="absolute -top-2 -right-2.5" />}</span>
						<span className="rail-label">{c.label}</span>
					</Link>
				))}
			</div>
		</nav>
	);
}

function Walker({ at, children }: { at: number; children: ReactNode }) {
	const last = useRef(at);
	const [walk, setWalk] = useState<{ back: boolean } | null>(null);
	useEffect(() => {
		if (last.current === at) return;
		setWalk({ back: at < last.current });
		last.current = at;
		const stop = setTimeout(() => setWalk(null), 560);
		return () => clearTimeout(stop);
	}, [at]);
	return (
		<div className={`walker ${walk ? 'walking' : ''} ${walk?.back ? 'back' : ''}`} style={{ '--at': at } as CSSProperties} aria-hidden="true">
			<span className="walker-body">
				{children}
				<svg width="18" height="9" viewBox="0 0 18 9"><path className="leg" d="M5.500 0v6h3" /><path className="leg other" d="M12 0v6h3" /></svg>
			</span>
		</div>
	);
}
