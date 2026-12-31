import qrcode from 'qrcode-generator';

export function qrPath(text: string): { size: number; path: string } {
	const qr = qrcode(0, 'M');
	qr.addData(text);
	qr.make();
	const size = qr.getModuleCount();
	const cells = Array.from({ length: size * size }, (_, i) => [i % size, Math.floor(i / size)] as const);
	return { size, path: cells.filter(([x, y]) => qr.isDark(y, x)).map(([x, y]) => `M${x} ${y}h1v1h-1z`).join('') };
}
