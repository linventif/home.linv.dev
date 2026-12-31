import qrcode from 'qrcode-generator';

const QUIET_ZONE = 4;

export function qrPath(text: string): { size: number; path: string } {
	const code = qrcode(0, 'M');
	code.addData(text);
	code.make();
	const count = code.getModuleCount();
	const cells: string[] = [];
	for (let row = 0; row < count; row++) {
		for (let column = 0; column < count; column++) {
			if (code.isDark(row, column)) cells.push(`M${column + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`);
		}
	}
	return { size: count + 2 * QUIET_ZONE, path: cells.join('') };
}

export function QrCode({ text, label }: { text: string; label: string }) {
	const { size, path } = qrPath(text);
	return (
		<svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" className="w-full max-w-72 mx-auto rounded-2xl">
			<path d={`M0 0h${size}v${size}H0z`} fill="#fff" />
			<path d={path} fill="#1b1b1b" />
		</svg>
	);
}
