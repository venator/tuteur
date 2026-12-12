// What each kind of entry shows in the previews (Sveltia's pane, and the « Assistant » tab's), and how: the site's
// content as the CMS holds it, the entry being edited in place of its saved version, then the same steps as the build
// (src/lib/schemas.ts, then the page's data function) and the same components.
import { z } from 'astro/zod';
import type { Props, Rendered } from 'tuteur/preview/types';
import base from '../styles/base.css?inline';
import homeCss from '../styles/home.css?inline';
import HomePage from '../components/HomePage.svelte';
import { homeSchema, settingsSchema } from '../lib/schemas';
import { prepareHome, type Site } from '../lib/home';
import { imageField } from './images';

export { default as PreviewPage } from './PreviewPage.svelte';

const LANG = '__LANG__';

/** Each page: its component (the one the build renders) and its stylesheet. */
export const PAGES = {
  home: { component: HomePage, css: homeCss },
};

/** The entries with a preview, by the name Sveltia looks their template up with, and the page each one shows. */
export const ENTRY_TYPES = {
  home: { collection: 'pages', file: 'home', page: 'home' },
  site: { collection: 'settings', file: 'site', page: 'home' },
} satisfies Record<string, { collection: string; file?: string; page: keyof typeof PAGES }>;
type EntryType = keyof typeof ENTRY_TYPES;

/** The note over the preview, in the site's colours. */
const note = `.preview-note { position: sticky; top: 0; z-index: 100; margin: 0; padding: 10px var(--gutter);
  background: var(--paper); color: var(--accent); border-bottom: 1px dashed currentColor; }`;

/** The styles every page shares, and the note. */
export const commonCss = () => base + note;

const toPlain = (x: any) => (x && typeof x.toJS === 'function' ? x.toJS() : x);
/** A saved entry's data in a language: the CMS keeps the main language's under data, the others' under i18n. */
const dataIn = (e: any, lang: string) => (lang === LANG ? (e?.i18n?.[lang]?.data ?? e?.data) : e?.i18n?.[lang]?.data);

/** The language the preview pane shows. */
export function languageOf(_p: Props): string {
  return LANG;
}

interface Content {
  lang: string;
  settings: z.output<typeof settingsSchema>;
  home: Record<string, any>;
}

/** The site's saved content in a language. */
export async function readContent(p: Props, lang: string = languageOf(p)): Promise<Content> {
  const [settings, home] = await Promise.all([p.getCollection('settings', 'site').then(toPlain), p.getCollection('pages', 'home').then(toPlain)]);
  const data = dataIn(home, lang);
  if (!data) throw new Error(`src/content/pages/${lang}/home.yaml is missing.`);
  return {
    lang,
    settings: settingsSchema.parse(dataIn(settings, LANG) ?? {}),
    home: homeSchema(imageField(home?.path || `src/content/pages/${lang}/home.yaml`)).parse(data),
  };
}

/** The entry being edited, checked with its schema; or what to fill in first. */
function check<T>(schema: z.ZodType<T>, raw: unknown): { data: T } | { error: string } {
  const r = schema.safeParse(raw);
  if (r.success) return { data: r.data };
  const first = r.error.issues[0];
  return { error: `Preview waiting: the field “${first.path.join(' › ')}” needs filling in or correcting.` };
}

/** The page the entry shows, as it is now. */
export async function render(type: EntryType, p: Props, c: Content): Promise<Rendered> {
  const raw = toPlain(p.entry).data ?? {};
  const path: string = p.entry.get('path') || '';
  let { settings, home } = c;
  if (type === 'site') {
    const v = check(settingsSchema, raw);
    if ('error' in v) return v;
    settings = v.data;
  } else {
    const v = check(homeSchema(imageField(path || `src/content/pages/${c.lang}/home.yaml`, (f) => p.getAsset(f))), raw);
    if ('error' in v) return v;
    home = v.data;
  }
  const site: Site = { lang: c.lang, name: settings.name, email: settings.email };
  return { site, props: { page: prepareHome(home as Parameters<typeof prepareHome>[0]) }, className: '', remark: '' };
}
