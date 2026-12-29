import { iconOn } from '../home/look';
import { patch, put } from '../lib/api';
import { APP_ICONS, iconUrl } from '../lib/appIcon';
import { useAction, useMe } from '../lib/hooks';
import { isNativeApp } from '../lib/native';

/** `house`: the admin picks for everyone. Otherwise each person picks for themselves. */
export function IconChoice({ house = false }: { house?: boolean }) {
	const me = useMe().data!;
	const value = (house ? me.house.icon : me.icon) ?? '';
	const save = useAction((icon: string) => (house ? put('/admin/settings', { app_icon: icon }) : patch('/account', { icon })), { invalidate: [['me']] });
	const shown = save.isPending ? save.variables : value;
	const season = iconOn(new Date());
	const inherited = !house && me.house.icon && me.house.icon in APP_ICONS ? me.house.icon : season;
	const options: [string, string, string][] = [['', house || inherited === season ? 'Selon la saison' : 'Celle de la maison', inherited], ...Object.entries(APP_ICONS).map(([id, label]): [string, string, string] => [id, label, id])];
	return (
		<fieldset className="fieldset">
			<legend className="fieldset-legend text-base">Icône de l’appli</legend>
			<div className="grid grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-x-2 gap-y-3">
				{options.map(([id, label, picture]) => (
					<button key={id || 'auto'} type="button" aria-pressed={shown === id} disabled={save.isPending} onClick={() => save.mutate(id)} className="flex flex-col items-center gap-1 text-center text-[0.8125rem] leading-tight">
						<img src={iconUrl(picture)} alt="" className={`size-15 rounded-2xl ${shown === id ? 'outline-3 outline-offset-2 outline-primary' : ''}`} />
						<span className={shown === id ? 'font-bold' : ''}>{label}</span>
					</button>
				))}
			</div>
			{isNativeApp && <p className="label whitespace-normal">L’icône change quand tu quittes l’appli. Si elle disparaît de ton écran d’accueil, remets-la depuis la liste des applis.</p>}
		</fieldset>
	);
}
