import { useEffect, useRef } from 'react';

const HOURS = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'));
const MINUTES = ['00', '15', '30', '45'];

/** Date locale et heure au quart d'heure, y compris sur les sélecteurs mobiles. */
export function DateTimeInput({
	label,
	value,
	onChange,
	min,
	required = false,
}: {
	label: string;
	value: string;
	onChange: (value: string) => void;
	min?: string;
	required?: boolean;
}) {
	const dateInput = useRef<HTMLInputElement>(null);
	const [date = '', time = '00:00'] = value.split('T');
	const [hour = '00', minute = '00'] = time.split(':');

	useEffect(() => {
		dateInput.current?.setCustomValidity(value && min && value < min ? 'Choisis une date et une heure après le début.' : '');
	}, [value, min]);

	return (
		<div className="flex flex-col gap-2">
			<input
				ref={dateInput}
				type="date"
				className="input w-full min-w-0"
				aria-label={`${label} : date`}
				value={date}
				min={min?.slice(0, 10)}
				onChange={(e) => onChange(e.target.value ? `${e.target.value}T${hour}:${minute}` : '')}
				required={required}
			/>
			<div className="grid grid-cols-2 gap-2">
				<select
					className="select w-full"
					aria-label={`${label} : heures`}
					value={hour}
					disabled={!date}
					onChange={(e) => onChange(`${date}T${e.target.value}:${minute}`)}
				>
					{HOURS.map((h) => <option key={h} value={h}>{h} h</option>)}
				</select>
				<select
					className="select w-full"
					aria-label={`${label} : minutes`}
					value={minute}
					disabled={!date}
					onChange={(e) => onChange(`${date}T${hour}:${e.target.value}`)}
				>
					{/* Conserve l'heure d'un ancien événement jusqu'à sa modification explicite. */}
					{!MINUTES.includes(minute) && <option value={minute} disabled>{minute} min (actuel)</option>}
					{MINUTES.map((m) => <option key={m} value={m}>{m} min</option>)}
				</select>
			</div>
		</div>
	);
}
