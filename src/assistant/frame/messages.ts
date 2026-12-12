// What the Assistant tab and its preview frame say to each other (frame.ts on the tab's side, inner.svelte.ts and
// capture.ts inside the frame). The frame runs the site's code, the model's changes to it included, in an origin of its
// own: it never sees the CMS, its GitHub token or the conversation, only the content to draw and the modules to run, sent
// as messages. It reaches nothing over the network either: the site's images and fonts it needs to make a picture of a
// page come from the tab, which hands out those only.

/** A module compiled for the frame (workshop.ts): CommonJS code, and the module each of its require() calls names. */
export interface Module {
  code: string;
  deps: Record<string, string>;
}

/** The modules the drafts change, by id (« /src/components/Footer.svelte », « /src/styles/home.css?inline »). */
export type Modules = Record<string, Module>;

/** A content file, as Sveltia hands an entry to a preview: its path, its slug and its data. */
export interface Entry {
  path: string;
  slug: string;
  /** In the language shown; in a collection, the main one's (French), as Sveltia gives them. */
  data: Record<string, unknown>;
  /** The entry in its other languages, keyed by language (preview/pages.ts, languageOf). */
  i18n?: Record<string, { data: Record<string, unknown> }>;
}

/**
 * The site's content, drafts included, by collection: what a page is drawn from. A folder's entries as a list; a
 * collection of named files by file.
 */
export type Collections = Record<string, Entry[] | Record<string, Entry>>;

/** One page to draw: the kind of entry it shows, and that entry. */
export interface View {
  type: string;
  entry: Entry;
}

/** The part of the drawn page to make a picture of: an element, by CSS selector, or the whole page. */
export type Zone = { selector: string } | null;

/** A state of the part pictured, as the pointer or the keyboard would put it in: hovered, or reached with Tab. */
export type ForcedState = '' | 'hover' | 'focus';

/** What to picture of the page drawn, and in slices of what height. */
export interface Shot {
  zone: Zone;
  /** The zone hovered or focused (it needs a selector); empty for the page as it is. */
  state: ForcedState;
  /** Where to start, in CSS pixels from the top of the zone. */
  from: number;
  /** The height of a slice, in CSS pixels, and how many slices at most. */
  slice: number;
  slices: number;
}

/**
 * A picture of a drawn page, or of a part of it, in slices from the top: a provider shrinks a picture taller than about
 * 1568 pixels until its text can't be read.
 */
export interface Capture {
  images: Blob[];
  /** The width the page was drawn at, in CSS pixels. */
  width: number;
  /** The height of the zone, and the part of it the slices show, in CSS pixels from its top. */
  height: number;
  start: number;
  end: number;
  /** The page's parts, where they sit and what they are: how the model finds what to look at closer. */
  plan: string[];
}

/** An accessibility rule the drawn page breaks (axe-core), with the elements that break it. */
export interface Violation {
  rule: string;
  /** axe's: minor, moderate, serious or critical. The tests refuse the last two. */
  severity: string;
  help: string;
  elements: { target: string; summary: string }[];
  /** How many elements break it in all; only the first few are listed. */
  count: number;
}

/** A part of the visible page the owner designated, to show the model. */
export interface Designation {
  image: Blob;
  width: number;
  /** What it is, for the model: the element, where it sits, its text. */
  description: string;
}

export type ToFrame =
  /**
   * The modules to run in place of the site's own, until the next set; empty for the site as it is. With them, the
   * drafted text of the site's Tailwind stylesheet, if it has one and it changed.
   */
  | { type: 'modules'; modules: Modules; tailwind?: string }
  /** Draws a page; `top` when it is another page than the last one: back to its top, or to `anchor`. */
  | { type: 'render'; id: number; collections: Collections; view: View; images: Record<string, Blob>; top: boolean; anchor: string }
  /** Draws each page out of sight and says what went wrong, page by page. */
  | { type: 'try'; id: number; collections: Collections; views: (View & { name: string })[]; images: Record<string, Blob> }
  /** Shows a note over the last page drawn: why the preview can't follow the drafts. */
  | { type: 'note'; text: string }
  /** Makes a picture of the page last drawn, or of a part of it. */
  | ({ type: 'capture'; id: number } & Shot)
  /** Lets the owner designate a part of the page with the pointer, or stops it. */
  | { type: 'designate'; enabled: boolean }
  /** Checks the accessibility of the page last drawn, as the tests do. */
  | { type: 'audit'; id: number }
  /** A file of the site the frame asked for (an image, a font), or null if the tab won't give it. */
  | { type: 'resource'; n: number; data: Blob | null };

/** What went wrong on a page tried out of sight. */
export interface Breakdown {
  page: string;
  error: string;
}

export type FromFrame =
  | { type: 'ready' }
  | { type: 'rendered'; id: number; error?: string }
  | { type: 'tried'; id: number; errors: Breakdown[] }
  | { type: 'captured'; id: number; capture?: Capture; error?: string }
  | { type: 'audited'; id: number; violationList?: Violation[]; error?: string }
  /** The owner designated a part of the page, or gave up (Escape), or its picture failed. */
  | { type: 'designated'; designation: Designation | null; error?: string }
  /** The frame needs a file of the site to make a picture: its path (« /_astro/kiln.webp »). */
  | { type: 'resource'; n: number; path: string }
  /** A link of the site clicked in the preview. */
  | { type: 'link'; href: string };

/**
 * The packages a module of the site may import in the preview, besides the site's own files. The frame holds them
 * (inner.svelte.ts); a module importing anything else is refused (workshop.ts). Svelte's legacy and async flags are
 * left out on purpose: the site's components are written with runes.
 */
export const PACKAGES = [
  'svelte',
  'svelte/internal/client',
  'svelte/internal/disclose-version',
  'svelte/internal/init-operations',
  'svelte/reactivity',
  'svelte/store',
  'svelte/events',
  'svelte/transition',
  'svelte/easing',
  'svelte/animate',
  'svelte/motion',
  'astro/zod',
  'marked',
  'tuteur/paths',
] as const;
export type Package = (typeof PACKAGES)[number];
