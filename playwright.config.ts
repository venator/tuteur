import { defineConfig } from '@playwright/test';

// tuteur's own tests: plain functions, no browser. The relay that holds the API keys, the adapters of the providers'
// formats, the GitHub and GitLab clients, what the model reads of a failed check's log, its search of past
// conversations, the files it may change at each level and how its preview finds modules, its colour measures, and
// `npx tuteur create`. They run on a made-up site (tests/site.ts). The CMS and the Assistant in a browser are tried on
// a site made from the starter, with its own tests (npm run try-starter).
export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
});
