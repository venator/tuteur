# tuteur

The harness of a small website that its owner edits themselves: an Astro site with Svelte components, Sveltia CMS at
`/admin/`, and in the CMS an « Assistant » tab where the owner asks a model (Anthropic's or OpenAI's, or one with a
compatible API) for changes to the content, and within limits to the design and the code. The model works on drafts in
the browser, sees each page drawn with them in a sandboxed preview, and the owner publishes through a pull request (a
merge request on GitLab) that the site's checks try first.

A tuteur is a stake a young vine grows along. The site grows; the stake stays.

At 0.0.x, what a site gives it may still change from one version to the next. MIT licence.

## Starting a site

```sh
npx tuteur create my-site --name "My site" --url https://www.example.org --owner Sam --pronouns they \
  --forge gitlab:sam/my-site --account sam
```

makes a small site from `templates/starter`: one page, its settings, the CMS with its previews and its « Assistant »,
the Worker that relays the model, the checks of its forge (GitHub Actions or GitLab CI), Renovate, and its tests. Its
owner, who maintains the repository, works with the Assistant at the structure level: the site grows from there by
conversation. A new kind of content or a new page is then added to its description (`src/tuteur/site.ts`) by the
developer, whom the Assistant leaves a note.

`--owner` and `--pronouns` give the Assistant a name and pronouns for its owner; without them, it calls whoever edits
« the editor », with « they ». `--lang` sets the language of its content (en by default); `--account`, the Cloudflare account whose
workers.dev addresses serve the branches' previews; `--tuteur`, the version of tuteur it depends on.

## Testing a site

`tuteur/testing` opens the CMS offline in a site's own Playwright tests: Sveltia's test backend seeded with the site's
files (`openCms`), its forge answering from them (`fakeForge`), a model whose replies the test writes (`fakeModel`,
`sseAnthropic`), the Assistant's tab and preview (`openAssistant`, `send`, `assistantPreview`). The starter's
`tests/assistant.spec.ts` uses them: a new version of tuteur is tried on the site before it is merged.

## What a site gives it

tuteur imports nothing of the site. The site describes itself once (`Site`, `src/site.ts`) and gives that description
first, with `useSite()`, in each entry point:

- the CMS page (`/admin/`): `useSite()`, then `registerPreviews(CMS, preview)` (`tuteur/preview/register`) with the
  site's preview module, then `registerAssistant(CMS)` (`tuteur/assistant/register`). Sveltia's preview pane is a
  `blob:` document: tuteur gives it the site's address as its `<base>`, so that an address from the site's root
  (`/images/…`) leads to the site;
- the Assistant's preview frame (`/admin/frame/`): `useSite()`, then `useFrameModules()` with the site's built modules
  (an `import.meta.glob` only the site can write), then `tuteur/assistant/frame`;
- the server: `relay()` (`tuteur/relay`) under `/api/assistant/`, with the repository (`ForgeOf`) and the API keys;
- the tests, which import the description before anything else.

The preview frame runs the site's modules as built, and compiles again in the tab each module a draft changes and
each module importing one: such a module can't use `import.meta.glob`, which only the build runs. Keep a glob (the
site's images, say) in a module that imports no component.

Both pages are at `/admin/` and `/admin/frame/`, or `/admin` and `/admin/frame` on a site whose addresses have no
trailing slash (`trailingSlash: 'never'`): the preview frame's address follows the CMS page's, and the test kit's
`openCms` finds which one the site serves.

The description says:

- where the repository is: GitHub or GitLab (`forge`);
- the content: each collection's folder, languages, schema and own checks, which entries have a page, which can be
  deleted, which are named by others (a layout a page names); where photos go, and how the content names one: by its
  path from the content file, or by its address on the site (`photoAddress`);
- the pages: the menu, their addresses, the home page;
- which design and code files the Assistant may change (`code.kindOf`);
- the owner's name and pronouns, if the Assistant is to use them (`owner`: without one, « the editor », with « they »),
  and the other people who edit it (`editors`, `levels`);
- how it is styled beyond plain CSS: its Tailwind stylesheet (`design.tailwind`);
- the site's ink, examples for the tools' descriptions;
- the site's own part of the model's instructions, read after tuteur's.

## Editors and levels

The Assistant goes as far as the person signed in may:

- **content**: the content and its photos only; what they ask of the layout goes to the developer as a note;
- **design**: the design and the code the site allows (`code.kindOf`), besides the content;
- **structure**: also what the site lists in `code.structure` (its schemas, the CMS's form, its pages' routes, its
  PRODUCT.md and DESIGN.md).

The level follows from the person's role on the forge, as the relay finds it: `levels` says what each role gives
(design for both, unless the site says otherwise). A site with several people lists them in `editors`, by their login,
with a level lower than their role gives if need be, and their name and pronouns if the Assistant is to use them
(without, « the editor » and « they »); someone not listed works at the content level. The list lives in the site's description, which the Assistant never changes: nor anything under
`src/tuteur/`, `packages/` or `worker/`, the dependencies and their lockfiles, Renovate's, wrangler's and npm's
settings, the dev shell (`flake.nix`) or the forge's settings, whatever the site allows (`LOCKED` in
`src/assistant/rules.ts`). Nor can it delete `AGENTS.md` or `PRODUCT.md`, which its instructions read.

Each person signed in has their own conversations and work in progress in a browser (« Storage » below). Someone else
signing in on the same page (Sveltia signs out without reloading it) has the page load again, with their level, their
conversations and their drafts.

At the structure level, once a schema is in the drafts, the content is no longer checked against the site's own
schemas (main's, which the tab holds), nor drawn with them: the build does both, after « Check ».

The level is a guard on what the model does, not a permission: whoever can write to the repository can change any file
through the forge itself.

## Tailwind

A site styled with Tailwind, beside its own CSS or instead of it, names its stylesheet (`design.tailwind`, the one with
`@import "tailwindcss"` and `@theme`) and gives the preview frame Tailwind's compiler for the browser and that
stylesheet's text (`useFrameModules({ tailwind: { runtime: () => import('@tailwindcss/browser'), css } })`). The
frame then makes the CSS of the classes the drafts add, with the drafted theme. The colours the model writes in classes
are checked against the theme: none written out (`bg-[#7a6a12]`), and none of Tailwind's own palette once the theme
clears it (`--color-*: initial`).

## Forges

`src/assistant/forge.ts` is what the tab asks of a forge; `github.ts` and `gitlab.ts` answer it. The relay lets in
whoever can write to the repository (GitHub's `push` permission, GitLab's Developer role), and says their role
(`roleOf`: write, or maintain). On GitLab, access through a group the project is shared with counts too.

On GitLab, copy `templates/gitlab/.gitlab-ci.yml` to the site: the Assistant follows its pipeline. GitLab doesn't give
file sizes in its tree, so the model sees none there. A GitLab sign-in through Sveltia lasts two hours and Sveltia
renews it only when its own requests are refused: tuteur takes a token Sveltia renewed, and otherwise tells the person
to reload the page, which has Sveltia renew it. tuteur doesn't renew it itself, which would race Sveltia's renewal.
Updating a branch on GitLab has no compare-and-swap: two tabs saving to the same branch at once may lose one's save.

`templates/renovate.json` keeps a site's dependencies up to date by merge requests, tuteur's own on their own: a new
version of tuteur is how the harness reaches the site.

## Languages

The tab speaks the CMS's language, as Sveltia chooses it (its settings, or else the browser's): English or French,
English for any other. The relay answers in the tab's language, which it names with each request. What a site gives the
tab to show (its `suggestions`, its names for its pages and entries) is in the site's own words, and so is its form
(`public/admin/config.yml`). Another language adds a file to `src/assistant/i18n/`, the models' details in its
language (`src/assistant/models.ts`), and the names `tuteur/testing` looks Sveltia's buttons up by.

## Storage

What the tab keeps in the browser is named after the site's `id` (`my-site-assistant`…): never change a site's id,
or each device forgets its conversations and drafts. The conversations and the work in progress are kept for each
person: the first to open the Assistant in a browser keeps the site's store (`<id>-assistant`, which held everyone's
before tuteur 0.0.1), anyone else has one named after their login (`<id>-assistant.<login>`). Erasing all of
Sveltia's data, in its settings, erases them all.

## From one version to the next

What a site changes when it takes a version:

- **0.0.3:** the preview frame's page is `src/pages/admin/frame.astro` (`/admin/frame/`), formerly `cadre.astro`. The
  tab speaks the CMS's language, English when it isn't French (« Languages »): a site's tests that click the tab's
  buttons or read its messages set their browser's locale (`test.use({ locale: 'fr-FR' })`).

## Developing tuteur

```sh
nix develop          # or direnv: Node and Playwright's Chromium (flake.nix)
npm install
npm run check        # types (svelte-check)
npm test             # tuteur's own tests, without a browser
npm run try-starter  # this checkout packed as npm serves it, on a new site from the starter: its types, build and tests
```

`npm test` runs on a made-up site, `tests/site.ts`, described as a site describes itself: the relay, the providers'
formats, the GitHub and GitLab clients, the levels, the files the Assistant may change, how its preview finds modules,
its colour measures, its search of past conversations, and `npx tuteur create`. The CMS and the Assistant in a browser
are tried by `npm run try-starter`, which makes a site in the system's temporary folder (`TUTEUR_STARTER` to choose
another) and leaves it there. Both run at each push (`.github/workflows/checks.yml`).

To try a change on a site before it is published: `npm pack` here, then in the site
`npm install /path/to/tuteur-<version>.tgz` (put back the version from npm before merging). A site's Preview, built by
its host, only knows versions on npm: publish a pre-release first (`npm version prerelease --preid next`, then
`npm publish --tag next`).

A version is published from `main`: `npm version patch`, `npm publish`, then `git push --follow-tags`. A site with
Renovate (`templates/renovate.json`) gets it as a pull or merge request of its own, which its checks try; another
changes the version of `tuteur` in its `package.json`.
