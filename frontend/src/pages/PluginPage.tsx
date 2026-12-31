import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router';
import { PageHeader } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { useMe } from '../lib/hooks';
import { callFor, isAsk } from '../lib/plugins';
import { useDark } from '../lib/theme';
import type { Plugin } from '../lib/types';

const TALLEST = 20_000;

export default function PluginPage({ plugins }: { plugins: Plugin[] }) {
	const { id } = useParams();
	const plugin = plugins.find((p) => p.id === id);
	return plugin ? <Frame key={plugin.id} plugin={plugin} /> : <Navigate to="/" replace />;
}

function Frame({ plugin }: { plugin: Plugin }) {
	const me = useMe().data!;
	const dark = useDark();
	const qc = useQueryClient();
	const frame = useRef<HTMLIFrameElement>(null);
	const [height, setHeight] = useState<number>();

	useEffect(() => {
		const answer = async (data: unknown) => {
			if (!isAsk(data)) return;
			const reply = (result: object) => frame.current?.contentWindow?.postMessage({ maison: 'answer', id: data.id, ...result }, '*');
			try {
				if (data.action === 'me') return reply({ value: { id: me.id, name: me.name, color: me.color } });
				const call = callFor(plugin, data);
				const value = await api(call.path, { method: call.method, body: call.body });
				reply({ value });
				if (data.action === 'add') void qc.invalidateQueries();
			} catch (e) {
				reply({ error: errorMessage(e) });
			}
		};
		const listen = ({ source, data }: MessageEvent) => {
			if (!source || source !== frame.current?.contentWindow) return;
			if (data?.maison === 'height' && typeof data.height === 'number') setHeight(Math.min(Math.max(data.height, 0), TALLEST));
			else void answer(data);
		};
		window.addEventListener('message', listen);
		return () => window.removeEventListener('message', listen);
	}, [plugin, me.id, me.name, me.color, qc]);

	return (
		<>
			<PageHeader title={plugin.name} />
			<iframe
				key={String(dark)}
				ref={frame}
				title={plugin.name}
				src={`${plugin.page}${dark ? '#dark' : ''}`}
				sandbox="allow-scripts allow-forms"
				referrerPolicy="no-referrer"
				className="block w-full border-0"
				style={{ height: height ?? '70dvh', colorScheme: dark ? 'dark' : 'light' }}
			/>
		</>
	);
}
