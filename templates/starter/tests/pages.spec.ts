import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Every page of the compiled site.
const pages = ['/'];

for (const path of pages) {
  test(`page ${path}`, async ({ page }) => {
    const answer = await page.goto(path, { waitUntil: 'networkidle' });
    expect(answer?.status(), 'HTTP status').toBe(200);
    // Nothing scrolls sideways, no image is broken or without a description.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => [...document.images].filter((i) => i.naturalWidth === 0).length)).toBe(0);
    expect(await page.locator('img:not([alt])').count()).toBe(0);
    // Nothing comes from another site.
    const others = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => new URL(n).origin !== location.origin));
    expect(others).toEqual([]);
    // `as never`: @axe-core/playwright types the page with a newer Playwright than the one the tests pin.
    const { violations } = await new AxeBuilder({ page: page as never }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
}

test('the CMS page and the Assistant frame are built', async ({ page }) => {
  expect((await page.goto('/admin/'))?.status()).toBe(200);
  expect((await page.goto('/admin/cadre/'))?.status()).toBe(200);
});
