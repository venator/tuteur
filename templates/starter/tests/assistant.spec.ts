import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { assistantPreview, fakeForge, fakeModel, listFiles, openAssistant, openCms, send, sseAnthropic } from 'tuteur/testing';
import { FORGE } from '../src/tuteur/forge';

// The CMS « Assistant » on this site, offline: Sveltia's test backend, a forge answering from the files on disk, and a
// model whose replies are written here. Checks that tuteur works on this site, after each of its updates.
test.use({ locale: 'fr-FR' });

const HOME = 'src/content/pages/__LANG__/home.yaml';
const COMPONENT = 'src/components/HomePage.svelte';

test('the Assistant changes the home page, then its component, and its preview shows both', async ({ page }) => {
  test.setTimeout(90_000);
  await fakeForge(page, FORGE, [...listFiles('src'), 'public/admin/config.yml', 'AGENTS.md', 'PRODUCT.md', 'DESIGN.md']);
  const text = readFileSync(HOME, 'utf8').replace(/^title: .*$/m, 'title: Un titre essayé');
  const component = readFileSync(COMPONENT, 'utf8').replace(/(<h1\b[^>]*>.*<\/h1>)/, '$1\n  <p>Un composant essayé</p>');
  const bodies = await fakeModel(page, [
    sseAnthropic([{ tool: 'write_file', id: 't1', entry: { path: HOME, content: text } }]),
    sseAnthropic([{ text: 'Le titre de la page d’accueil a changé.' }]),
    sseAnthropic([{ tool: 'write_file', id: 't2', entry: { path: COMPONENT, content: component } }]),
    sseAnthropic([{ text: 'Une ligne de plus sous le titre.' }]),
  ]);
  await openCms(page);
  await openAssistant(page);
  await send(page, 'Essayez un autre titre.');
  await expect(page.getByText('Le titre de la page d’accueil a changé.')).toBeVisible({ timeout: 30_000 });
  const preview = assistantPreview(page);
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText('Un titre essayé', { timeout: 15_000 });
  expect(JSON.stringify(bodies[0].system)).toContain("You talk with __OWNER_NAME__");

  // A change of code: compiled in the tab, tried on every page, then drawn.
  await send(page, 'Ajoutez une ligne sous le titre.');
  await expect(page.getByText('Une ligne de plus sous le titre.')).toBeVisible({ timeout: 30_000 });
  expect(JSON.stringify(bodies[3].messages.at(-1))).toContain('Saved in the draft');
  await expect(preview.getByText('Un composant essayé')).toBeVisible({ timeout: 15_000 });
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
      sseAnthropic([{ text: 'C’est noté dans la description du site.' }]),
      sseAnthropic([{ tool: 'write_file', id: 't2', entry: { path: SCHEMAS, content: schemas } }]),
      sseAnthropic([{ tool: 'write_file', id: 't3', entry: { path: HOME, content: home } }]),
      sseAnthropic([{ text: 'Le champ est renommé.' }]),
    ],
    'maintain',
  );
  await openCms(page);
  await openAssistant(page);
  await send(page, 'Notez ceci dans la description du site.');
  await expect(page.getByText('C’est noté dans la description du site.')).toBeVisible({ timeout: 30_000 });
  expect(JSON.stringify(bodies[0].system)).toContain("you may change the site's structure");
  expect(JSON.stringify(bodies[1].messages.at(-1))).toContain("The preview doesn't run the site's structure");

  await send(page, 'Renommez le titre de l’accueil.');
  await expect(page.getByText('Le champ est renommé.')).toBeVisible({ timeout: 30_000 });
  expect(JSON.stringify(bodies[3].messages.at(-1))).toContain("The preview doesn't run the site's structure");
  // Main's rule, which wants a title, no longer holds: the build checks the content against the drafted one.
  expect(JSON.stringify(bodies[4].messages.at(-1))).not.toContain('Refused');
});
