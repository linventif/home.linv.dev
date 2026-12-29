import { isSameDay } from 'date-fns';
import type { Activity, ChatMessage } from './types';

/** Page that tells more about a piece of news. */
const PAGES: Record<string, string> = { car: '/cars', event: '/agenda', chore: '/chores', issue: '/issues', shopping: '/shopping', note: '/notes', rule: '/rules', clip: '/share', device: '/house' };
export const newsPage = (a: Activity) => (a.kind === 'issue' && a.entity_id ? `/issues/${a.entity_id}` : PAGES[a.kind]);

export type FeedItem =
	| { type: 'day'; key: string; date: string }
	/** `first`: the author changes, so the name is shown. */
	| { type: 'message'; key: string; message: ChatMessage; first: boolean }
	/** News in a row, oldest first, kept together so that they never drown the messages. */
	| { type: 'news'; key: string; news: Activity[] };

/** Messages and news in one thread, oldest first. `more`: older messages exist, so older news would sit above a hole. */
export function buildFeed(messages: ChatMessage[], news: Activity[], more: boolean): FeedItem[] {
	const from = more && messages[0] ? messages[0].created_at : '';
	const all = [
		...messages.map((m) => ({ at: m.created_at, message: m, news: null })),
		...news.filter((n) => Date.parse(n.created_at) >= (from ? Date.parse(from) : 0)).map((n) => ({ at: n.created_at, message: null, news: n })),
	].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
	const feed: FeedItem[] = [];
	let day: string | null = null;
	for (const item of all) {
		if (!day || !isSameDay(new Date(day), new Date(item.at))) {
			feed.push({ type: 'day', key: `d${item.at}`, date: item.at });
			day = item.at;
		}
		const last = feed[feed.length - 1]!;
		if (item.message) {
			feed.push({ type: 'message', key: `m${item.message.id}`, message: item.message, first: last.type !== 'message' || last.message.user_id !== item.message.user_id });
		} else if (last.type === 'news') last.news.push(item.news);
		else feed.push({ type: 'news', key: `n${item.news.id}`, news: [item.news] });
	}
	return feed;
}

/** « voir https://… » → text and links. Trailing punctuation isn't part of the address. */
export function splitLinks(text: string): { text: string; href?: string }[] {
	const parts: { text: string; href?: string }[] = [];
	let from = 0;
	for (const m of text.matchAll(/https?:\/\/[^\s<>"]+/g)) {
		const url = m[0].replace(/[.,;:!?)»]+$/, '');
		if (m.index > from) parts.push({ text: text.slice(from, m.index) });
		parts.push({ text: url, href: url });
		from = m.index + url.length;
	}
	if (from < text.length) parts.push({ text: text.slice(from) });
	return parts;
}
