import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { BookOpen } from 'lucide-react';
import { get } from '../lib/api';
import { useMe } from '../lib/hooks';
import type { HouseRule } from '../lib/types';

/** Un rappel au bon endroit, sans ajouter d'étape à la restitution. */
export function CarRulesReminder() {
	const allowed = useMe().data?.features.includes('rules') ?? false;
	const rules = useQuery({ queryKey: ['rules'], queryFn: () => get<HouseRule[]>('/rules'), enabled: allowed, staleTime: 60_000 });
	const carRules = rules.data?.filter((rule) => rule.category === 'cars') ?? [];
	if (!allowed || carRules.length === 0) return null;
	return (
		<aside className="rounded-box bg-base-200 p-3 my-2 text-sm">
			<p className="font-medium flex items-center gap-2 mb-2"><BookOpen size={16} /> Pour les voitures</p>
			<ul className="space-y-2">
				{carRules.slice(0, 3).map((rule) => <li key={rule.id}><span className="font-medium">{rule.title}</span>{rule.body && <p className="whitespace-pre-wrap break-words line-clamp-3 text-base-content/75">{rule.body}</p>}</li>)}
			</ul>
			<Link to="/rules?category=cars" className="link text-sm inline-block mt-2">Toutes les règles des voitures</Link>
		</aside>
	);
}
