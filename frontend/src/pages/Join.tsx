import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useAndroidApp } from '../components/AndroidApp';
import { Doorstep, Submit, useAttempt } from '../components/Doorstep';
import { PersonFields, nobody, usernameOf } from '../components/PersonFields';
import { Loading } from '../components/ui';
import { api, get } from '../lib/api';
import { useMe } from '../lib/hooks';
import { appLink, houseHeader } from '../lib/invite';
import { isAndroid, isNativeApp } from '../lib/native';
import { say, sayError } from '../lib/words';
import type { DoorConfig } from './Outside';

export default function Join() {
	const [token] = useState(() => location.hash.slice(1));
	const headers = houseHeader(token);
	const me = useMe();
	const qc = useQueryClient();
	const navigate = useNavigate();
	const { busy, problem, onSubmit, attempt } = useAttempt();
	const [person, setPerson] = useState(nobody);
	const android = useAndroidApp();
	const invite = useQuery({
		queryKey: ['invite', token],
		queryFn: () => api<{ house: string }>('/auth/invite', { body: { invite: token }, headers }),
		enabled: !!token,
		retry: false,
		staleTime: Infinity,
		refetchOnWindowFocus: false,
	});
	const here = useQuery({ queryKey: ['auth-config'], queryFn: () => get<DoorConfig>('/auth/config'), enabled: !!me.data });

	const goHome = async () => {
		navigate('/', { replace: true });
		await qc.resetQueries();
	};
	const join = onSubmit(async () => {
		await api('/auth/join', { body: { invite: token, name: person.name, username: usernameOf(person), password: person.password }, headers });
		await goHome();
	});
	const signIn = () => attempt(async () => {
		if (headers['X-Maison-House']) await api('/houses/enter', { body: { code: headers['X-Maison-House'] } });
		await goHome();
	});

	if (token && invite.isPending) return <Loading />;
	if (!token || invite.isError)
		return (
			<Doorstep title={say('start.title')}>
				<div role="alert" className="alert alert-error alert-soft">{token ? sayError(invite.error) : say('join.missing')}</div>
				<button className="btn btn-lg" onClick={() => void goHome()}>{say('start.back')}</button>
			</Doorstep>
		);
	return (
		<Doorstep title={say('join.title', { house: invite.data!.house })} text={say('join.text')}>
			{isAndroid() && !isNativeApp && (
				<div className="flex flex-col gap-2">
					<a className="btn btn-lg" href={appLink(location.href)}>{say('join.inApp')}</a>
					{android.data && <a className="btn btn-ghost" href="/app/maison.apk" download>{say('join.getApp')}</a>}
				</div>
			)}
			{me.data && <p className="alert alert-warning alert-soft">{say('join.switch', { house: here.data?.app_name ?? me.data.name })}</p>}
			<form onSubmit={join} className="flex flex-col gap-2">
				<PersonFields value={person} onChange={setPerson} />
				{problem}
				<Submit busy={busy}>{say('join.submit')}</Submit>
			</form>
			<button className="btn btn-ghost" onClick={() => void signIn()} disabled={busy}>{say('join.account')}</button>
		</Doorstep>
	);
}
