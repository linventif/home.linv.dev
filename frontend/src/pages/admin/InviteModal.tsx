import { useState } from 'react';
import { Copy, QrCode as QrIcon, Send } from 'lucide-react';
import { QrCode } from '../../components/QrCode';
import { useToast } from '../../components/toast';
import { Choice, Modal } from '../../components/ui';
import { del, post } from '../../lib/api';
import { useAction } from '../../lib/hooks';
import { say, sayDate } from '../../lib/words';

interface Invitation {
	id: string;
	url: string;
	expires_at: string;
	uses_left: number;
}

export function InviteButton() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button className="btn btn-primary btn-lg w-full md:w-auto" onClick={() => setOpen(true)}><QrIcon size={20} /> {say('invite.button')}</button>
			{open && <InviteModal onClose={() => setOpen(false)} />}
		</>
	);
}

function InviteModal({ onClose }: { onClose: () => void }) {
	const [group, setGroup] = useState<'family' | 'extended'>('family');
	const [invite, setInvite] = useState<Invitation | null>(null);
	const make = useAction(() => post<Invitation>('/admin/invites', { group }), { onSuccess: setInvite });
	const cancel = useAction((id: string) => del(`/admin/invites/${id}`), { success: say('invite.cancelled'), onSuccess: onClose });
	return (
		<Modal open onClose={onClose} title={say('invite.title')}>
			{invite ? (
				<div className="flex flex-col gap-4 text-center">
					<QrCode text={invite.url} label={say('invite.qr')} />
					<p className="text-lg">{say('invite.scan')}</p>
					<ShareLink url={invite.url} />
					<p className="text-sm text-base-content/70">{say('invite.valid', { people: invite.uses_left, date: sayDate(invite.expires_at) })}</p>
					<button className="btn btn-ghost" disabled={cancel.isPending} onClick={() => cancel.mutate(invite.id)}>{say('invite.cancel')}</button>
				</div>
			) : (
				<div className="flex flex-col gap-4">
					<Choice label={say('invite.who')} options={[{ value: 'family', label: say('invite.family') }, { value: 'extended', label: say('invite.extended') }]} value={group} onChange={setGroup} />
					<button className="btn btn-primary btn-lg" disabled={make.isPending} onClick={() => make.mutate()}>{say('invite.make')}</button>
				</div>
			)}
		</Modal>
	);
}

function ShareLink({ url }: { url: string }) {
	const toast = useToast();
	const copy = async () => {
		await navigator.clipboard.writeText(url);
		toast(say('invite.copied'));
	};
	if ('share' in navigator) return <button className="btn" onClick={() => void navigator.share({ url }).catch(() => {})}><Send size={18} /> {say('invite.share')}</button>;
	return <button className="btn" onClick={() => void copy()}><Copy size={18} /> {say('invite.copy')}</button>;
}
