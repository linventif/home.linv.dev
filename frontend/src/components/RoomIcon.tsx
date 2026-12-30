import type { ReactNode } from 'react';
import type { OpenRoom } from '../lib/rooms';
import type { Dashboard } from '../lib/types';
import { CarPicture, carShape } from './CarShape';
import { Thing } from './Thing';

/** The drawing of a room. The garage shows the first car of the house. */
export function RoomIcon({ room, cars, size = 30 }: { room: OpenRoom; cars?: Dashboard['cars']; size?: number }): ReactNode {
	const car = room.id === 'cars' ? cars?.[0] : undefined;
	return car ? <span className="grid place-items-end shrink-0" style={{ width: size * 1.15, height: size }}><CarPicture shape={carShape(car)} color={car.color} className="w-full" /></span> : <Thing name={room.art} size={size} />;
}
