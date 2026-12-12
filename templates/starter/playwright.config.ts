import { defineConfig } from '@playwright/test';

// Checks the compiled site (npm run build first): every page at desktop and phone width, then the CMS « Assistant ».
export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // channel: Chromium's full build, as `npx playwright install chromium` brings it.
  use: { baseURL: 'http://127.0.0.1:4331', channel: 'chromium' },
  projects: [
    { name: 'desktop', testMatch: /pages\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: 'phone', testMatch: /pages\.spec\.ts/, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    // The CMS and its « Assistant », at a computer's width, where the tab shows the conversation and the preview side by
    // side; after the pages, as under load Sveltia sometimes reloads the entry being edited.
    { name: 'cms', testMatch: /assistant\.spec\.ts/, dependencies: ['desktop', 'phone'], use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    // In the foreground, as the tests' server: Astro would otherwise leave it running in the background.
    command: 'ASTRO_PREVIEW_BACKGROUND=0 npx astro preview --port 4331 --host 127.0.0.1 --ignore-lock',
    url: 'http://127.0.0.1:4331/',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
