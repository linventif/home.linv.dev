import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { SendHorizontal, Trash2 } from 'lucide-react';
import { del, get, post } from '../lib/api';
import { buildFeed, newsPage, splitLinks } from '../lib/feed';
import { dayLabel, time } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import type { Activity, ChatMessage } from '../lib/types';
import { useConfirm } from '../components/confirm';
import { Avatar, Empty, ErrorBox, Loading, PageHeader } from '../components/ui';

interface Page {
	messages: ChatMessage[];
	more: boolean;
}
const ONLY_MESSAGES = 'maison-chat-only-messages';
/** News shown at once when many come in a row. */
const NEWS = 3;

export default function Chat() {
	const me = useMe().data!;
	const qc = useQueryClient();
	const [only, setOnly] = useState(() => localStorage.getItem(ONLY_MESSAGES) === '1');
	const [text, setText] = useState('');
	const chat = useInfiniteQuery({
		queryKey: ['chat', me.id],
		queryFn: ({ pageParam }) => get<Page>(`/chat${pageParam ? `?before=${pageParam}` : ''}`),
		initialPageParam: 0,
		getNextPageParam: (last: Page) => (last.more ? last.messages[0]!.id : undefined),
		refetchInterval: 5_000,
	});
	const news = useQuery({ queryKey: ['activity', me.id], queryFn: () => get<Activity[]>('/activity?limit=100'), refetchInterval: 30_000, enabled: !only });
	const messages = useMemo(() => chat.data?.pages.slice().reverse().flatMap((p) => p.messages) ?? [], [chat.data]);
	const feed = useMemo(() => buildFeed(messages, only ? [] : news.data ?? [], chat.hasNextPage), [messages, news.data, only, chat.hasNextPage]);
	const lastId = messages[messages.length - 1]?.id ?? 0;

	// Read as soon as it is on screen.
	const marked = useRef(0);
	useEffect(() => {
		const mark = () => {
			if (!lastId || lastId === marked.current || document.visibilityState !== 'visible') return;
			marked.current = lastId;
			void post('/chat/read', { id: lastId }).then(() => qc.invalidateQueries({ queryKey: ['dashboard'] }), () => { marked.current = 0; });
		};
		mark();
		document.addEventListener('visibilitychange', mark);
		return () => document.removeEventListener('visibilitychange', mark);
	}, [lastId, qc]);

	// Stays at the bottom, unless the person is reading older messages.
	const atBottom = useRef(true);
	useEffect(() => {
		const onScroll = () => { atBottom.current = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 120; };
		// The keyboard takes half of the screen: the last messages stay above it.
		const onResize = () => { if (atBottom.current) window.scrollTo(0, document.documentElement.scrollHeight); };
		window.addEventListener('scroll', onScroll, { passive: true });
		window.addEventListener('resize', onResize);
		return () => {
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('resize', onResize);
		};
	}, []);
	const height = useRef(0);
	useLayoutEffect(() => {
		const now = document.documentElement.scrollHeight;
		if (atBottom.current) window.scrollTo(0, now);
		else if (loadingOlder.current) window.scrollBy(0, now - height.current);
		loadingOlder.current = false;
		height.current = now;
	}, [feed]);
	const loadingOlder = useRef(false);

	const send = useAction((body: string) => post<ChatMessage>('/chat', { body }), { invalidate: [['chat'], ['dashboard']] });
	const submit = (e: FormEvent) => {
		e.preventDefault();
		const body = text.trim();
		if (!body || send.isPending) return;
		atBottom.current = true;
		setText('');
		send.mutate(body, { onError: () => setText((typed) => typed || body) });
	};
	const show = (value: boolean) => {
		localStorage.setItem(ONLY_MESSAGES, value ? '1' : '0');
		setOnly(value);
	};

	return (
		<div className="flex flex-col min-h-[calc(100dvh-var(--top)-var(--dock)-2.25rem)] lg:min-h-[calc(100dvh-4rem)]">
			<PageHeader title="Salon" />
			<div className="flex justify-center gap-2 mb-3" role="group" aria-label="Affichage">
				{([[false, 'Tout'], [true, 'Messages']] as const).map(([value, label]) => <button key={label} className={`btn btn-sm rounded-full px-5 ${only === value ? 'btn-primary' : ''}`} aria-pressed={only === value} onClick={() => show(value)}>{label}</button>)}
			</div>
			{chat.isPending && <Loading />}
			{chat.isError && <ErrorBox error={chat.error} retry={() => chat.refetch()} />}
			{chat.hasNextPage && <button className="btn btn-sm btn-ghost self-center" disabled={chat.isFetchingNextPage} onClick={() => { loadingOlder.current = true; void chat.fetchNextPage(); }}>Messages plus anciens</button>}
			{chat.isSuccess && messages.length === 0 && <Empty icon="🛋️" title="Le salon est tout neuf">Écris le premier message, toute la maison le verra.</Empty>}
			<div className="flex flex-col flex-1 justify-end gap-1.5 pb-3" role="log" aria-label="Conversation">
				{feed.map((item) => item.type === 'day' ? <p key={item.key} className="self-center text-sm font-semibold text-base-content/60 mt-4 first-letter:uppercase">{dayLabel(item.date)}</p>
					: item.type === 'news' ? <News key={item.key} news={item.news} />
						: <Bubble key={item.key} message={item.message} first={item.first} meId={me.id} isAdmin={me.role === 'admin'} />)}
			</div>
			<form onSubmit={submit} className="composer sticky bottom-(--dock) -mx-4 px-4 pt-2 pb-3 bg-base-200 flex items-end gap-2">
				<textarea className="textarea textarea-lg flex-1 min-h-13 max-h-40 field-sizing-content resize-none rounded-3xl px-5 py-3 leading-snug" rows={1} value={text} maxLength={2000} placeholder="Écrire à la maison" aria-label="Message" enterKeyHint="send"
					onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); }} />
				{/* Keeps the keyboard open: the button never takes the focus. */}
				<button className="btn btn-primary btn-circle btn-lg" aria-label="Envoyer" disabled={!text.trim() || send.isPending} onPointerDown={(e) => e.preventDefault()}><SendHorizontal size={22} /></button>
			</form>
		</div>
	);
}

function Bubble({ message: m, first, meId, isAdmin }: { message: ChatMessage; first: boolean; meId: string; isAdmin: boolean }) {
	const ask = useConfirm();
	const [open, setOpen] = useState(false);
	const mine = m.user_id === meId;
	const remove = useAction(() => del(`/chat/${m.id}`), { invalidate: [['chat'], ['dashboard']], success: 'Message supprimé' });
	return (
		<div className={`flex gap-2 max-w-[86%] ${mine ? 'self-end flex-row-reverse' : ''} ${first ? 'mt-2.5' : ''}`}>
			{!mine && <span className="w-8 shrink-0">{first && <Avatar userId={m.user_id} name={m.user_name} color={m.user_color} />}</span>}
			<div className="min-w-0">
				{!mine && first && <p className="text-sm font-bold mb-0.5 ml-1">{m.user_name ?? 'Ancien membre'}</p>}
				<div className={`rounded-3xl px-4 py-2 text-lg leading-snug whitespace-pre-wrap [overflow-wrap:anywhere] ${mine ? 'bg-primary text-primary-content rounded-br-lg' : 'bg-base-100 rounded-tl-lg'}`} onClick={() => setOpen((v) => !v)}>
					{splitLinks(m.body).map((p, i) => p.href ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="underline" onClick={(e) => e.stopPropagation()}>{p.text}</a> : p.text)}
				</div>
				{open && (
					<p className={`flex items-center gap-2 text-sm text-base-content/65 mt-0.5 mx-1 ${mine ? 'justify-end' : ''}`}>
						{time(m.created_at)}
						{(mine || isAdmin) && <button className="btn btn-ghost btn-sm text-error" onClick={() => ask(mine ? 'Supprimer ton message ?' : `Supprimer le message de ${m.user_name ?? 'cette personne'} ?`, () => remove.mutate())}><Trash2 size={15} /> Supprimer</button>}
					</p>
				)}
			</div>
		</div>
	);
}

function News({ news }: { news: Activity[] }) {
	const [all, setAll] = useState(false);
	const hidden = all ? 0 : news.length - NEWS;
	return (
		<div className="flex flex-col items-center gap-0.5 my-1.5 text-base-content/65 text-center">
			{hidden > 0 && <button className="btn btn-ghost btn-sm font-medium" onClick={() => setAll(true)}>{hidden} autre{hidden > 1 ? 's' : ''} nouvelle{hidden > 1 ? 's' : ''}</button>}
			{(hidden > 0 ? news.slice(-NEWS) : news).map((n) => {
				const to = newsPage(n);
				const line = `${n.user_name ?? 'Quelqu’un'} ${n.summary}`;
				return to ? <Link key={n.id} to={to} className="max-w-full px-2 py-0.5 text-[0.9375rem] leading-snug">{line}</Link> : <p key={n.id} className="px-2 py-0.5 text-[0.9375rem] leading-snug">{line}</p>;
			})}
		</div>
	);
}
