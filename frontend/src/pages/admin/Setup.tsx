import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { get } from '../../lib/api';
import type { Member } from '../../lib/types';
import { Avatar, ErrorBox, Loading } from '../../components/ui';
import { HouseEditor, useHouseSettings } from './HouseTab';
import { InviteButton } from './InviteModal';
import { UserModal } from './UserModal';

/** The two extra screens of the first launch, for the person who sets the house up. */
export function SetupMembers() {
	const members = useQuery({ queryKey: ['users'], queryFn: () => get<Member[]>('/users') });
	const [adding, setAdding] = useState(false);
	return (
		<div className="flex flex-col gap-3">
			{members.isError && <ErrorBox error={members.error} retry={() => members.refetch()} />}
			<ul className="flex flex-col gap-2">
				{members.data?.map((m) => <li key={m.id} className="flex items-center gap-3 paper p-3 text-lg font-medium"><Avatar userId={m.id} avatarAt={m.avatar_at} face={m.face} name={m.name} color={m.color} size="md" /> {m.name}</li>)}
			</ul>
			<InviteButton />
			<button className="btn btn-lg" onClick={() => setAdding(true)}><UserPlus size={20} /> Ajouter une personne</button>
			{adding && <UserModal user={null} onClose={() => setAdding(false)} />}
		</div>
	);
}

export function SetupHouse() {
	const settings = useHouseSettings();
	if (settings.isPending) return <Loading />;
	if (settings.isError) return <ErrorBox error={settings.error} retry={() => settings.refetch()} />;
	return <HouseEditor settings={settings.data} />;
}
