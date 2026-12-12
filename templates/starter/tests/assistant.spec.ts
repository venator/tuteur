import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { assistantPreview, fakeForge, fakeModel, listFiles, openAssistant, openCms, send, sseAnthropic } from 'tuteur/testing';
import { FORGE } from '../src/tuteur/forge';

// The CMS « Assistant » on this site, offline: Sveltia's test backend, a forge answering from the files on disk, and a
// model whose replies are written here. Checks that tuteur works on this site, after each of its updates.
test.use({ locale: 'en-GB' });

const HOME = 'src/content/pages/__LANG__/home.yaml';
const COMPONENT = 'src/components/HomePage.svelte';

test('the Assistant changes the home page, then its component, and its preview shows both', async ({ page }) => {
  test.setTimeout(90_000);
  await fakeForge(page, FORGE, [...listFiles('src'), 'public/admin/config.yml', 'AGENTS.md', 'PRODUCT.md', 'DESIGN.md']);
  const text = readFileSync(HOME, 'utf8').replace(/^title: .*$/m, 'title: Another title');
  const component = readFileSync(COMPONENT, 'utf8').replace(/(<h1\b[^>]*>.*<\/h1>)/, '$1\n  <p>A line from a component</p>');
  const bodies = await fakeModel(page, [
    sseAnthropic([{ tool: 'write_file', id: 't1', entry: { path: HOME, content: text } }]),
    sseAnthropic([{ text: "The home page's title has changed." }]),
    sseAnthropic([{ tool: 'write_file', id: 't2', entry: { path: COMPONENT, content: component } }]),
    sseAnthropic([{ text: 'One more line under the title.' }]),
  ]);
  await openCms(page);
  await openAssistant(page);
  await send(page, 'Try another title.');
  await expect(page.getByText("The home page's title has changed.")).toBeVisible({ timeout: 30_000 });
  const preview = assistantPreview(page);
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText('Another title', { timeout: 15_000 });
  expect(JSON.stringify(bodies[0].system)).toContain("You talk with __OWNER_NAME__");

  // A change of code: compiled in the tab, tried on every page, then drawn.
  await send(page, 'Add a line under the title.');
  await expect(page.getByText('One more line under the title.')).toBeVisible({ timeout: 30_000 });
  expect(JSON.stringify(bodies[3].messages.at(-1))).toContain('Saved in the draft');
  await expect(preview.getByText('A line from a component')).toBeVisible({ timeout: 15_000 });
});

test('whoever maintains the repository changes the structure too: a document, then a field renamed', async ({ page }) => {
  test.setTimeout(90_000);
  await fakeForge(page, FORGE, [...listFiles('src'), 'public/admin/config.yml', 'AGENTS.md', 'PRODUCT.md', 'DESIGN.md']);
  const product = readFileSync('PRODUCT.md', 'utf8') + '\nA line added in a test.\n';
  // The home page's title renamed heading: its rule first, then the content under the new rule.
  const SCHEMAS = 'src/lib/schemas.ts';
  const schemas = readFileSync(SCHEMAS, 'utf8').replace('    title: z.string().min(1),', '    heading: z.string().min(1),');
  const home = readFileSync(HOME, 'utf8').replace(/^title:/m, 'heading:');
  const bodies = await fakeModel(
    page,
    [
      sseAnthropic([{ tool: 'write_file', id: 't1', entry: { path: 'PRODUCT.md', content: product } }]),
      sseAnthropic([{ text: "It's noted in the site's description." }]),
      sseAnthropic([{ tool: 'write_file', id: 't2', entry: { path: SCHEMAS, content: schemas } }]),
      sseAnthropic([{ tool: 'write_file', id: 't3', entry: { path: HOME, content: home } }]),
      sseAnthropic([{ text: 'The field is renamed.' }]),
    ],
    'maintain',
  );
  await openCms(page);
  await openAssistant(page);
  await send(page, "Note this in the site's description.");
  await expect(page.getByText("It's noted in the site's description.")).toBeVisible({ timeout: 30_000 });
  expect(JSON.stringify(bodies[0].system)).toContain("you may change the site's structure");
  expect(JSON.stringify(bodies[1].messages.at(-1))).toContain("The preview doesn't run the site's structure");

  await send(page, "Rename the home page's title.");
  await expect(page.getByText('The field is renamed.')).toBeVisible({ timeout: 30_000 });
  expect(JSON.stringify(bodies[3].messages.at(-1))).toContain("The preview doesn't run the site's structure");
  // Main's rule, which wants a title, no longer holds: the build checks the content against the drafted one.
  expect(JSON.stringify(bodies[4].messages.at(-1))).not.toContain('Refused');
});
