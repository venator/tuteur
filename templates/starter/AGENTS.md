# Instructions for coding agents

The website of __NAME__ (__URL__): an Astro static site, Svelte 5 components rendered without JavaScript, Sveltia CMS at
`/admin/`, served by a Cloudflare Worker. Built on tuteur, the harness of its CMS « Assistant ».

Read before changing anything: `PRODUCT.md` (who the site is for, its facts, what must never be invented) and
`DESIGN.md` (its colours, type and layout).

The CMS has an « Assistant » tab where __OWNER_NAME__ asks a model for changes. That model reads this file and
`PRODUCT.md` as part of its instructions (`src/tuteur/instructions.ts`, after tuteur's own): keep both current and
plain. What tuteur knows of the site is in `src/tuteur/site.ts`.

## Production is `main`

Every push to `main` is built and published. Saves in the CMS are commits on `main` too. Never commit or push to
`main`: work on a branch, whose checks run at each push, and whose preview a person reads before merging it.

## Before handing over a change

```sh
npm run check   # types
npm run build   # the site, in dist/
npm test        # every page at desktop and phone width (Playwright + axe)
```

## Content

- The content is in `src/content/`; the CMS edits it, so keep the file formats it writes.
- A content field exists in two places that change together: its schema (`src/lib/schemas.ts`) and the CMS form
  (`public/admin/config.yml`).
- Facts come from __OWNER_NAME__ only: never invent a phone number, hours, prices, places, people, reviews or quotes.
  When something is missing, leave the field empty or say what is missing in the entry's `note` field.

## Code

- Components (`src/components/`) take plain data as props. The CMS preview keeps them live, so a value worked out from
  a prop is written `const t = $derived(page.title)`: the build refuses the frozen form (`svelte.config.js`).
- The page logic (`src/lib/home.ts`) reads no files: the build (`src/lib/site.ts`) and the previews (`src/preview/`)
  give it the content.
- Follow `DESIGN.md`. No analytics, tracking, cookies or third-party embeds.
