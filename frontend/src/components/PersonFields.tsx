import { usernameFor } from '../lib/invite';
import { say } from '../lib/words';
import { Field } from './ui';

export interface Person {
	name: string;
	username: string | null;
	password: string;
}

export const nobody: Person = { name: '', username: null, password: '' };
export const usernameOf = (p: Person) => p.username ?? usernameFor(p.name);

export function PersonFields({ value, onChange }: { value: Person; onChange: (p: Person) => void }) {
	return (
		<>
			<Field label={say('person.name')}>
				<input aria-label={say('person.name')} className="input input-lg w-full" value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} autoComplete="given-name" maxLength={60} required />
			</Field>
			<Field label={say('person.username')}>
				<input aria-label={say('person.username')} className="input input-lg w-full" value={usernameOf(value)} onChange={(e) => onChange({ ...value, username: e.target.value.toLowerCase().replace(/\s/g, '') })}
					autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} minLength={2} maxLength={32} pattern="[a-z0-9._\-]+" required />
			</Field>
			<Field label={say('person.password')} hint={say('person.passwordHint')}>
				<input aria-label={say('person.password')} type="password" className="input input-lg w-full" value={value.password} onChange={(e) => onChange({ ...value, password: e.target.value })} autoComplete="new-password" minLength={8} maxLength={128} required />
			</Field>
		</>
	);
}
