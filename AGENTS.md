# Instructions for coding agents

tuteur is the harness of a small website its owner edits: Sveltia CMS with live previews, the CMS « Assistant » tab
where the owner asks a model for changes on drafts, and the relay that holds the API keys. It is an npm package
(`tuteur`) that sites install; `README.md` says what a site gives it and how it works. Read it before changing anything.

## Branches and versions

- Work on a branch and open a pull request; a person merges it, after its checks pass. Don't merge, don't force-push,
  don't rewrite history that is already pushed.
- Versions are published to npm from `main` by a person (README, « Developing tuteur »). Don't publish.
- Sites get a new version as a change of their own (Renovate, or by hand), tried by their checks: a change that a site
  must follow (a new field of `Site`, a renamed export) says so in its commit message and in the README.

## Before handing over a change

```sh
npm run check        # types (svelte-check), warnings included
npm test             # tuteur's own tests, on the made-up site of tests/site.ts
npm run try-starter  # a new site from the starter, with this checkout packed: its types, build and tests
```

If you can't run them, say so: the checks of `.github/workflows/checks.yml` will, at the push. Report what failed,
word for word.

## Code

- tuteur imports nothing of a site: what it knows of one is the description the site gives it (`Site`, `src/site.ts`).
- No real site, person or place in tuteur: not the sites that use it, their people, content or addresses, nor anyone
  else's, in the code, comments, tests, templates, documentation or commit messages. Examples are made up and in
  English, on reserved domains (`example.org`, `.example`, `.test`); the tests use the made-up site of `tests/site.ts`.
  What a site wants shown (its examples of requests, its names for things) it gives in its description.
- The package ships its sources (`src/`, `bin/`, `templates/`), compiled by each site's build: keep `exports` in
  `package.json` the only way in, and `files` the list of what is published.
- `templates/starter/` is what `npx tuteur create` copies, with its `__PLACEHOLDERS__` filled in
  (`bin/tuteur.mjs`); `tests/create.spec.ts` checks none is left. `templates/github/` and `templates/gitlab/` are the
  checks a site runs on its forge.
- Don't add dependencies without a reason stated in the change. Versions pinned on purpose: `@sveltia/cms` (exact, a
  peer dependency: tuteur reaches into Sveltia's page), `@playwright/test` (must match the Chromium of the dev shell,
  `flake.nix`, here and in the starter).
- Comments in sentences rather than fragments; commit messages with a short imperative title, then why the change was
  made.

## Languages

- **English:** the code, its names and comments, the instructions and tool descriptions the model reads, and what its
  tools answer it.
- **The editor's language, kept out of the code:** what people read in the « Assistant » tab, in
  `src/assistant/i18n/<lang>.ts`, and the models' details in `src/assistant/models.ts`, one per language. French text
  is written with ordinary spaces: the tab adds the no-break spaces as it shows it (`src/assistant/typography.ts`).
- **Which one:** the tab speaks the CMS's language (Sveltia's setting, else the browser's), English when it doesn't
  speak it; a language added here is added to the README's « Languages » too.
