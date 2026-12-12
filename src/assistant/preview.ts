// What the preview shows, from the Assistant's files (the drafts over main): which page a file is on, the site's pages
// in the order of its menu, in each language, and the content a page is drawn from, sent to the preview frame (frame/),
// which draws it as the CMS preview does, in place of what Sveltia holds: each entry in the main language, with its
// other languages under i18n. What a page is and where it is comes from the site (site.ts, pages and content).
import type { Workspace } from './workspace.svelte';
import { collectionOfType, mainLanguage, pathOf, site, type Lang } from '../site';
import { inLanguage, readData, typeOf } from './content';
import type { Collections, Entry, View } from './frame/messages';

/**
 * A content file's data as Sveltia hands it to a preview: its fields, and a Markdown file's text after its front matter
 * under `body`, as the CMS's body field holds it.
 */
export function entryData(path: string, text: string): Record<string, unknown> {
  const data = readData(path, text);
  if (!path.endsWith('.md') || 'body' in data) return data;
  return { ...data, body: text.replace(/^---\r?\n[\s\S]*?\r?\n---[^\S\r\n]*(?:\r?\n|$)/, '').replace(/^\r?\n/, '') };
}

/** The page shown when nothing has been changed yet: the home page, in the main language. */
export const home = (): string => {
  const h = site().pages.home;
  return pathOf({ type: h, slug: h, lang: mainLanguage() });
};

/** The content file of a page of the site, from its address, in any language; null for any other. */
export function fileOf(address: string): string | null {
  const f = site().pages.at(address);
  return f && pathOf(f);
}

/** The address of the page that shows a file (pageOf), the home page's for any other file: fileOf the other way. */
export function addressOf(path: string): string {
  const s = typeOf(pageOf(path));
  const p = site().pages;
  return s ? p.address(s) : p.address({ type: p.home, slug: p.home, lang: mainLanguage() });
}

/** The page that shows a file, in its language: the shared texts show on the home page, the site's details on Contact… */
export function pageOf(path: string): string {
  const s = typeOf(path);
  const on = s && site().pages.shownOn[s.type];
  if (!s || !on) return path;
  const lang = collectionOfType(on).collection.i18n ? s.lang : mainLanguage();
  return pathOf({ type: on, slug: on, lang });
}

export interface SitePage {
  path: string;
  name: string;
  lang: Lang;
  /** An entry of a collection (a class), rather than one of the fixed pages: its collection. */
  entry?: string;
  /** Its group in the page menu (MenuItem, label). */
  group?: string;
}

/** The folder of a collection's entries in a language. */
const folderOf = (collection: string, lang: Lang) => {
  const c = site().content.collections[collection];
  return c.i18n ? `${c.folder}/${lang}` : c.folder;
};

/**
 * The pages of the site in the order of its menu, a collection's entries (drafts included) where the menu has them, in
 * their order; the main language's site, then each other language's. The names are the main language's menu: the owner
 * reads them.
 */
export async function sitePages(workspace: Workspace): Promise<SitePage[]> {
  const s = site();
  const pages: SitePage[] = [];
  for (const lang of s.languages) {
    for (const item of s.pages.menu) {
      if (typeof item === 'string') {
        pages.push({ path: pathOf({ type: item, slug: item, lang }), name: s.pages.name(item), lang });
        continue;
      }
      const c = s.content.collections[item.collection];
      const entries = await Promise.all(
        workspace
          .listFiles(folderOf(item.collection, lang))
          .filter((f) => f.endsWith(c.extension) && typeOf(f))
          .map(async (f) => {
            const slug = typeOf(f)?.slug ?? f;
            try {
              const d = readData(f, await workspace.read(f));
              return { path: f, name: String(d[item.name] ?? slug), order: Number(d[item.order] ?? 99) };
            } catch {
              return { path: f, name: slug, order: 99 };
            }
          }),
      );
      entries.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
      pages.push(...entries.map(({ path, name }) => ({ path, name, lang, entry: item.collection, group: item.label })));
    }
  }
  return pages;
}

/** A content file's data, or undefined when it doesn't exist or can't be read. */
async function dataOf(workspace: Workspace, path: string): Promise<Record<string, unknown> | undefined> {
  if (!workspace.exists(path)) return undefined;
  return entryData(path, await workspace.read(path));
}

/**
 * A content file as Sveltia hands an entry: in the language `shown` (the main one in a collection), with its other
 * languages under i18n. A file that can't be read throws, in the language shown; in another, it is left out.
 */
async function entry(workspace: Workspace, path: string, shown: Lang = typeOf(path)?.lang ?? mainLanguage()): Promise<Entry> {
  const s = typeOf(path);
  const own = inLanguage(path, shown);
  const i18n: Record<string, { data: Record<string, unknown> }> = {};
  if (s && collectionOfType(s.type).collection.i18n) {
    for (const lang of site().languages) {
      if (lang === shown) continue;
      const data = await dataOf(workspace, inLanguage(path, lang)).catch(() => undefined);
      if (data) i18n[lang] = { data };
    }
  }
  return { path: own, slug: s?.slug ?? '', data: entryData(own, await workspace.read(own)), i18n };
}

/** The site's whole content, drafts included, in the main language with the others under i18n, by collection. */
export async function collectionsOf(workspace: Workspace): Promise<Collections> {
  const s = site();
  const main = mainLanguage();
  const out: Collections = {};
  await Promise.all(
    Object.entries(s.content.collections)
      .filter(([, c]) => c.page !== false)
      .map(async ([name, c]) => {
        if (c.files) {
          const files = await Promise.all(c.files.map((f) => entry(workspace, pathOf({ type: f, slug: f, lang: main }), main)));
          out[name] = Object.fromEntries(c.files.map((f, i) => [f, files[i]]));
          return;
        }
        // Every entry in the main language, each with its other languages; one that can't be read is left out.
        const list = await Promise.all(
          workspace
            .listFiles(folderOf(name, main))
            .filter((f) => f.endsWith(c.extension) && typeOf(f))
            .map((f) => entry(workspace, f, main).catch(() => null)),
        );
        out[name] = list.filter((e) => e !== null);
      }),
  );
  return out;
}

/** The page of a content file: the kind of entry it is, and its data in its language, with the others. */
export async function viewOf(workspace: Workspace, path: string): Promise<View> {
  const s = typeOf(path);
  if (!s) throw new Error(`${path} has no page.`);
  return { type: s.type, entry: await entry(workspace, path) };
}

/** Every page of the site, entries included, named for the model with the menu's names: what a change of code is tried on. */
export async function allViews(workspace: Workspace): Promise<(View & { name: string })[]> {
  const s = site();
  const main = mainLanguage();
  const views = await Promise.all(
    (await sitePages(workspace)).map((p) =>
      viewOf(workspace, p.path)
        .then((v) => {
          const noun = p.entry ? (s.content.collections[p.entry].noun ?? 'entry') : 'page';
          return { ...v, name: `the ${noun} "${p.name}"${p.lang === main ? '' : ` in ${p.lang}`}` };
        })
        .catch(() => null),
    ),
  );
  return views.filter((v) => v !== null);
}

/** The photos added in the conversation, which the site's build doesn't have yet. */
export function photosOf(workspace: Workspace): Record<string, Blob> {
  const photos: Record<string, Blob> = {};
  for (const [path, b] of workspace.drafts) if (b.image && !b.deleted) photos[path] = b.image;
  return photos;
}
