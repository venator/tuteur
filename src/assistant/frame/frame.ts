// The tab's side of a preview frame (inner.svelte.ts runs inside): what it sends, and the answers it waits for. The
// frame is sandboxed (SANDBOX: scripts, and links opening outside it), so it has an origin of its own and talks
// through messages only. It reaches no network: the images and fonts of the site it needs for a picture of a page are
// fetched here, and only those.
import type { Capture, Collections, Designation, FromFrame, Violation, Modules, Breakdown, Shot, ToFrame, View } from './messages';
import { words } from '../i18n';

/**
 * The preview frame's page (the site's src/pages/admin/frame.astro), written as the CMS's page is: /admin/frame/ next
 * to /admin/, /admin/frame next to /admin, on a site whose addresses have no trailing slash (Sveltia's own routes are
 * after the #).
 */
export const frameAddress = () => (location.pathname.endsWith('/') ? '/admin/frame/' : '/admin/frame');
export const SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox';

/** A page or a round of trials taking longer than this is given up: the code drawing it may never end. */
const DELAY = 30_000;
/** A picture of a page: its images and fonts go through the tab first. */
const CAPTURE_DELAY = 90_000;

type Reply = Extract<FromFrame, { id: number }>;

export class Frame {
  private ready: Promise<void>;
  private begin!: () => void;
  private waiting = new Map<number, { ok: (r: Reply) => void; ko: (e: Error) => void; timer: number }>();
  private n = 0;
  private sentOnes: Modules | null = null;
  /** A link of the site clicked in the frame, as a path (« /classes/pottery/#hours »). */
  onLink: (href: string) => void = () => {};
  /** The part of the page the owner designated, null if they gave up, or why its picture failed. */
  onDesignated: (d: Designation | string | null) => void = () => {};
  /** Whether the owner is designating a part of the page: the frame's answer counts only then. */
  private designation = false;

  constructor(readonly element: HTMLIFrameElement) {
    this.ready = new Promise((ok) => (this.begin = ok));
    window.addEventListener('message', this.receive);
  }

  private receive = (e: MessageEvent<FromFrame>) => {
    if (e.source !== this.element.contentWindow || !e.data) return;
    const m = e.data;
    if (m.type === 'ready') {
      // Loaded again (the frame moved in the page): it holds the site as built until it gets the modules again.
      this.sentOnes = null;
      this.begin();
    } else if (m.type === 'link') {
      this.onLink(m.href);
    } else if (m.type === 'resource') {
      void this.provide(m.n, m.path);
    } else if (m.type === 'designated') {
      // The code in the frame could send one by itself: taken only when the owner asked, and only if it holds an image.
      if (!this.designation) return;
      this.designation = false;
      if (typeof m.error === 'string') return this.onDesignated(m.error.slice(0, 300));
      const d = m.designation;
      const valid = d && d.image instanceof Blob && d.image.type.startsWith('image/') && d.image.size < 20e6 && typeof d.description === 'string';
      this.onDesignated(valid ? { image: d.image, width: Number(d.width) || 0, description: d.description.slice(0, 2000) } : null);
    } else {
      const a = this.waiting.get(m.id);
      if (!a) return;
      clearTimeout(a.timer);
      this.waiting.delete(m.id);
      a.ok(m);
    }
  };

  // The frame's origin is opaque: it can't be named, and the frame holds nothing the tab must keep from it.
  private poster(m: ToFrame) {
    this.element.contentWindow?.postMessage(m, '*');
  }

  /**
   * A file of the site the frame needs for a picture: an image or a font, from this site only, never its API. Anything
   * else is refused (null).
   */
  private async provide(n: number, path: string): Promise<void> {
    let data: Blob | null = null;
    try {
      const url = new URL(path, location.origin);
      if (url.origin === location.origin && !url.pathname.startsWith('/api/')) {
        const r = await fetch(url, { credentials: 'omit' });
        const type = r.headers.get('content-type') ?? '';
        if (r.ok && (/^(image|font)\//.test(type) || /\.woff2?$/.test(url.pathname))) data = await r.blob();
      }
    } catch {
      // Refused: the picture shows a gap there.
    }
    this.poster({ type: 'resource', n, data });
  }

  private async ask(m: (id: number) => ToFrame, delay = DELAY): Promise<Reply> {
    await this.ready;
    const id = ++this.n;
    return new Promise((ok, ko) => {
      const timer = window.setTimeout(() => {
        this.waiting.delete(id);
        ko(new Error('the preview stopped answering: the code never finishes drawing the page.'));
      }, delay);
      this.waiting.set(id, { ok, ko, timer });
      this.poster(m(id));
    });
  }

  /** The modules to run from now on (workshop.ts); sent only when they change. */
  async modules(modules: Modules, tailwind?: string): Promise<void> {
    await this.ready;
    if (this.sentOnes === modules && this.sentTailwind === tailwind) return;
    this.sentOnes = modules;
    this.sentTailwind = tailwind;
    this.poster({ type: 'modules', modules, tailwind });
  }
  private sentTailwind: string | undefined;

  /** Draws a page in the frame: what went wrong, if anything. */
  async render(collections: Collections, view: View, images: Record<string, Blob>, top: boolean, anchor: string): Promise<string | undefined> {
    const r = await this.ask((id) => ({ type: 'render', id, collections, view, images, top, anchor }));
    return r.type === 'rendered' ? r.error : undefined;
  }

  /** Draws each page out of sight: what went wrong, page by page. */
  async tryOut(collections: Collections, views: (View & { name: string })[], images: Record<string, Blob>): Promise<Breakdown[]> {
    const r = await this.ask((id) => ({ type: 'try', id, collections, views, images }));
    return r.type === 'tried' ? r.errors : [];
  }

  /** A picture of the page last drawn, or of the element a CSS selector names, in slices. */
  async capture(shot: Shot): Promise<Capture> {
    const r = await this.ask((id) => ({ type: 'capture', id, ...shot }), CAPTURE_DELAY);
    if (r.type !== 'captured' || !r.capture) throw new Error(r.type === 'captured' && r.error ? r.error : "couldn't make the picture.");
    return r.capture;
  }

  /** The accessibility rules the page last drawn breaks, as the tests check them. */
  async audit(): Promise<Violation[]> {
    const r = await this.ask((id) => ({ type: 'audit', id }), CAPTURE_DELAY);
    if (r.type !== 'audited' || !r.violationList) throw new Error(r.type === 'audited' && r.error ? r.error : "couldn't check the page.");
    return r.violationList;
  }

  /** Lets the owner designate a part of the visible page, or stops it; the result comes through onDesignated. */
  async designate(enabled: boolean): Promise<void> {
    await this.ready;
    this.designation = enabled;
    this.poster({ type: 'designate', enabled });
  }

  /** A note over the last page drawn. */
  async note(text: string): Promise<void> {
    await this.ready;
    this.poster({ type: 'note', text });
  }

  close(): void {
    window.removeEventListener('message', this.receive);
    for (const a of this.waiting.values()) {
      clearTimeout(a.timer);
      a.ko(new Error('preview closed.'));
    }
    this.waiting.clear();
  }
}

/** The width and height of a computer's screen and of a phone's, in CSS pixels, as the preview shows them. */
export const SCREENS = { computer: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } } as const;

/** A screen of any width: a phone's height under 600 pixels, a computer's above. */
export const screenOf = (width: number) => ({ width, height: width < 600 ? SCREENS.phone.height : SCREENS.computer.height });

/**
 * A frame out of sight, where the tools try the drafts before keeping them (at a computer's width), or draw a page to
 * show the model (view_page). Transparent behind the CMS rather than hidden or off the screen: Chrome stops drawing a
 * frame of another origin that is, and its images then never load.
 */
export function hiddenFrame(screen: { width: number; height: number } = SCREENS.computer, title = words.preview.trials): Frame {
  const f = document.createElement('iframe');
  // Without a scrollbar (inner.svelte.ts): the page is laid out at the screen's whole width, as on a phone.
  f.src = `${frameAddress()}#out-of-sight`;
  f.setAttribute('sandbox', SANDBOX);
  f.title = title;
  f.tabIndex = -1;
  f.inert = true;
  f.setAttribute('aria-hidden', 'true');
  Object.assign(f.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    zIndex: '-1',
    width: `${screen.width}px`,
    height: `${screen.height}px`,
    border: '0',
    opacity: '0',
    pointerEvents: 'none',
  });
  document.body.append(f);
  return new Frame(f);
}
