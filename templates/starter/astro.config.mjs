// @ts-check
import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';
import { writeFile } from 'node:fs/promises';

/**
 * The commit a build comes from, in /version.txt: the CMS « Assistant » tab waits until a branch's preview serves the
 * commit it sent. Cloudflare's builds name it (WORKERS_CI_COMMIT_SHA), GitLab's too (CI_COMMIT_SHA); other builds
 * write no file.
 * @type {import('astro').AstroIntegration}
 */
const version = {
  name: 'version',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const sha = process.env.WORKERS_CI_COMMIT_SHA ?? process.env.CI_COMMIT_SHA;
      if (sha) await writeFile(new URL('version.txt', dir), `${sha}\n`);
    },
  },
};

export default defineConfig({
  site: '__URL__',
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [svelte(), version],
  devToolbar: { enabled: false },
  // The built site, served by `astro preview` for the tests, readable from the Assistant's sandboxed preview frame.
  server: ({ command }) => (command === 'preview' ? { headers: { 'Access-Control-Allow-Origin': '*' } } : {}),
});
