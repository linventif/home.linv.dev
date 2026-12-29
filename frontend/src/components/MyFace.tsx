import { patch } from '../lib/api';
import { COLORS } from '../lib/format';
import { useAction, useMe } from '../lib/hooks';
import { FacePicker } from './FacePicker';
import { ProfilePhotoActions } from './ProfilePhotoActions';
import { Avatar, ColorPicker, Field } from './ui';

/** Everything about how the others see me: drawing, photo, colour. Saved at each tap. */
export function MyFace() {
	const me = useMe().data!;
	const save = useAction((body: { face?: string; color?: string }) => patch('/account', body), { invalidate: [['me'], ['users']] });
	// The tap shows right away, without waiting for the network.
	const face = save.isPending && save.variables.face !== undefined ? save.variables.face : me.face;
	const color = (save.isPending && save.variables.color) || me.color;
	return (
		<div className="flex flex-col gap-4">
			<div className="flex items-center gap-4">
				<Avatar userId={me.id} name={me.name} color={color} avatarAt={me.avatar_at} face={face} size="xl" />
				<div className="flex flex-col items-start gap-2">
					<ProfilePhotoActions hasPhoto={!!me.avatar_at} />
					{face && <button type="button" className="btn btn-sm btn-ghost" onClick={() => save.mutate({ face: '' })}>{me.avatar_at ? 'Remettre ma photo' : 'Juste mon initiale'}</button>}
				</div>
			</div>
			<FacePicker value={face} color={color} onChange={(f) => save.mutate({ face: f })} />
			<Field label="Ma couleur" hint="Aussi celle de tes trajets et de tes rendez-vous">
				<ColorPicker value={color} onChange={(c) => save.mutate({ color: c })} colors={COLORS} />
			</Field>
		</div>
	);
}
