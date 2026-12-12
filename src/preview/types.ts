// What a site's preview module gives tuteur (the CMS's live previews, template.svelte.ts and register.ts, and the
// Assistant's preview frame, assistant/frame/inner.svelte.ts): how its content becomes its pages, in the site's own
// code, so that the previews draw each page as the build does.
import type { Component } from 'svelte';
import type { Lang } from '../site';

/** What Sveltia passes a preview template (https://sveltiacms.app/en/docs/api/preview-templates). */
interface Immutable {
  get(key: string): any;
  toJS(): any;
}
export interface Props {
  entry: Immutable;
  getAsset(path: string): { url: string } | undefined;
  getCollection(collection: string, slug?: string): Promise<any>;
  document: Document;
}

/** What the preview shows: the last complete page (with the site's data for it, `S`), and a note over it. */
export interface State<S extends { lang: string } = { lang: string }> {
  site: S | null;
  props: Record<string, unknown> | null;
  error: string;
  remark: string;
}

/** A page ready to draw (its component's props, the class of <body>), or what is missing first. */
export type Rendered =
  | { site: { lang: string }; props: Record<string, unknown>; className: string; remark: string }
  | { error: string };

/** The site's preview module (for this site, src/preview/pages.ts). */
export interface SitePreview<Content = any> {
  /** Each page: its component (the one the build renders) and its stylesheet. */
  PAGES: Record<string, { component: Component<any>; css: string }>;
  /** Each kind of entry with a preview: its collection, its file in a collection of files, and the page it shows. */
  ENTRY_TYPES: Record<string, { collection: string; file?: string; page: string }>;
  /** The language the preview pane shows. */
  languageOf(p: Props): Lang;
  /** The site's saved content in a language. */
  readContent(p: Props, lang?: Lang): Promise<Content>;
  /** The page an entry shows, as it is now. */
  render(type: string, p: Props, content: Content): Promise<Rendered>;
  /** A page as the site shows it, its frame included (header, footer): props { state, Page }. */
  PreviewPage: Component<any>;
  /** The fonts and styles every page shares, and the note over the preview. */
  commonCss(): string;
  /** Once a page is first drawn (wide maps scrolled to their key area). */
  afterDraw?(root: HTMLElement): void;
  /** What a drawn page must keep whatever the drafts change, as the build checks it: what is missing. */
  invariants?(root: HTMLElement, site: unknown): string[];
}
