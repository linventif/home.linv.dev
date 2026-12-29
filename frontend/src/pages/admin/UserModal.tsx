import { useState } from 'react';
import { patch, post } from '../../lib/api';
import { COLORS } from '../../lib/format';
import { useAction } from '../../lib/hooks';
import { FacePicker } from '../../components/FacePicker';
import { Choice, ColorPicker, Field, Modal, More } from '../../components/ui';

export interface AdminUserRow {
	id: string;
	username: string;
	group: 'family' | 'extended';
	relation: string | null;
	email: string | null;
	name: string;
	color: string;
	role: 'admin' | 'member';
	disabled: boolean;
	face: string | null;
	has_password: boolean;
	passkeys: number;
	sessions: number;
	created_at: string;
	last_login_at: string | null;
}

/** « Élodie Martin » → « elodie ». */
const loginFor = (name: string) => name.trim().split(/\s+/)[0]!.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9._-]/g, '');

export function UserModal({ user, onClose }: { user: AdminUserRow | null; onClose: () => void }) {
	const [name, setName] = useState(user?.name ?? '');
	const [username, setUsername] = useState<string | null>(user?.username ?? null);
	const [group, setGroup] = useState<AdminUserRow['group']>(user?.group ?? 'family');
	const [relation, setRelation] = useState(user?.relation ?? '');
	const [email, setEmail] = useState(user?.email ?? '');
	const [role, setRole] = useState(user?.role ?? 'member');
	const [color, setColor] = useState(() => user?.color ?? COLORS[Math.floor(Math.random() * COLORS.length)]!);
	const [password, setPassword] = useState('');
	const [face, setFace] = useState<string | null>(user?.face ?? null);
	const login = username ?? loginFor(name);
	const save = useAction(
		() => {
			const body: Record<string, unknown> = { name, username: login, email, role, color, group, relation };
			if (face && face !== user?.face) body.face = face;
			if (password) body.password = password;
			return user ? patch(`/admin/users/${user.id}`, body) : post('/admin/users', body);
		},
		{ invalidate: [['admin'], ['users']], success: user ? 'C’est modifié' : `${name} peut se connecter`, onSuccess: onClose },
	);
	return (
		<Modal open onClose={onClose} title={user ? `Modifier ${user.name}` : 'Ajouter une personne'}>
			<form
				className="flex flex-col gap-1"
				onSubmit={(e) => {
					e.preventDefault();
					save.mutate();
				}}
			>
				<Field label="Son prénom">
					<input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} required />
				</Field>
				<Field label="Son identifiant pour se connecter">
					<input
						className="input w-full"
						value={login}
						onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ''))}
						autoCapitalize="none"
						required
						minLength={2}
						maxLength={32}
						pattern="[a-z0-9._\-]+"
						title="Lettres sans accent, chiffres, point, tiret"
					/>
				</Field>
				<Field label={user ? 'Nouveau mot de passe' : 'Son premier mot de passe'} hint={user ? 'Laisse vide pour ne pas le changer' : '8 caractères minimum. Donne-le-lui de vive voix.'}>
					<input type="text" autoComplete="off" autoCapitalize="none" className="input w-full font-mono" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required={!user} />
				</Field>
				<Choice label="Cette personne" options={[{ value: 'family', label: 'Habite ici' }, { value: 'extended', label: 'Vient de l’extérieur' }]} value={group} onChange={setGroup} />
				<More open={!!user && (role === 'admin' || !!relation || !!email)}>
					<label className="flex items-center gap-3 cursor-pointer min-h-11">
						<input type="checkbox" className="toggle toggle-primary" checked={role === 'admin'} onChange={(e) => setRole(e.target.checked ? 'admin' : 'member')} />
						<span>Peut changer les réglages de la maison</span>
					</label>
					<Field label="Lien">
						<input className="input w-full" value={relation} onChange={(e) => setRelation(e.target.value)} placeholder="mère, coloc, ami…" />
					</Field>
					<Field label="E-mail">
						<input type="email" className="input w-full" value={email} onChange={(e) => setEmail(e.target.value)} />
					</Field>
					<Field label="Couleur">
						<ColorPicker value={color} onChange={setColor} colors={COLORS} />
					</Field>
					<Field label="Sa tête" hint="Pour commencer : cette personne pourra en changer dans son compte.">
						<FacePicker value={face} color={color} onChange={setFace} />
					</Field>
				</More>
				<button className="btn btn-primary btn-lg mt-4" disabled={save.isPending}>
					{user ? 'Enregistrer' : 'Ajouter'}
				</button>
			</form>
		</Modal>
	);
}
