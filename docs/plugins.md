# Plugins: add a page to your house

A plugin is a folder with a web page in it. It becomes a tab in one of the rooms, on every phone of the house. No build
step, no server code: HTML, CSS and JavaScript.

Plugins need your own server. A house on a shared server cannot have any.

## Try the example

Who fed the guinea pigs, and is there hay on the shopping list:

```bash
docker compose cp examples/plugins app:/data/
```

Reload the app: **Guinea pigs** is in the attic, next to the notes. To remove a plugin, delete its folder. No restart is
needed, either way.

Without Docker, put the folder in `backend/data/plugins`, or set `PLUGINS_DIR`.

## Write yours

```text
plugins/guinea-pigs/      1 to 30 lowercase letters or dashes
  plugin.json
  index.html
  anything else it needs
```

`plugin.json` says where the page goes, and what it may touch:

| Field | Meaning |
| --- | --- |
| `name` | Name of the tab. 30 characters at most |
| `room` | `agenda`, `shopping`, `todo`, `chat`, `infos` (the attic, by default) or `cars` |
| `reads` | What it can read: `agenda`, `shopping`, `inventory`, `chores`, `issues`, `notes`, `rules`, `cars`, `people` |
| `adds` | What it can add to: `agenda`, `shopping`, `issues`, `notes` |
| `guests` | `true` to show it to guests too. Family only by default |

A plugin that does not appear has a mistake in `plugin.json`: the reason is in `docker compose logs app`.

Two files are always there, without copying them. `maison.css` gives the colours of the house, light and dark.
`maison.js` talks to the house:

```js
const { id, name, color } = await maison.me();
const items = await maison.read('shopping');
const events = await maison.read('agenda', { from: '2026-05-01T00:00:00Z', to: '2026-05-08T00:00:00Z' });
await maison.add('shopping', { name: 'Hay', quantity: '2' });

const saved = await maison.load();       // null the first time
await maison.save({ fedBy: name });      // 64 KB, shared by the whole house, the last one to save wins
```

`read` and `add` give and take the same data as the [API](api.md).

## What a plugin cannot do

It runs in a closed frame, away from the app:

- no access to your session, to the other pages, or to the codes;
- no internet: it cannot send or load anything elsewhere;
- nothing beyond its `plugin.json`, and never more than the person looking at it.

It can still show anything in its own page, such as a false password field. Read a plugin before you install it, or only
take it from someone you trust.

Plugins are not part of the backups: keep a copy of the folder. What they save with `maison.save` is.

## Change the app itself

For more than a page, change the code: see [Development](development.md). To draw the home screen another way, add a style
in `frontend/src/home/styles.ts`.
