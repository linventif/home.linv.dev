import type { Look, Season } from '../look';

export interface Palette {
	sky: [string, string];
	ink: string;
	ground: [string, string];
	leaves: [string, string];
	roof: string;
	roofEdge: string;
	frame: string;
	glass: string;
	falling: string | null;
}

const DAY: Record<Season, Palette> = {
	winter: { sky: ['#a9c7e6', '#f1f6fa'], ink: '#23314a', ground: ['#f7fbff', '#dfeaf4'], leaves: ['#8a7768', '#a08d7d'], roof: '#c84a37', roofEdge: '#9d3526', frame: '#e9d3b3', glass: '#cfe4f5', falling: '#fff' },
	spring: { sky: ['#8fd6ec', '#fdf3d8'], ink: '#2b2b20', ground: ['#86c862', '#6cb04a'], leaves: ['#ff9cbf', '#ffc6da'], roof: '#d9553f', roofEdge: '#ad3b29', frame: '#ecd3ac', glass: '#9bdcf2', falling: '#ff9cbf' },
	summer: { sky: ['#4fb8ec', '#fdeebf'], ink: '#14303f', ground: ['#a5c95a', '#8bb344'], leaves: ['#2f9e58', '#57c274'], roof: '#d9553f', roofEdge: '#ad3b29', frame: '#ecd3ac', glass: '#8bdcf5', falling: null },
	autumn: { sky: ['#93b6bd', '#f8e4c0'], ink: '#33261c', ground: ['#d0903f', '#b97a30'], leaves: ['#e8742a', '#ffa53d'], roof: '#b8442f', roofEdge: '#8c301f', frame: '#e6cda6', glass: '#cfe0dd', falling: '#e8742a' },
};
const DARK: Record<Season, Partial<Palette>> = {
	winter: { sky: ['#121a42', '#46558f'], ground: ['#b4c4e0', '#93a6c9'], leaves: ['#4b4458', '#5d556b'] },
	spring: { sky: ['#141a48', '#5b4588'], ground: ['#2f6050', '#264f42'], leaves: ['#a35f8d', '#bd7ba4'] },
	summer: { sky: ['#101a4e', '#3f4f98'], ground: ['#2f6148', '#264f3b'], leaves: ['#1f5f4b', '#2b765c'] },
	autumn: { sky: ['#191a40', '#6b4668'], ground: ['#6d4634', '#59382a'], leaves: ['#94502f', '#b0663a'] },
};

export function paletteOf({ season, night }: Look): Palette {
	if (!night) return DAY[season];
	return { ...DAY[season], ...DARK[season], ink: '#fff', roof: '#7d3247', roofEdge: '#5c2338', frame: '#8d7898', glass: '#2b3a78', falling: season === 'winter' ? '#fff' : null };
}
