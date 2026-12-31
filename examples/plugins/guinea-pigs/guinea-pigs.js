const show = (id, text) => (document.getElementById(id).textContent = text);
const today = () => new Date().toDateString();

async function showMeal() {
	const meal = await maison.load();
	const fed = meal && new Date(meal.at).toDateString() === today();
	show('state', fed ? 'They have eaten' : 'They are hungry');
	show('who', fed ? `${meal.by}, at ${new Date(meal.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Nobody fed them today.');
}

async function showHay() {
	const items = await maison.read('shopping');
	const listed = items.some((item) => item.name === 'Hay' && !item.checked);
	show('hay', listed ? 'It is on the shopping list.' : 'It is not on the shopping list.');
	document.getElementById('buy').hidden = listed;
}

document.getElementById('feed').addEventListener('click', async () => {
	const { name } = await maison.me();
	await maison.save({ by: name, at: Date.now() });
	await showMeal();
});
document.getElementById('buy').addEventListener('click', async () => {
	await maison.add('shopping', { name: 'Hay' });
	await showHay();
});

showMeal();
showHay();
