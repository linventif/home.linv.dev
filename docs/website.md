# The website

`website/` is the home page of `maison.linv.dev`, made with [Astro](https://astro.build): two static pages, English at `/`
and French at `/fr/`. The house at the top is the one of the app, taken from `frontend/src/home`: change it there, and
both follow.

```bash
cd website
bun install
bun run dev      # http://localhost:4321
bun test
bun run build    # checks the types, then writes website/dist
```

- The words are in `src/words/en.json` and `src/words/fr.json`. A test fails when one language is missing something.
- The page has no inline script, because the server forbids them. Everything it loads is under `/_site/`, which browsers
  keep for good.
- The buttons lead to `/create` and `/app/maison.apk`, and two drawings come from `/icons/`: they belong to the app, so
  they only work when the server of the app serves the page.

The Docker image holds the built site in `/app/site`. A server for several houses shows it to visitors who have no house
yet, once `SITE_DIR=/app/site` is set. A server with one house never shows it.
