// What tuteur knows of the site it serves. Each entry point (the CMS page, the Assistant's preview frame, a test) gives
// the site's description once, with useSite(), before anything else runs; tuteur's code reads it with site() and imports
// nothing of the site's own. The description says what only the site knows: its content (where each kind of entry is,
// in which languages, with which schema), its pages (their addresses, their menu), which of its files the Assistant may
// change, who edits it, and the site's own part of the Assistant's instructions.
import type { z } from 'astro/zod';
import type { ForgeOf, Role } from './relay';

/** A language code, as the content's folders name them: fr, en. */
export type Lang = string;

/**
 * The image field of a schema, for the file being read: the path written in the file becomes what the reader needs (the
 * build an image, the CMS preview its address, the Assistant a check that the file exists).
 */
export type ImageField = () => z.ZodType;

/** A kind of content: a folder of entries, one file each, or a few named files. */
export interface Collection {
  /** Its folder, from the repository root: src/content/classes. */
  folder: string;
  /** Its files' extension: .md (front matter, then a body) or .yaml. */
  extension: '.md' | '.yaml';
  /** The named files of a collection of fixed files (the page texts), without extension; none for a folder of entries. */
  files?: readonly string[];
  /** Whether each entry exists in every language, in <folder>/<lang>/, rather than once, in <folder>/. */
  i18n: boolean;
  /** The entry's schema, as the build applies it, given the image field for the file being read. */
  schema(image: ImageField): z.ZodType;
  /**
   * False for entries that have no page of their own: another entry names them in one of its fields (`referencedBy`),
   * and is drawn with them.
   */
  page?: boolean;
  /** For entries without a page: the collection whose entries name them, and in which field. */
  referencedBy?: { collection: string; field: string };
  /** Whether the Assistant may delete an entry (it may always add one to a folder). */
  deletable?: boolean;
  /** What one entry is, in English for the model: class, teacher. */
  noun?: string;
  /** Its plural, when not the noun with an s. */
  plural?: string;
  /** For entries without a page: what the model is told to do once one is added (« once its component is in ClassPage.svelte »). */
  whenAdded?: string;
  /**
   * The site's own rules for an entry, beyond its schema: what is wrong, in English for the model, or nothing. `exists`
   * says whether a file is in the repository or the drafts.
   */
  check?(data: Record<string, unknown>, file: { path: string; type: string; exists(path: string): boolean }): string[];
}

/** A content file of a kind that has pages: its kind (a collection, or a named file), its slug, its language. */
export interface ContentFile {
  type: string;
  slug: string;
  lang: Lang;
}

/**
 * An entry of the menu, in its order: a kind of entry with a page of its own, or every entry of a collection, by the
 * field holding its name and the one ordering them, grouped under a label in the Assistant's page menu (Classes).
 */
export type MenuItem = string | { collection: string; name: string; order: string; label: string };

/** Which design and code files the Assistant may change, and what they are. */
export type CodeKind = 'component' | 'style' | 'logic' | 'words' | 'template' | 'structure';

/** The person who edits the site, as the model is told of them: a name and the pronouns its messages use. */
export interface Owner {
  /** Their name, or what the Assistant calls them in lowercase, « the editor » (NAMELESS): cap() starts a sentence. */
  name: string;
  he: string;
  him: string;
  his: string;
  himself: string;
  /** Whether their pronoun takes the verb's plural (they have, they click). */
  plural?: boolean;
}

/**
 * How far the Assistant may go for someone: the content only; the design and code too (components, styles, page logic,
 * words: code.kindOf); or also the site's structure (code.structure: its kinds of content, its pages).
 */
export type Level = 'content' | 'design' | 'structure';

/**
 * Whoever edits a site that names nobody: the Assistant speaks of them as « the editor », and talks to them as the
 * site's language does, without a name.
 */
export const NAMELESS: Owner = { name: 'the editor', he: 'they', him: 'them', his: 'their', himself: 'themselves', plural: true };

/**
 * Someone who edits the site, by their login on the forge, with their level if lower than their role gives, and their
 * name and pronouns if the Assistant is to use them: without a name, « the editor »; without pronouns, « they ».
 */
export interface Editor extends Partial<Owner> {
  login: string;
  level?: Level;
}

/** Someone's role on the repository, as the forge says it (relay.ts, roleOf). */
export type { Role };

export interface Site {
  /** A short name, for what the browser keeps (workshop): never change it, or each device forgets what it kept. */
  id: string;
  /** The site's address in production, without a trailing slash. */
  url: string;
  /** A link to one of these hosts leads into the site (the preview follows it). */
  hosts: RegExp;
  /**
   * The person who edits the site, if the Assistant is to call them by their name. Without one, it speaks of them as
   * « the editor » (NAMELESS): it needs no name to talk to them.
   */
  owner?: Owner;
  /**
   * The people who edit the site, when there are several: the Assistant talks to the one signed in, at their level.
   * Without a list, whoever can write to the repository is the owner. Someone not listed is named as the forge knows
   * them, at the content level.
   */
  editors?: Editor[];
  /** The level each role on the forge gives (Role): design for both unless the site says otherwise. */
  levels?: Partial<Record<Exclude<Role, 'none'>, Level>>;
  /** Its languages, the main one first: the one its owner writes and reads. */
  languages: readonly Lang[];
  /** The site's repository, on GitHub or GitLab: whoever can write to it may use the Assistant. */
  forge: ForgeOf;
  /** The site's text colour (CSS), which the Assistant measures colours against: #1f1d1b. */
  ink: string;
  /** How the site is styled, beyond plain stylesheets. */
  design?: {
    /**
     * The stylesheet that sets up Tailwind (its @import "tailwindcss" and @theme), from the repository root, for a site
     * styled with Tailwind beside or instead of its own CSS: the Assistant checks colours against its theme, and its
     * preview makes the CSS of the classes its drafts add.
     */
    tailwind?: string;
  };
  /** The address of a branch's preview, and how to find one in a comment. */
  previews: { address(branch: string): string; pattern: RegExp };
  content: {
    collections: Record<string, Collection>;
    /** Where photos added by the Assistant go, from the repository root. */
    photos: string;
    /**
     * How a content file names a photo of `photos` (`file`, from the repository root), when it isn't by its path from
     * the content file (../../assets/photos/a.jpg), the default: by its address on the site, for one (/images/a.jpg).
     */
    photoAddress?(file: string): string;
    /** Where the images it makes from the site's own go (textures). */
    images: string;
    /** A file of the site as its owner would name it, in the CMS's language; null to let tuteur name it. */
    label?(path: string): string | null;
  };
  pages: {
    /** The kind of entry of the home page: the page shown when nothing has changed yet. */
    home: string;
    /** The kinds of entry drawn on another's page: the shared texts on the home page, the settings on Contact… */
    shownOn: Record<string, string>;
    /** The pages, in the order of the menu. */
    menu: readonly MenuItem[];
    /** A page's name in the menu, in the main language. */
    name(type: string): string;
    /** The address of an entry's page. */
    address(file: ContentFile): string;
    /** The entry whose page is at an address, in any language; null for none. */
    at(address: string): ContentFile | null;
  };
  code: {
    /** What a design or code file is, or null when the Assistant may not change it. */
    kindOf(path: string): CodeKind | null;
    /** What the model is told of the files it may change, after a refusal. */
    scope: string;
    /**
     * The files only the structure level may change besides (the content's schemas, the CMS's form, the pages'
     * routes, PRODUCT.md and DESIGN.md), and what the model is told of them; none if the site has no structure level.
     */
    structure?: { allows(path: string): boolean; scope: string };
  };
  /** The Assistant's preview frame: the site's code it runs, and the code the drafts change, compiled in the tab. */
  frame: {
    /** The site's preview module (preview/types.ts, SitePreview), by its id from the repository root. */
    preview: string;
    /**
     * The sources of the site's modules (`SOURCES`, as text) and the addresses of its files (`FILES`), by id: the
     * same lists as the modules its frame page gives (frame/modules.ts).
     */
    sources(): Promise<{ SOURCES: Record<string, string>; FILES: Record<string, string> }>;
    /** The packages its modules import beyond tuteur's own (svelte, astro/zod, marked): its fonts' stylesheets… */
    packages: readonly string[];
  };
  /** The site's own part of the Assistant's instructions (Markdown, in English), after tuteur's. */
  instructions: string;
  /**
   * A few requests the empty conversation offers as examples, in the editor's language (« Add the photo I'm sending to
   * the top of the home page. »). Without them, it only asks for one.
   */
  suggestions?: readonly string[];
  /** The site's own words on the Assistant's tools, in English for the model. */
  tools?: {
    /** A sentence or two added to a tool's description, by tool: what the tool is for on this site. */
    notes?: Record<string, string>;
    /** How a stylesheet or an entry names an image make_image has just made (its path from the repository root). */
    madeImage?(path: string): string;
  };
  /** Examples for the descriptions of the Assistant's tools, taken from the site. */
  examples: {
    /** A content file: src/content/pages/en/home.yaml. */
    content: string;
    /** Two pages' content files, for view_page and check_page. */
    page: string;
    entry: string;
    /** An image of the site, for make_image. */
    image: string;
    /** A photo's name, for add_photo. */
    photo: string;
    /** A developer's note's title, for note_for_developer: Add a field for the price of a class. */
    note: string;
    /** A change's title, for run_checks: Set the home page in a larger type. */
    change: string;
    /** The facts only the owner knows, which the Assistant never suggests: prices, hours, places, dates. */
    facts: string;
  };
}

let current: Site | null = null;

/** Gives tuteur the site's description: once, before anything else, in each entry point. */
export function useSite(s: Site): Site {
  current = s;
  return s;
}

/** The site's description; an entry point that forgot useSite() fails here, at once. */
export function site(): Site {
  if (!current) throw new Error('tuteur: no site given (useSite)');
  return current;
}

let editor: { person: Owner; level: Level } | null = null;

/** The person signed in and their level (session.svelte.ts), or none: the owner, at the design level. */
export function useEditor(e: { person: Owner; level: Level } | null) {
  editor = e;
}

/** The person the Assistant is working with (Owner), as the model is told of them: the one signed in. */
export const owner = (): Owner => editor?.person ?? site().owner ?? NAMELESS;

/** How far the Assistant may go for the person signed in. */
export const level = (): Level => editor?.level ?? 'design';

const ORDER: Level[] = ['content', 'design', 'structure'];

/** Who someone signed in is for the Assistant, from their login, name and role on the forge. */
export function editorOf(me: { login: string; name: string; role: Role }): { person: Owner; level: Level } {
  const s = site();
  const byRole: Level = me.role === 'none' ? 'content' : (s.levels?.[me.role] ?? 'design');
  if (!s.editors) return { person: s.owner ?? NAMELESS, level: byRole };
  const listed = s.editors.find((e) => e.login.toLowerCase() === me.login.toLowerCase());
  if (!listed) {
    const person = { name: me.name || me.login, he: 'they', him: 'them', his: 'their', himself: 'themselves', plural: true };
    return { person, level: 'content' };
  }
  const level = ORDER[Math.min(ORDER.indexOf(listed.level ?? byRole), ORDER.indexOf(byRole))];
  // Their pronouns all come from the list, or none: « they ».
  const name = listed.name ?? NAMELESS.name;
  return { person: listed.he ? { ...(listed as Owner), name } : { ...NAMELESS, name }, level };
}

/** A verb after the person's pronoun: has or have, clicks or click. */
export const verb = (o: Owner, one: string, many: string) => (o.plural ? many : one);

/** A word with its first letter in capitals: a pronoun starting a sentence. */
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A language's name in English, for the model: French for fr. */
export const languageName = (lang: Lang): string => new Intl.DisplayNames(['en'], { type: 'language' }).of(lang) ?? lang;

/** The site's main language. */
export const mainLanguage = (): Lang => site().languages[0];

const LANG_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

interface Match {
  collection: string;
  c: Collection;
  type: string;
  slug: string;
  lang: Lang;
}

/** What a path is among the content: its collection, its kind, slug and language; null for any other file. */
function match(path: string): Match | null {
  const s = site();
  for (const [collection, c] of Object.entries(s.content.collections)) {
    if (!path.startsWith(`${c.folder}/`) || !path.endsWith(c.extension)) continue;
    let rest = path.slice(c.folder.length + 1, -c.extension.length).split('/');
    let lang = mainLanguage();
    if (c.i18n) {
      if (rest.length !== 2 || !s.languages.includes(rest[0])) continue;
      lang = rest[0];
      rest = rest.slice(1);
    }
    if (rest.length !== 1) continue;
    const name = rest[0];
    if (c.files) {
      if (c.files.includes(name)) return { collection, c, type: name, slug: name, lang };
    } else if (LANG_SLUG.test(name)) return { collection, c, type: collection, slug: name, lang };
  }
  return null;
}

/**
 * The kind of entry a content file is (a collection's name, or a named file's), its slug and its language (the main
 * one for a file without languages); null for any other file, and for entries without a page of their own.
 */
export function typeOf(path: string): ContentFile | null {
  const m = match(path);
  if (!m || m.c.page === false) return null;
  return { type: m.type, slug: m.slug, lang: m.lang };
}

/** An entry without a page of its own (referencedBy): its collection and slug; null for any other file. */
export function pagelessOf(path: string): { collection: string; slug: string; by: { collection: string; field: string } } | null {
  const m = match(path);
  if (!m || m.c.page !== false || !m.c.referencedBy) return null;
  return { collection: m.collection, slug: m.slug, by: m.c.referencedBy };
}

/** The collection a content file belongs to, by name, with its description; null for any other file. */
export function collectionOf(path: string): { name: string; collection: Collection } | null {
  const m = match(path);
  return m && { name: m.collection, collection: m.c };
}

/** Content: an entry with a page, or one without (referencedBy). */
export const isContent = (path: string): boolean => match(path) !== null;

/** The same content file in another language: en/ for fr/, and back; the path itself for a file without languages. */
export function inLanguage(path: string, lang: Lang): string {
  const m = match(path);
  if (!m || !m.c.i18n) return path;
  return `${m.c.folder}/${lang}/${m.slug}${m.c.extension}`;
}

/** The file of an entry, from its kind, slug and language. */
export function pathOf(f: ContentFile): string {
  for (const [collection, c] of Object.entries(site().content.collections)) {
    const named = c.files?.includes(f.type);
    if (!named && collection !== f.type) continue;
    return `${c.folder}/${c.i18n ? `${f.lang}/` : ''}${named ? f.type : f.slug}${c.extension}`;
  }
  throw new Error(`Unknown kind of entry: ${f.type}`);
}

/** The collection a kind of entry belongs to: its own name for a folder, the collection holding it for a named file. */
export function collectionOfType(type: string): { name: string; collection: Collection } {
  for (const [name, c] of Object.entries(site().content.collections)) {
    if (name === type && !c.files) return { name, collection: c };
    if (c.files?.includes(type)) return { name, collection: c };
  }
  throw new Error(`Unknown kind of entry: ${type}`);
}
