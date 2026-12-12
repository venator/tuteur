# __NAME__

The website __URL__: an Astro site, edited in the CMS at `/admin/`, with its « Assistant » tab (tuteur).

## Commands

```sh
npm install
npm run dev      # the site locally, http://localhost:4321/
npm run check    # types
npm run build    # the site, in dist/
npm test         # every page, on a computer and on a phone, then the CMS « Assistant »
```

## Before going online

1. Create the repository __REPO__ on __FORGE_NAME__ and push this folder to it.
2. Connect the repository to Cloudflare Workers Builds (build command: `npm run build`, deploy command: `npx wrangler deploy`).
3. Give the Worker the Assistant's keys: `npx wrangler secret put ANTHROPIC_API_KEY` (or `OPENAI_API_KEY`).
4. Check that the previews' address in `src/tuteur/site.ts` (`-__ID__.__ACCOUNT__.workers.dev`) names the workers.dev
   subdomain of the Cloudflare account.
5. Sign in to the CMS (`/admin/`) with a __FORGE_NAME__ access token.

## Languages

The CMS speaks its editor's language, as their browser or its settings choose, and so does its « Assistant » tab,
in English or French. The form's labels are in `public/admin/config.yml`, in English: translate them for an editor who
reads another language.
