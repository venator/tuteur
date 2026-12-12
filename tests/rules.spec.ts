import { test, expect } from '@playwright/test';
// The test site, given to tuteur first, as a site's CMS page gives its own.
import './site';
import { codeProblems, codeKindOf, tailwindProblems, themeColours } from '../src/assistant/rules';
import { dependencies, sheet, resolvePath } from '../src/assistant/frame/workshop';
import { entryData } from '../src/assistant/preview';

// Which design and code files the Assistant may change (src/assistant/rules.ts), and how its preview finds the modules
// and stylesheets a change touches (src/assistant/frame/workshop.ts), without a browser.

test("what the site allows can be changed; tuteur, the site's description, the server and the settings never", () => {
  const allowed = {
    'src/components/Footer.svelte': 'component',
    'src/components/classes/ClassPage.svelte': 'component',
    'src/styles/classes/tour.css': 'style',
    'src/lib/home.ts': 'logic',
    'src/lib/state.svelte.ts': 'logic',
    'src/i18n/fr.ts': 'words',
    'src/pages/index.astro': 'template',
    'src/pages/cours/[slug].astro': 'template',
    'src/layouts/Base.astro': 'template',
  };
  for (const [path, type] of Object.entries(allowed)) expect(codeKindOf(path), path).toBe(type);
  // The site refuses some (its schemas, the CMS page); tuteur refuses the rest whatever the site says.
  const refuses = [
    'src/lib/schemas.ts',
    'src/lib/site.ts',
    'src/pages/admin/index.astro',
    'src/content.config.ts',
    'public/admin/config.yml',
    'tests/pages.spec.ts',
    'astro.config.mjs',
    'AGENTS.md',
    'src/components/Footer.js',
    'src/styles/base.scss',
    'src/tuteur/site.ts',
    'worker/index.ts',
    'package.json',
    '.github/workflows/verifications.yml',
  ];
  for (const path of refuses) expect(codeKindOf(path), path).toBeNull();
});

test('what shows without running: braces, code block, files from other sites', () => {
  expect(codeProblems('src/styles/a.css', '.a { content: "}"; } /* { */')).toEqual([]);
  expect(codeProblems('src/styles/a.css', '.a { .b { color: red; }')).toEqual(['Unbalanced braces { }.']);
  expect(codeProblems('src/pages/a.astro', '---\nconst a = 1;\n<p>{a}</p>')).toEqual(['The code block at the start must close with a "---" line.']);
  expect(codeProblems('src/components/A.svelte', '<a href="https://social.example/workshop">Social</a>')).toEqual([]);
  expect(codeProblems('src/components/A.svelte', '<img src="https://www.example.org/logo.png" alt="" />')).toEqual([]);
  expect(codeProblems('src/components/A.svelte', '<img src="https://pixel.example/p.gif" alt="" />')[0]).toMatch(/^File from another site refused \(<img>\)/);
  expect(codeProblems('src/layouts/Base.astro', '<script src="//cdn.example/a.js"></script>')[0]).toMatch(/\(<script>\)/);
  expect(codeProblems('src/layouts/Base.astro', '<link rel="stylesheet" href="https://fonts.example/css">')[0]).toMatch(/\(<link>\)/);
  const FRAME = 'No new frame (<iframe>): the site embeds nothing more from elsewhere. The frames a file has keep their place.';
  expect(codeProblems('src/components/A.svelte', '<iframe src="/carte/"></iframe>')).toEqual([FRAME]);
  // What the file had before the change stays: a frame, a file from elsewhere. Only what is added is refused.
  const form = '<iframe src="https://forms.example/f" title="Form"></iframe>';
  expect(codeProblems('src/components/A.svelte', '<h1>Sign up</h1>\n' + form, form)).toEqual([]);
  expect(codeProblems('src/components/A.svelte', form + form, form)).toEqual([FRAME]);
  const tiles = '<img src="https://tile.example/1/2/3.png" alt="" />';
  expect(codeProblems('src/components/A.svelte', '<p>Map</p>' + tiles, tiles)).toEqual([]);
  expect(codeProblems('src/components/A.svelte', tiles + '<img src="https://pixel.example/p.gif" alt="" />', tiles)[0]).toMatch(/^File from another site refused/);
});

const SITE = new Set([
  '/src/components/Footer.svelte',
  '/src/preview/template.svelte.ts',
  '/src/lib/typo.ts',
  '/src/styles/page.css',
  '/src/styles/themes/kiln.css',
]);
const exists = (id: string) => SITE.has(id);

test('modules are found as Vite finds them: with or without extension, the allowed packages only', () => {
  expect(resolvePath('../lib/typo', '/src/components/Footer.svelte', exists)).toBe('/src/lib/typo.ts');
  expect(resolvePath('./template.svelte', '/src/preview/pages.ts', exists)).toBe('/src/preview/template.svelte.ts');
  expect(resolvePath('../styles/page.css?inline', '/src/preview/pages.ts', exists)).toBe('/src/styles/page.css?inline');
  expect(resolvePath('svelte/internal/client', '/src/components/A.svelte', exists)).toBe('svelte/internal/client');
  expect(resolvePath('svelte/internal/flags/legacy', '/src/components/A.svelte', exists)).toBeNull();
  expect(resolvePath('lodash', '/src/lib/typo.ts', exists)).toBeNull();
  expect(resolvePath('./absent', '/src/lib/typo.ts', exists)).toBeNull();
});

test('a module depends on what it imports, without the types; a stylesheet, on its @imports', () => {
  const component = `<script lang="ts">
  import type { Site } from '../lib/site';
  import { typo } from '../lib/typo';
  import Pied from './Footer.svelte';
</script>
<p>import x from './rien'</p>`;
  expect(dependencies('/src/components/A.svelte', component, exists).sort()).toEqual(['/src/components/Footer.svelte', '/src/lib/typo.ts']);
  expect(dependencies('/src/styles/page.css', '@import "./themes/kiln.css";\n.a { color: red; }', exists)).toEqual(['/src/styles/themes/kiln.css']);
});

test('a stylesheet as Vite makes it: @imports in place, url() to the built files, nothing from elsewhere', () => {
  const texts: Record<string, string> = {
    '/src/styles/page.css': '@import "./themes/kiln.css";\n.c { color: red; }',
    '/src/styles/themes/kiln.css': '.k { background: url(../../assets/textures/kiln.webp) center; mask: url("data:image/svg+xml,x"); }',
  };
  const files = { '/src/assets/textures/kiln.webp': '/_astro/kiln.H4sH.webp' };
  const read = (id: string) => texts[id];
  expect(sheet('/src/styles/page.css', read, files)).toBe(
    '.k { background: url("/_astro/kiln.H4sH.webp") center; mask: url("data:image/svg+xml,x"); }\n.c { color: red; }',
  );
  texts['/src/styles/themes/kiln.css'] = '.k { background: url(../../assets/missing.webp); }';
  expect(() => sheet('/src/styles/page.css', read, files)).toThrow('src/styles/themes/kiln.css: file not found (../../assets/missing.webp)');
  texts['/src/styles/themes/kiln.css'] = '@import url("https://fonts.example/css");';
  expect(() => sheet('/src/styles/page.css', read, files)).toThrow('stylesheet from another site refused');
  texts['/src/styles/themes/kiln.css'] = '@import "../page.css";';
  expect(() => sheet('/src/styles/page.css', read, files)).toThrow('@import loop');
});

test('with Tailwind, the colours are the theme’s: none written out, none of Tailwind’s palette once the theme clears it', () => {
  const css = `@import "tailwindcss";
@theme {
  --color-*: initial;
  --color-ink: #1f1d1b;
  --color-paper: #f7f3ea;
  --color-red-700: #9b2c2c;
  --font-sans: "Inter", sans-serif;
}`;
  const theme = themeColours(css);
  expect([...theme.colours]).toEqual(['ink', 'paper', 'red-700']);
  expect(theme.only).toBe(true);

  expect(tailwindProblems('<p class="text-ink bg-paper/80 hover:text-red-700 border-t-ink">', theme)).toEqual([]);
  expect(tailwindProblems('<p class="text-lg font-bold shadow-md ring-2 border-2 bg-cover from-ink">', theme)).toEqual([]);
  const [written] = tailwindProblems('<p class="bg-[#7a6a12] text-ink">', theme);
  expect(written).toContain('bg-[#7a6a12]');
  expect(tailwindProblems('<p class="text-[oklch(0.5_0.1_20)]">', theme)).toHaveLength(1);
  // A length in brackets isn't a colour.
  expect(tailwindProblems('<p class="text-[17px] border-[3px]">', theme)).toEqual([]);
  const [outside] = tailwindProblems('<p class="text-red-600 bg-white md:hover:border-sky-500">', theme);
  expect(outside).toContain('text-red-600');
  expect(outside).toContain('bg-white');
  expect(outside).toContain('ink, paper, red-700');

  // A theme that keeps Tailwind's palette: only colours written out are refused.
  const open = themeColours('@import "tailwindcss";\n@theme { --color-ink: #1f1d1b; }');
  expect(open.only).toBe(false);
  expect(tailwindProblems('<p class="text-red-600 bg-ink">', open)).toEqual([]);
  expect(tailwindProblems('<p class="bg-[#fff]">', open)).toHaveLength(1);

  // Blocks inside the theme (@keyframes) don't end it; variables outside it aren't the theme's.
  const nested = themeColours('@theme {\n  --color-a: #000;\n  @keyframes k { 0% { opacity: 0; } }\n  --color-b: #fff;\n}\n.x { --color-c: red; }');
  expect([...nested.colours]).toEqual(['a', 'b']);
});

test('a stylesheet’s @import "tailwindcss" is left to the frame’s Tailwind', () => {
  const css = sheet('/src/styles/global.css', (id) => ({ '/src/styles/global.css': '@import "tailwindcss";\n@theme { --color-ink: #000; }\n' })[id], {});
  expect(css).toBe('\n@theme { --color-ink: #000; }\n');
});

test('a Markdown entry reaches the preview with its text, under body, as Sveltia hands it', () => {
  expect(entryData('src/content/a/en/b.md', '---\ntitle: A title\n---\n\nThe **text**.\n')).toEqual({ title: 'A title', body: 'The **text**.\n' });
  expect(entryData('src/content/a/en/b.md', '---\ntitle: T\n---')).toEqual({ title: 'T', body: '' });
  expect(entryData('src/content/a/en/b.yaml', 'title: T\n')).toEqual({ title: 'T' });
});
