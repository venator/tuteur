// A small site made up for tuteur's tests, described as a site describes itself (the starter's src/tuteur/site.ts): a
// pottery workshop's pages in two languages, its settings, and its classes, which the owner adds and takes away.
// Imported first by the tests that need a site, as a site's entry points import theirs.
import { z } from 'astro/zod';
import { useSite, type CodeKind, type Site } from '../src/site';

const LANGS = ['en', 'de'] as const;

/** Each language's addresses: the main language's at the root, the other's under its code. */
const LINKS = {
  en: { home: '/', about: '/about/', classes: '/classes/' },
  de: { home: '/de/', about: '/de/about/', classes: '/de/classes/' },
};
type PageKey = keyof typeof LINKS.en;
const PAGES = Object.keys(LINKS.en) as PageKey[];

const textsSchema = <I extends z.ZodType>(image: () => I) =>
  z.object({ title: z.string().min(1), intro: z.string().default(''), photo: image().optional(), note: z.string().optional() });
const classSchema = <I extends z.ZodType>(image: () => I) =>
  z.object({ name: z.string().min(1), day: z.string().default(''), photo: image().optional(), order: z.number().default(0) });
const settingsSchema = z.object({ name: z.string().min(1), email: z.string().default('') });

/** The design and code the Assistant may change at the design level: the starter's, with pages' routes ([slug]) and runes modules. */
function codeKindOf(path: string): CodeKind | null {
  if (/^src\/components\/(?:[\w-]+\/)*[\w-]+\.svelte$/.test(path)) return 'component';
  if (/^src\/styles\/(?:[\w-]+\/)*[\w-]+\.css$/.test(path)) return 'style';
  if (/^src\/i18n\/[a-z]{2}\.ts$/.test(path)) return 'words';
  if (/^src\/lib\/[\w-]+(?:\.svelte)?\.ts$/.test(path) && !['src/lib/schemas.ts', 'src/lib/site.ts'].includes(path)) return 'logic';
  if (/^src\/(?:pages|layouts)\/(?:[\w[\]-]+\/)*[\w[\]-]+\.astro$/.test(path) && !path.startsWith('src/pages/admin/')) return 'template';
  return null;
}

export const workshop: Site = {
  id: 'workshop',
  url: 'https://www.example.org',
  hosts: /^(www\.)?example\.org$/,
  owner: { name: 'Lou', he: 'he', him: 'him', his: 'his', himself: 'himself' },
  languages: LANGS,
  forge: { kind: 'github', repo: 'workshop/site' },
  ink: '#1d1d1b',
  previews: {
    address: (branch) => `https://${branch.replace(/[^a-zA-Z0-9-]/g, '-').toLowerCase()}-workshop.example.workers.dev/`,
    pattern: /https:\/\/[a-z0-9-]+-workshop\.example\.workers\.dev\/?/g,
  },
  content: {
    collections: {
      pages: { folder: 'src/content/pages', extension: '.yaml', files: ['home', 'about', 'classes'], i18n: true, schema: textsSchema },
      classes: { folder: 'src/content/classes', extension: '.md', i18n: true, schema: classSchema, deletable: true, noun: 'class' },
      settings: { folder: 'src/content/settings', extension: '.yaml', files: ['site'], i18n: false, schema: () => settingsSchema },
    },
    photos: 'src/assets/photos',
    images: 'src/assets/images',
  },
  pages: {
    home: 'home',
    shownOn: { site: 'home' },
    menu: ['home', 'about', 'classes'],
    name: (type) => ({ home: 'Home', about: 'About', classes: 'Classes' })[type] ?? type,
    address: ({ type, lang }) => LINKS[lang as keyof typeof LINKS][type as PageKey] ?? LINKS.en.classes,
    at(address) {
      for (const lang of LANGS) {
        const page = PAGES.find((p) => LINKS[lang][p] === address);
        if (page) return { type: page, slug: page, lang };
      }
      return null;
    },
  },
  code: {
    kindOf: codeKindOf,
    scope: 'What can: the content (src/content/), the components (src/components/), the styles (src/styles/), the words (src/i18n/), the page logic (src/lib/, except schemas.ts and site.ts) and the pages (src/pages/, src/layouts/, except src/pages/admin/).',
  },
  frame: { preview: '/src/preview/pages.ts', sources: async () => ({ SOURCES: {}, FILES: {} }), packages: [] },
  instructions: 'You are the Assistant built into the CMS of https://www.example.org, the website of a pottery workshop.',
  examples: {
    content: 'src/content/pages/en/home.yaml',
    page: 'src/content/pages/en/about.yaml',
    entry: 'src/content/classes/en/wheel.md',
    image: 'src/assets/photos/kiln.jpg',
    photo: 'kiln',
    note: 'Add a field for the price of a class',
    change: 'Set the home page in a larger type',
    facts: 'prices, hours, dates, places, names',
  },
};

/** Gives the site to tuteur, as each entry point of a site does first. */
export const site = useSite(workshop);
