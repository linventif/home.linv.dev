(() => {
	const waiting = new Map();
	let last = 0;
	const ask = (action, section, content) =>
		new Promise((resolve, reject) => {
			waiting.set(++last, { resolve, reject });
			parent.postMessage({ maison: 'ask', id: last, action, section, content }, '*');
		});
	addEventListener('message', ({ source, data }) => {
		const asked = source === parent && data?.maison === 'answer' && waiting.get(data.id);
		if (!asked) return;
		waiting.delete(data.id);
		if (data.error) asked.reject(new Error(data.error));
		else asked.resolve(data.value);
	});

	document.documentElement.dataset.theme = location.hash === '#dark' ? 'dark' : 'light';
	const tellHeight = () => parent.postMessage({ maison: 'height', height: document.documentElement.offsetHeight }, '*');
	new ResizeObserver(tellHeight).observe(document.documentElement);

	window.maison = {
		me: () => ask('me'),
		read: (section, period) => ask('read', section, period),
		add: (section, content) => ask('add', section, content),
		load: () => ask('load'),
		save: (content) => ask('save', null, content),
	};
})();
