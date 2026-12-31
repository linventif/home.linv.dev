import { useQuery } from '@tanstack/react-query';
import { get } from '../lib/api';
import { readableCode } from '../lib/invite';
import { say } from '../lib/words';
import type { DoorConfig } from '../pages/Outside';

export function HouseCode() {
	const config = useQuery({ queryKey: ['auth-config'], queryFn: () => get<DoorConfig>('/auth/config'), staleTime: Infinity });
	if (!config.data?.house) return null;
	return (
		<section className="paper p-4">
			<h2 className="text-xl font-bold">{say('code.title')}</h2>
			<p className="font-mono text-2xl tracking-widest my-1 select-all">{readableCode(config.data.house)}</p>
			<p className="text-sm text-base-content/70">{say('code.text')}</p>
		</section>
	);
}
