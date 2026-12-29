import { Component, type ReactNode } from 'react';

/** A screen that fails must not leave a blank page: in the Android app there is no button to reload it. */
export class Broken extends Component<{ children: ReactNode }, { error: Error | null }> {
	state = { error: null as Error | null };
	static getDerivedStateFromError(error: Error) {
		return { error };
	}
	render() {
		if (!this.state.error) return this.props.children;
		return (
			<div className="min-h-dvh grid place-items-center p-6 text-center">
				<div className="flex flex-col items-center gap-3 max-w-sm">
					<h1 className="text-3xl font-bold">Quelque chose s’est coincé</h1>
					<p>Rien n’est perdu. Recharge la page ; si ça recommence, préviens l’admin de la maison.</p>
					{/* A full load, from the start: the page itself may be what fails. */}
					<a href="/" className="btn btn-primary btn-lg w-full">Recharger</a>
					<code className="text-xs text-base-content/70 break-all">{this.state.error.message}</code>
				</div>
			</div>
		);
	}
}
