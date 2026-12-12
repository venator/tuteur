import { test, expect } from '@playwright/test';
// The test site, given to tuteur first, as a site's CMS page gives its own.
import { workshop } from './site';
import { editorOf, level, NAMELESS, owner, useEditor, useSite, type Site } from '../src/site';
import { codeKindOf, offered, structureDrafted } from '../src/assistant/rules';
import { editable } from '../src/assistant/content';
import { inPreview } from '../src/assistant/frame/workshop';
import { instructions } from '../src/assistant/instructions';

// The test site with several editors, and a structure level for its maintainers.
const shared: Site = {
  ...workshop,
  editors: [
    { login: 'lou', name: 'Lou', he: 'he', him: 'him', his: 'his', himself: 'himself' },
    { login: 'Camille', name: 'Camille', he: 'she', him: 'her', his: 'her', himself: 'herself', level: 'content' },
  ],
  levels: { maintain: 'structure' },
  code: {
    ...workshop.code,
    structure: { allows: (p) => p === 'src/lib/schemas.ts' || p === 'public/admin/config.yml', scope: 'The schemas and the form.' },
  },
};

const workspace = { read: async (p: string) => `# ${p}`, exists: () => true } as unknown as Parameters<typeof instructions>[0];

test.afterEach(() => {
  useEditor(null);
  useSite(workshop);
});

test('without a list of editors, whoever can write is the owner, at the design level', () => {
  expect(editorOf({ login: 'anyone', name: 'Anyone', role: 'write' })).toEqual({ person: workshop.owner, level: 'design' });
  expect(editorOf({ login: 'anyone', name: 'Anyone', role: 'maintain' }).level).toBe('design');
  expect(owner().name).toBe('Lou');
  expect(level()).toBe('design');
});

test('a site that names nobody: the Assistant speaks of « the editor », with a capital to start a sentence', async () => {
  const nameless: Site = { ...workshop, owner: undefined };
  useSite(nameless);
  expect(owner()).toEqual(NAMELESS);
  expect(editorOf({ login: 'anyone', name: 'Anyone', role: 'write' })).toEqual({ person: NAMELESS, level: 'design' });
  useEditor(editorOf({ login: 'anyone', name: 'Anyone', role: 'write' }));
  const told = await instructions(workspace);
  expect(told).toContain('Tell the editor in a sentence or two what changed');
  expect(told).toContain("The editor's photos are numbered in the order they arrive");
  expect(told).toContain('once they pass they click « Publier »');
  expect(told).not.toMatch(/(^|\. |\n)the editor/);

  // Listed editors may leave out their name, their pronouns, or both.
  useSite({ ...nameless, editors: [{ login: 'camille', level: 'content' }, { login: 'dom', name: 'Dominique' }] });
  expect(editorOf({ login: 'Camille', name: 'Camille', role: 'write' })).toMatchObject({ level: 'content', person: NAMELESS });
  expect(editorOf({ login: 'dom', name: '', role: 'write' })).toMatchObject({ level: 'design', person: { ...NAMELESS, name: 'Dominique' } });
});

test('with editors: each at their level, never above their role; someone not listed at the content level', () => {
  useSite(shared);
  expect(editorOf({ login: 'lou', name: '', role: 'maintain' }).level).toBe('structure');
  expect(editorOf({ login: 'LOU', name: '', role: 'write' }).level).toBe('design');
  expect(editorOf({ login: 'camille', name: '', role: 'maintain' })).toMatchObject({ level: 'content', person: { name: 'Camille', he: 'she' } });
  const stranger = editorOf({ login: 'dom', name: 'Dominique', role: 'maintain' });
  expect(stranger.level).toBe('content');
  expect(stranger.person).toMatchObject({ name: 'Dominique', he: 'they', plural: true });
  expect(editorOf({ login: 'dom', name: '', role: 'write' }).person.name).toBe('dom');
});

test('the files the Assistant may change follow the level, and never tuteur or its description', () => {
  useSite(shared);
  useEditor(editorOf({ login: 'camille', name: '', role: 'write' }));
  expect(codeKindOf('src/components/Footer.svelte')).toBeNull();
  expect(codeKindOf('src/lib/schemas.ts')).toBeNull();
  // What every write and deletion asks first.
  expect(editable('src/components/Footer.svelte')).toBe(false);
  expect(editable('src/content/pages/en/home.yaml')).toBe(true);

  useEditor(editorOf({ login: 'lou', name: '', role: 'write' }));
  expect(codeKindOf('src/components/Footer.svelte')).toBe('component');
  expect(codeKindOf('src/lib/schemas.ts')).toBeNull();

  useEditor(editorOf({ login: 'lou', name: '', role: 'maintain' }));
  expect(codeKindOf('src/components/Footer.svelte')).toBe('component');
  expect(codeKindOf('src/lib/schemas.ts')).toBe('structure');
  expect(codeKindOf('public/admin/config.yml')).toBe('structure');
  expect(editable('src/lib/schemas.ts')).toBe(true);
  expect(editable('src/components/Footer.svelte')).toBe(true);
  // The build alone runs the structure: the preview keeps the site's.
  expect(inPreview('src/lib/schemas.ts')).toBe(false);
  expect(inPreview('src/components/Footer.svelte')).toBe(true);
  // A schema in the drafts: main's rules for the content no longer hold. A document or the form changes none.
  const drafts = (...paths: string[]) => ({ drafts: new Map(paths.map((p) => [p, null])) });
  expect(structureDrafted(drafts('src/lib/schemas.ts'))).toBe(true);
  expect(structureDrafted(drafts('PRODUCT.md', 'public/admin/config.yml', 'src/components/Footer.svelte'))).toBe(false);
  useEditor(editorOf({ login: 'lou', name: '', role: 'write' }));
  expect(structureDrafted(drafts('src/lib/schemas.ts'))).toBe(false);
  useEditor(editorOf({ login: 'lou', name: '', role: 'maintain' }));

  // Even a site allowing them can't open these.
  useSite({ ...shared, code: { ...shared.code, structure: { allows: () => true, scope: '' } } });
  for (const p of ['src/tuteur/site.ts', 'packages/tuteur/src/site.ts', '.gitlab-ci.yml', '.github/workflows/verifications.yml', 'package.json', 'worker/index.ts', 'wrangler.jsonc', 'renovate.json', '.npmrc', 'pnpm-lock.yaml']) {
    expect(codeKindOf(p), p).toBeNull();
    expect(editable(p), p).toBe(false);
  }
});

test('the model is told whom it works with and how far it goes; at the content level, it makes no images', async () => {
  useSite(shared);
  const design = await instructions(workspace);
  expect(design).not.toContain('## What you change with');
  expect(design).toContain('</agents_md>\n\n<product_md>\n# PRODUCT.md\n</product_md>\n');

  useEditor(editorOf({ login: 'camille', name: '', role: 'write' }));
  const content = await instructions(workspace);
  expect(content).toContain('## What you change with Camille');
  expect(content).toContain('You change only the content (src/content/');
  expect(content).toContain('What she asks of them goes to the developer');
  expect(offered('make_image')).toBe(false);
  expect(offered('write_file')).toBe(true);

  useEditor(editorOf({ login: 'dom', name: 'Dominique', role: 'write' }));
  expect(await instructions(workspace)).toContain('What they ask of them');
  expect(await instructions(workspace)).toContain('nothing goes online before they do');

  useEditor(editorOf({ login: 'lou', name: '', role: 'maintain' }));
  const structure = await instructions(workspace);
  expect(structure).toContain("you may change the site's structure with him: The schemas and the form.");
  expect(structure).toContain('leave the developer a note (note_for_developer)');
  expect(structure).toContain('A page taken away leaves its address to a redirect');
  expect(structure).toContain("Keep the site's rules, PRODUCT.md and DESIGN.md, in step with it.");
  expect(offered('make_image')).toBe(true);

  // A site without DESIGN.md, naming its photos by their address: the model is told so, and nothing else.
  useSite({ ...shared, content: { ...shared.content, photos: 'public/images', photoAddress: (f) => f.replace(/^public/, '') } });
  const other = await instructions({ ...workspace, exists: (p: string) => p !== 'DESIGN.md' } as typeof workspace);
  expect(other).toContain("Keep the site's rules, PRODUCT.md and AGENTS.md, in step with it.");
  expect(other).not.toContain('PRODUCT.md and DESIGN.md');
  expect(other).toContain('Then name it in the content file by its address on the site: /images/<name>.jpg from');
  expect(other).not.toContain('by its path from that file');
  // Nor PRODUCT.md: AGENTS.md alone.
  const bare = await instructions({ ...workspace, exists: (p: string): boolean => p === 'AGENTS.md' } as typeof workspace);
  expect(bare).toContain('<agents_md>');
  expect(bare).not.toContain('<product_md>');
});
