// The site as tuteur needs to know it (tuteur/site): its content, its pages, the files the CMS « Assistant » may change,
// who edits it, and the site's part of the Assistant's instructions. Given to tuteur by the CMS page
// (src/pages/admin/index.astro), the Assistant's preview frame (src/pages/admin/frame.astro) and the tests. The
// Assistant never changes this folder: a new kind of content or a new page is added here by hand.
import { useSite, type Site } from 'tuteur/site';
import { homeSchema, settingsSchema } from '../lib/schemas';
import { codeKindOf, SCOPE, structure } from './code';
import { INSTRUCTIONS } from './instructions';
import { FORGE } from './forge';

const LANG = '__LANG__';

/** A branch's preview, built by Cloudflare: <branch>-__ID__.<account>.workers.dev. */
const PREVIEW = '-__ID__.__ACCOUNT__.workers.dev';

export const description: Site = {
  id: '__ID__',
  url: '__URL__',
  hosts: __HOSTS__,
  __OWNER__
  // Whoever maintains the repository may change the site's structure with the Assistant; whoever can write, its design.
  // To let others edit the content only, list them in `editors` (tuteur's README, « Editors and levels »).
  levels: { maintain: 'structure', write: 'design' },
  languages: [LANG],
  forge: FORGE,
  ink: '#1d1d1b',
  previews: {
    address: (branch) =>
      `https://${branch.replace(/[^a-zA-Z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '').toLowerCase()}${PREVIEW}/`,
    pattern: /https:\/\/[a-z0-9-]+-__ID__\.[a-z0-9-]+\.workers\.dev\/?/g,
  },
  content: {
    collections: {
      pages: {
        folder: 'src/content/pages',
        extension: '.yaml',
        files: ['home'],
        i18n: true,
        schema: (image) => homeSchema(image),
      },
      settings: { folder: 'src/content/settings', extension: '.yaml', files: ['site'], i18n: false, schema: () => settingsSchema },
    },
    photos: 'src/assets/photos',
    images: 'src/assets/images',
  },
  pages: {
    home: 'home',
    shownOn: { site: 'home' },
    menu: ['home'],
    name: (type) => (type === 'home' ? 'Home' : type),
    address: () => '/',
    at: (address) => (address === '/' ? { type: 'home', slug: 'home', lang: LANG } : null),
  },
  code: { kindOf: codeKindOf, scope: SCOPE, structure },
  frame: { preview: '/src/preview/pages.ts', sources: () => import('./sources'), packages: [] },
  instructions: INSTRUCTIONS,
  // To offer the editor examples in an empty conversation, in their language:
  // suggestions: ['“Put this photo at the top of the home page.” (with the photo attached)'],
  examples: {
    content: `src/content/pages/${LANG}/home.yaml`,
    page: `src/content/pages/${LANG}/home.yaml`,
    entry: 'src/content/settings/site.yaml',
    image: 'src/assets/photos/<name>.jpg',
    photo: 'front-door',
    note: 'Add a page for the opening hours',
    change: 'Set the home page in a larger type',
    facts: 'prices, hours, dates, places, names',
  },
};

/** Gives the site to tuteur: imported first by each of its entry points. */
export const site = useSite(description);
