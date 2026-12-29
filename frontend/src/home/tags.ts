/** What each room says on the home screen: one short title, one detail at most. */
import { isAfter, isBefore, isToday, isTomorrow } from 'date-fns';
import { choreIsDue, sortChores } from '../lib/chores';
import { daysLeft, dayLabel, time } from '../lib/format';
import type { ChoreList, Dashboard, Me } from '../lib/types';
import type { OpenRoom } from '../lib/rooms';
import type { RoomId, Tag } from './model';

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;
const hour = (d: string) => time(d).replace(':', ' h ').replace(' h 00', ' h').replace(/^0/, '');
const when = (d: string) => (isToday(new Date(d)) ? hour(d) : isTomorrow(new Date(d)) ? `Demain ${hour(d)}` : `${dayLabel(d)} ${hour(d)}`);

function agenda(d: Dashboard, now: Date): Tag {
	const next = d.events.find((e) => isAfter(new Date(e.occurrence_end), now));
	if (!next) return { title: 'Rien de prévu' };
	const start = new Date(next.occurrence_start);
	const day = isTomorrow(start) ? 'Demain' : 'Aujourd’hui';
	if (next.all_day) return { title: next.title, sub: day };
	return { title: isBefore(start, now) ? 'En ce moment' : when(next.occurrence_start), sub: next.title };
}

function shopping(d: Dashboard): Tag {
	const soon = d.expiring.find((i) => i.expires_on && daysLeft(i.expires_on) <= 2);
	return {
		title: d.shopping.length ? plural(d.shopping.length, 'course') : 'Rien à acheter',
		sub: soon ? `${soon.name} : à finir` : d.shopping.length ? d.shopping.slice(0, 3).join(', ') : undefined,
	};
}

function todo(d: Dashboard, chores: ChoreList | undefined, me: Pick<Me, 'id'>): Tag {
	const due = sortChores(chores?.chores.filter((c) => choreIsDue(c, chores.today)) ?? []);
	const mine = due.find((c) => c.assigned_to === me.id) ?? due.find((c) => !c.assigned_to);
	const issue = d.open_issues.find((i) => i.assigned_to === me.id) ?? d.open_issues.find((i) => i.priority === 'high');
	const left = due.length + d.open_issues.length;
	const others = left > 1 ? `et ${plural(left - 1, 'autre')}` : undefined;
	if (mine?.assigned_to) return { title: mine.title, sub: 'c’est toi', hot: true };
	if (issue) return { title: issue.title, sub: issue.assigned_to === me.id ? 'c’est pour toi' : 'c’est urgent', hot: true };
	if (mine) return { title: mine.title, sub: others };
	if (due[0]) return { title: due[0].title, sub: due[0].assigned_to_name ? `c’est ${due[0].assigned_to_name}` : others };
	if (left) return { title: plural(left, 'souci'), sub: d.open_issues[0]!.title };
	return { title: 'Tout est fait' };
}

function chat(d: Dashboard, me: Pick<Me, 'id'>): Tag {
	const last = d.chat?.last;
	if (!last) return { title: 'Salon', sub: 'Dis bonjour !' };
	return { title: last.user_id === me.id ? 'Toi' : last.user_name ?? 'Quelqu’un', sub: last.body, hot: d.chat!.unread > 0 };
}

function cars(d: Dashboard, me: Pick<Me, 'id'>, now: Date): Tag {
	const mine = d.cars.find((c) => c.current?.user_id === me.id);
	if (mine) {
		const until = mine.current!.end_at;
		const late = !!until && isBefore(new Date(until), now);
		return { title: `Tu as la ${mine.name}`, sub: until ? (late ? `à rendre depuis ${when(until)}` : `jusqu’à ${when(until)}`) : undefined, hot: late };
	}
	const free = d.cars.filter((c) => !c.current);
	const taken = d.cars.find((c) => c.current)?.current;
	const plugged = free.find((c) => c.charge === 'charging');
	return {
		title: free.length === 0 ? 'Aucune voiture libre' : free.length === d.cars.length && free.length > 2 ? 'Toutes libres' : `${free.map((c) => c.name).join(' et ')} libre${free.length > 1 ? 's' : ''}`,
		sub: taken ? `${taken.car_name} : ${taken.user_name}${taken.end_at ? `, ${when(taken.end_at)}` : ''}` : plugged ? `${plugged.name} en charge` : undefined,
	};
}

export function homeTags(rooms: OpenRoom[], d: Dashboard, chores: ChoreList | undefined, me: Pick<Me, 'id'>, now: Date): Partial<Record<RoomId, Tag>> {
	const infos = rooms.find((r) => r.id === 'infos');
	return {
		agenda: agenda(d, now),
		shopping: shopping(d),
		todo: todo(d, chores, me),
		chat: chat(d, me),
		cars: cars(d, me, now),
		infos: { title: d.pinned_notes[0]?.title || infos?.parts.slice(0, 2).map((p, i) => (i ? p.label.toLocaleLowerCase('fr-FR') : p.label)).join(' et ') || 'Infos' },
	};
}
