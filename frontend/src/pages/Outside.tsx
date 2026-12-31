import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QrCode as QrIcon } from 'lucide-react';
import { Doorstep, Submit, useAttempt } from '../components/Doorstep';
import { PersonFields, nobody, usernameOf } from '../components/PersonFields';
import { ErrorBox, Field, Loading } from '../components/ui';
import { ApiError, get, post } from '../lib/api';
import { serverAddress } from '../lib/invite';
import { callNative, isNativeApp } from '../lib/native';
import { say } from '../lib/words';
import Login from './Login';

export interface DoorConfig {
	app_name: string;
	email_login: boolean;
	email_delivery: boolean;
	hosted: boolean;
	house: string | null;
}

type Screen = 'start' | 'create' | 'enter' | 'address';

export default function Outside() {
	const qc = useQueryClient();
	const [choosing, setChoosing] = useState(false);
	const config = useQuery({ queryKey: ['auth-config'], queryFn: () => get<DoorConfig>('/auth/config') });
	if (config.isPending) return <Loading />;
	if (config.isError) return <div className="p-4 max-w-md mx-auto mt-10"><ErrorBox error={config.error} retry={() => config.refetch()} /></div>;
	const { hosted, house } = config.data;
	const leave = async () => {
		if (hosted) await post('/houses/leave');
		setChoosing(true);
		await qc.invalidateQueries({ queryKey: ['auth-config'] });
	};
	if (hosted ? house : !choosing) return <Login onLeave={hosted || isNativeApp ? () => void leave() : undefined} />;
	return <Start hosted={hosted} onBack={hosted ? undefined : () => setChoosing(false)} />;
}

function Start({ hosted, onBack }: { hosted: boolean; onBack?: () => void }) {
	const [screen, setScreen] = useState<Screen>(hosted && location.pathname === '/create' ? 'create' : 'start');
	const back = () => setScreen('start');
	const { problem, attempt } = useAttempt();
	const scan = () => attempt(async () => {
		const { text } = await callNative<{ text?: string }>('house.scan');
		if (text) await callNative('house.open', { url: text });
	});
	if (screen === 'create') return <Create onBack={back} />;
	if (screen === 'enter') return <EnterCode onBack={back} />;
	if (screen === 'address') return <OwnServer onBack={back} />;
	return (
		<Doorstep title={say('start.title')} text={say('start.text')}>
			{hosted && <button className="btn btn-primary btn-xl" onClick={() => setScreen('create')}>{say('start.create')}</button>}
			{isNativeApp && <button className="btn btn-lg" onClick={() => void scan()}><QrIcon size={20} /> {say('start.scan')}</button>}
			{hosted && <button className="btn btn-lg" onClick={() => setScreen('enter')}>{say('start.have')}</button>}
			{isNativeApp && <button className="btn btn-ghost" onClick={() => setScreen('address')}>{say('start.server')}</button>}
			{problem}
			{onBack && <button className="btn btn-ghost" onClick={onBack}>{say('start.back')}</button>}
		</Doorstep>
	);
}

function Create({ onBack }: { onBack: () => void }) {
	const qc = useQueryClient();
	const [house, setHouse] = useState('');
	const [person, setPerson] = useState(nobody);
	const { busy, problem, onSubmit } = useAttempt();
	const create = onSubmit(async () => {
		await post('/houses', { house, name: person.name, username: usernameOf(person), password: person.password });
		await qc.resetQueries();
	});
	return (
		<Doorstep title={say('create.title')}>
			<form onSubmit={create} className="flex flex-col gap-2">
				<Field label={say('create.house')}>
					<input aria-label={say('create.house')} className="input input-lg w-full" value={house} onChange={(e) => setHouse(e.target.value)} placeholder={say('create.houseExample')} maxLength={40} required />
				</Field>
				<PersonFields value={person} onChange={setPerson} />
				{problem}
				<Submit busy={busy}>{say('create.submit')}</Submit>
			</form>
			<p className="text-sm text-base-content/70">{say('create.host', { host: location.host })}</p>
			<button className="btn btn-ghost" onClick={onBack}>{say('start.back')}</button>
		</Doorstep>
	);
}

function EnterCode({ onBack }: { onBack: () => void }) {
	const qc = useQueryClient();
	const [code, setCode] = useState('');
	const { busy, problem, onSubmit } = useAttempt();
	const enter = onSubmit(async () => {
		await post('/houses/enter', { code });
		await qc.invalidateQueries({ queryKey: ['auth-config'] });
	});
	return (
		<Doorstep title={say('start.have')}>
			<form onSubmit={enter} className="flex flex-col gap-2">
				<Field label={say('start.code')} hint={say('start.codeHint')}>
					<input aria-label={say('start.code')} className="input input-lg w-full text-center font-mono tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={12} required />
				</Field>
				{problem}
				<Submit busy={busy}>{say('start.enter')}</Submit>
			</form>
			<button className="btn btn-ghost" onClick={onBack}>{say('start.back')}</button>
		</Doorstep>
	);
}

function OwnServer({ onBack }: { onBack: () => void }) {
	const [address, setAddress] = useState('');
	const { busy, problem, onSubmit } = useAttempt();
	const open = onSubmit(async () => {
		const url = serverAddress(address);
		if (!url) throw new ApiError(400, '', 'bad_address');
		await callNative('house.open', { url });
	});
	return (
		<Doorstep title={say('start.server')}>
			<form onSubmit={open} className="flex flex-col gap-2">
				<Field label={say('start.address')}>
					<input aria-label={say('start.address')} className="input input-lg w-full" inputMode="url" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://home.example.com" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
				</Field>
				{problem}
				<Submit busy={busy}>{say('start.enter')}</Submit>
			</form>
			<button className="btn btn-ghost" onClick={onBack}>{say('start.back')}</button>
		</Doorstep>
	);
}
