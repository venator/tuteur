// Inside the preview frame: pictures of the drawn page, for the model (view_page, tools.ts) and for the owner, who designates
// a part of it with the pointer. modern-screenshot redraws the page as an image: it copies each element with its
// computed style into an SVG, which the browser draws on a canvas. That SVG loads nothing by itself: the images and
// fonts go in as data. The frame reaches no network (inner.svelte.ts), so the site's files come from the tab, which
// hands out its images and fonts only; the drafts' photos are this frame's own blob: addresses.
import type { Capture, Designation, FromFrame, ForcedState, Shot } from './messages';

/** A transparent pixel, for an image that can't be had: the picture shows a gap rather than failing. */
const EMPTY = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/** A file waited for from the tab longer than this is done without. */
const WAIT = 20_000;
/**
 * The page's own images waited for, at most, before its picture is made: the picture takes them from the tab anyway,
 * but an image that has loaded is the one the page chose (srcset, <picture>).
 */
const LOADING = 5_000;

/** What stays out of the pictures: what designates a part of the page, and where the default styles are read. */
const OUT_OF_CAPTURE = 'data-no-capture';

/**
 * Where modern-screenshot reads the browser's default styles, to write in the picture only what differs from them. It
 * would make a frame for that, but a frame made inside this sandboxed one has an origin of its own: out of reach. A
 * shadow root keeps the page's styles out the same way, and inherits nothing from them (all: initial).
 */
function template(): HTMLIFrameElement {
  const hostName = document.createElement('div');
  hostName.setAttribute(OUT_OF_CAPTURE, '');
  hostName.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; overflow: hidden';
  document.documentElement.append(hostName);
  const root = hostName.attachShadow({ mode: 'open' });
  const fake = {
    contentWindow: {
      document: {
        body: root,
        createElement: (name: string) => document.createElement(name),
        createElementNS: (ns: string, name: string) => document.createElementNS(ns, name),
      },
      getComputedStyle: (e: Element, pseudo?: string | null) => getComputedStyle(e, pseudo),
    },
    remove: () => hostName.remove(),
  };
  return fake as unknown as HTMLIFrameElement;
}

const asData = (b: Blob) =>
  new Promise<string>((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => ko(r.error);
    r.readAsDataURL(b);
  });

/** The text an element shows, its blocks apart (« Our classes · Find us »), shortened. */
function textOf(e: Element, max: number): string {
  const raw = e instanceof HTMLElement ? e.innerText : (e.textContent ?? '');
  const t = raw
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' · ');
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/** An element as the model can find it in the components: its tag, id and classes, without Svelte's own. */
function name(e: Element): string {
  const classes = [...e.classList].filter((c) => !c.startsWith('svelte-'));
  return e.tagName.toLowerCase() + (e.id ? `#${e.id}` : '') + classes.map((c) => `.${c}`).join('');
}

/** An element and its last ancestors, as the model can find them in the components (« main > section.intro > h1 »). */
function path(e: Element): string {
  const names: string[] = [];
  for (let x: Element | null = e; x && x !== document.body && names.length < 5; x = x.parentElement) names.unshift(name(x));
  return `the element ${names.join(' > ')}`;
}

/** Where an element sits, how far down the page, and what it says or shows. */
function describe(e: Element): string {
  const top = Math.round(e.getBoundingClientRect().top + scrollY);
  const text = textOf(e, 240);
  const alt = e instanceof HTMLImageElement ? e.alt : e.querySelector('img[alt]')?.getAttribute('alt');
  return [
    `${path(e)}, ${top} px from the top of the page`,
    text && `text "${text}"`,
    alt && `image "${alt}"`,
  ]
    .filter(Boolean)
    .join(' ; ');
}

/** How the plan names a part of the page: its first heading, its label, or its first words. */
function title(e: Element): string {
  const title = e.matches('h1, h2, h3, h4') ? e : e.querySelector('h1, h2, h3, h4');
  if (title) return textOf(title, 60);
  return e.getAttribute('aria-label') ?? textOf(e, 60);
}

/**
 * The parts of an element (of the page: its header, the parts of its main, its footer), with where they sit from the
 * top of the page: the model looks closer at one with its selector.
 */
function plan(root: Element, notes = new Map<Element, string>()): string[] {
  const parts = [...root.children].flatMap((e) => (e.tagName === 'MAIN' ? [e, ...e.children] : [e]));
  const lines = parts
    .filter((e) => !e.hasAttribute(OUT_OF_CAPTURE) && !['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE'].includes(e.tagName))
    .map((e) => ({ e, r: e.getBoundingClientRect() }))
    .filter(({ r }) => r.height > 0 && r.width > 0)
    .slice(0, 40)
    .map(({ e, r }) => {
      const t = title(e);
      const note = notes.get(e);
      return `${name(e)}: ${Math.round(r.top + scrollY)}–${Math.round(r.bottom + scrollY)} px${t ? ` ("${t}")` : ''}${note ? `, ${note}` : ''}`;
    });
  // A noted element deeper than the parts listed, on a line of its own.
  for (const [e, note] of notes) if (!parts.includes(e) && root.contains(e)) lines.push(`${name(e)}: ${note}`);
  return lines;
}

/**
 * The page's fixed elements (the phone's action bar) set at the end of the page, or at its top, as a visitor sees them
 * there: a picture of the whole page has no screen, and they would sit where the frame's bottom happens to be, half-way
 * down. What it says of them for the plan, and what puts them back.
 */
function placeFixed(): { notes: Map<Element, string>; putBack(): void } {
  const height = document.documentElement.scrollHeight;
  const fixes = [...document.body.querySelectorAll<HTMLElement>('*')].filter(
    (e) => !e.closest(`[${OUT_OF_CAPTURE}]`) && getComputedStyle(e).position === 'fixed' && e.getBoundingClientRect().height > 0,
  );
  const placed = fixes
    .filter((e) => !fixes.some((f) => f !== e && f.contains(e)))
    .map((e) => {
      const r = e.getBoundingClientRect();
      const atBottom = innerHeight - r.bottom < r.top;
      const wanted = atBottom ? height - (innerHeight - r.top) : r.top;
      const before = e.style.cssText;
      Object.assign(e.style, { position: 'absolute', top: `${wanted}px`, bottom: 'auto', left: `${r.left}px`, right: 'auto', width: `${r.width}px`, margin: '0' });
      // Its containing block may not be the page's top: corrected by where it landed.
      const gap = wanted - (e.getBoundingClientRect().top + scrollY);
      if (Math.abs(gap) > 0.5) e.style.top = `${wanted + gap}px`;
      return { e, before, note: `fixed at the ${atBottom ? 'bottom' : 'top'} of the screen, shown at the ${atBottom ? 'end' : 'start'} of the page` };
    });
  return {
    notes: new Map(placed.map((p) => [p.e, p.note])),
    putBack: () => placed.forEach((p) => (p.e.style.cssText = p.before)),
  };
}

/** The pseudo-classes of a state, and the attribute standing for each on the element (or on its ancestors too). */
const PSEUDOS: Record<Exclude<ForcedState, ''>, { pattern: RegExp; attribute: string; ancestors: boolean }[]> = {
  hover: [{ pattern: /:hover(?![\w-])/g, attribute: 'data-force-hover', ancestors: true }],
  focus: [
    { pattern: /:focus-within(?![\w-])/g, attribute: 'data-force-within', ancestors: true },
    { pattern: /:focus(?:-visible)?(?![\w-])/g, attribute: 'data-force-focus', ancestors: false },
  ],
};

/** The style rules of a state, copied for its attributes, in their @media, @supports and @container. */
function rulesOf(rules: CSSRuleList, replaceWith: (s: string) => string | null): string {
  let css = '';
  for (const r of rules) {
    if (r instanceof CSSStyleRule) {
      const s = replaceWith(r.selectorText);
      if (s) css += `${s} { ${r.style.cssText} }\n`;
      if (r.cssRules?.length) {
        const inner = rulesOf(r.cssRules, replaceWith);
        if (inner) css += `${s ?? r.selectorText} { ${inner} }\n`;
      }
    } else {
      const prelude =
        r instanceof CSSMediaRule
          ? `@media ${r.conditionText}`
          : r instanceof CSSSupportsRule
            ? `@supports ${r.conditionText}`
            : r instanceof CSSContainerRule
              ? `@container ${r.containerName} ${r.containerQuery}`
              : null;
      const inner = prelude && rulesOf((r as CSSGroupingRule).cssRules, replaceWith);
      if (inner) css += `${prelude} { ${inner} }\n`;
    }
  }
  return css;
}

/**
 * Puts an element in a state, as the pointer or the keyboard would: the page's rules for :hover, or :focus and
 * :focus-visible, copied onto attributes set on it. The frame can't take the pointer or the focus itself (it is inert).
 * Transitions are off, so the picture shows the state reached. What puts it back.
 */
function force(target: Element, state: ForcedState): () => void {
  if (!state) return () => {};
  const pseudos = PSEUDOS[state];
  const replaceWith = (s: string) => {
    const t = pseudos.reduce((acc, p) => acc.replace(p.pattern, `[${p.attribute}]`), s);
    return t === s ? null : t;
  };
  const sheets = [...document.styleSheets].flatMap((f) => {
    try {
      return [f.cssRules];
    } catch {
      return [];
    }
  });
  const style = document.createElement('style');
  style.textContent = `${sheets.map((r) => rulesOf(r, replaceWith)).join('')}\n*, *::before, *::after { transition: none !important; }`;
  document.head.append(style);
  const marks: Element[] = [];
  for (const p of pseudos) {
    for (let x: Element | null = target; x; x = p.ancestors ? x.parentElement : null) {
      x.setAttribute(p.attribute, '');
      marks.push(x);
    }
  }
  return () => {
    style.remove();
    for (const x of marks) for (const p of pseudos) x.removeAttribute(p.attribute);
  };
}

/**
 * What to picture of an element put in a state: its parent with it, for the focus ring drawn outside its box and what
 * surrounds it, unless the parent is a whole part of the page.
 */
function around(e: Element): Element {
  const p = e.parentElement;
  return p && p !== document.body && p.tagName !== 'MAIN' && p.getBoundingClientRect().height < innerHeight ? p : e;
}

/** The colour behind an element: its own, or the first of its ancestors', white if none. */
function background(e: Element): string {
  for (let x: Element | null = e; x; x = x.parentElement) {
    const c = getComputedStyle(x).backgroundColor;
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return '#ffffff';
}

/** The parts of a page that hold others, which the keyboard goes through when designating (Photographer.designer). */
const CONTAINERS = new Set(['header', 'nav', 'main', 'section', 'article', 'aside', 'footer', 'figure', 'ul', 'ol', 'dl', 'table', 'form']);

/** An element that can be pictured on its own: a part of an SVG drawing (a label of a map) goes with the whole drawing. */
function whole(e: Element): Element {
  let x = e;
  while (x instanceof SVGElement && x.parentElement instanceof SVGElement) x = x.parentElement;
  return x;
}

/** The smallest element holding the whole of a rectangle of the viewport. */
function ancestor(r: { x: number; y: number; l: number; h: number }): Element {
  const corners = [
    [r.x + 1, r.y + 1],
    [r.x + r.l - 1, r.y + 1],
    [r.x + 1, r.y + r.h - 1],
    [r.x + r.l - 1, r.y + r.h - 1],
  ].map(([x, y]) => document.elementFromPoint(x, y) ?? document.body);
  let a: Element = corners[0];
  while (a !== document.body && !corners.every((c) => a.contains(c))) a = a.parentElement ?? document.body;
  return whole(a);
}

/** The text shown inside a rectangle of the viewport, as the model can search it in the content. */
function textIn(r: { x: number; y: number; l: number; h: number }, root: Element): string {
  const chunks: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n && chunks.join(' ').length < 240; n = walker.nextNode()) {
    const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    range.selectNodeContents(n);
    const b = range.getBoundingClientRect();
    if (b.right > r.x && b.left < r.x + r.l && b.bottom > r.y && b.top < r.y + r.h) chunks.push(t);
  }
  const text = chunks.join(' ');
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
}

export class Photographer {
  private n = 0;
  private waiting = new Map<number, (b: Blob | null) => void>();
  private files = new Map<string, Promise<string | null>>();
  private fonts: Promise<string> | null = null;
  private designation: { stop(): void } | null = null;

  constructor(
    private site: string,
    private send: (m: FromFrame) => void,
    /** The drafts' photo behind one of this frame's blob: addresses. */
    private photo: (url: string) => Blob | undefined,
  ) {}

  /** The tab's answer to a request for a file of the site. */
  receive(n: number, data: Blob | null): void {
    this.waiting.get(n)?.(data);
    this.waiting.delete(n);
  }

  /** A file as a data: address, once per frame: a draft's photo from here, a file of the site from the tab. */
  private data(url: string): Promise<string | null> {
    let p = this.files.get(url);
    if (!p) this.files.set(url, (p = this.load(url)));
    return p;
  }

  private async load(url: string): Promise<string | null> {
    if (url.startsWith('data:')) return url;
    if (url.startsWith('blob:')) {
      const b = this.photo(url);
      return b ? asData(b) : null;
    }
    let u: URL;
    try {
      u = new URL(url, `${this.site}/`);
    } catch {
      return null;
    }
    // Nothing from another site: the page never shows any (the build refuses it).
    if (u.origin !== this.site) return null;
    const n = ++this.n;
    const b = await new Promise<Blob | null>((ok) => {
      this.waiting.set(n, ok);
      setTimeout(() => this.receive(n, null), WAIT);
      this.send({ type: 'resource', n, path: u.pathname + u.search });
    });
    return b ? asData(b) : null;
  }

  /** The page's fonts, their files as data: the picture's SVG can't load them. Once per frame. */
  private fontsAsData(): Promise<string> {
    this.fonts ??= (async () => {
      const rules = [...document.styleSheets]
        .flatMap((s) => {
          try {
            return [...s.cssRules];
          } catch {
            return [];
          }
        })
        .filter((r): r is CSSFontFaceRule => r instanceof CSSFontFaceRule);
      const css = await Promise.all(
        rules.map(async (r) => {
          const url = r.style.getPropertyValue('src').match(/url\((['"]?)([^'")]+\.woff2)\1\)/)?.[2];
          const d = url && (await this.data(url));
          if (!d) return '';
          const props = ['font-family', 'font-style', 'font-weight', 'font-display', 'unicode-range']
            .filter((p) => r.style.getPropertyValue(p))
            .map((p) => `${p}: ${r.style.getPropertyValue(p)};`);
          return `@font-face { ${props.join(' ')} src: url(${d}) format('woff2'); }`;
        }),
      );
      return css.join('\n');
    })();
    return this.fonts;
  }

  /**
   * The images the picture's own stylesheet names, as data. modern-screenshot writes there the styles of the ::before
   * and ::after, and turns into data only the images of the elements themselves: a texture on a pseudo-element, as on
   * the top of a page, would stay an address, which the picture can't load.
   */
  private async imagesAsData(svg: SVGSVGElement): Promise<void> {
    const address = /url\((['"]?)([^'")]+)\1\)/g;
    for (const style of svg.querySelectorAll('style')) {
      const css = style.textContent ?? '';
      const urls = [...new Set([...css.matchAll(address)].map((m) => m[2]))].filter((u) => !u.startsWith('data:'));
      if (!urls.length) continue;
      const data = new Map(await Promise.all(urls.map(async (u) => [u, (await this.data(u)) ?? EMPTY] as const)));
      style.textContent = css.replace(address, (m, q: string, u: string) => (data.has(u) ? `url(${q}${data.get(u)}${q})` : m));
    }
  }

  /**
   * A picture of an element of the page, at the page's own size, or twice it at a phone's width; the scale it was made
   * at, from the canvas itself (a very long page is made smaller to fit one).
   */
  private async photograph(target: Element): Promise<{ canvas: HTMLCanvasElement; scale: number }> {
    // Every image of the page now, not once scrolled to, then the fonts.
    for (const i of document.images) i.loading = 'eager';
    const delay = new Promise((ok) => setTimeout(ok, LOADING));
    await Promise.race([Promise.all([...document.images].map((i) => i.decode().catch(() => {}))), delay]);
    await document.fonts.ready;
    const { createContext, destroyContext, domToCanvas } = await import('modern-screenshot');
    const context = await createContext(target, {
      scale: innerWidth < 600 ? 2 : 1,
      // The largest canvas side Chromium and Firefox draw.
      maximumCanvasSize: 32_000,
      backgroundColor: background(target),
      fetchFn: async (url) => (await this.data(url)) ?? EMPTY,
      font: { cssText: await this.fontsAsData() },
      fetch: { placeholderImage: EMPTY },
      // How long modern-screenshot waits for the images to load, each (the files themselves come through fetchFn).
      timeout: LOADING,
      filter: (n) => !(n instanceof Element && n.hasAttribute(OUT_OF_CAPTURE)),
      onCloneNode: (c) => {
        if (!(c instanceof HTMLElement)) return;
        // modern-screenshot leaves out the margins of what it pictures: a <body> or a heading would take the browser's
        // own instead, and the picture would be shifted.
        c.style.margin = '0';
        // A <picture> keeps the image the page shows (the copy holds it), not its <source>s, which would choose again
        // from addresses the picture can't load.
        for (const s of c.querySelectorAll('picture > source')) s.remove();
      },
      onCreateForeignObjectSvg: (svg) => this.imagesAsData(svg),
    });
    context.sandbox = template();
    let canvas: HTMLCanvasElement;
    try {
      canvas = await domToCanvas(context);
    } finally {
      destroyContext(context);
    }
    return { canvas, scale: canvas.width / Math.max(1, target.getBoundingClientRect().width) };
  }

  /** A canvas, or a part of it, as a JPEG. */
  private jpeg(canvas: HTMLCanvasElement, x = 0, y = 0, l = canvas.width, h = canvas.height): Promise<Blob> {
    const output = document.createElement('canvas');
    output.width = Math.max(1, Math.round(l));
    output.height = Math.max(1, Math.round(h));
    output.getContext('2d')!.drawImage(canvas, x, y, l, h, 0, 0, output.width, output.height);
    return new Promise((ok, ko) => output.toBlob((b) => (b ? ok(b) : ko(new Error("Couldn't make the picture."))), 'image/jpeg', 0.9));
  }

  /**
   * A picture of the page drawn, or of the element a CSS selector names (view_page), in slices from `from`. A last bit
   * shorter than a quarter of a slice goes with the slice before.
   */
  async capture({ zone, state, from, slice, slices }: Shot): Promise<Capture> {
    let target: Element | null = document.body;
    if (zone) {
      try {
        target = document.querySelector(zone.selector);
      } catch {
        throw new Error(`Invalid CSS selector: "${zone.selector}".`);
      }
      if (!target) throw new Error(`Nothing matches "${zone.selector}" on this page.`);
    }
    const fixes = target === document.body ? placeFixed() : { notes: new Map<Element, string>(), putBack: () => {} };
    const letGo = force(target, state);
    if (state) target = around(target);
    let canvas: HTMLCanvasElement;
    let scale: number;
    let parts: string[];
    try {
      await new Promise(requestAnimationFrame);
      ({ canvas, scale } = await this.photograph(target));
      parts = plan(target, fixes.notes);
    } finally {
      letGo();
      fixes.putBack();
    }
    const height = canvas.height / scale;
    const start = Math.min(Math.max(0, from), Math.max(0, height - slice / 4));
    const images: Blob[] = [];
    let y = start;
    while (y < height && images.length < slices) {
      const rest = height - y;
      const h = rest < slice * 1.25 ? rest : slice;
      images.push(await this.jpeg(canvas, 0, y * scale, canvas.width, h * scale));
      y += h;
    }
    return { images, width: innerWidth, height: Math.round(height), start: Math.round(start), end: Math.round(y), plan: parts };
  }

  /**
   * Lets the owner designate a part of the page: the element under the pointer is outlined, a click takes it, and dragging
   * draws a frame around any area. With the keyboard, the arrows go from one part to the next and Enter takes the one
   * outlined. Escape gives up. The picture and its description go to the tab, which shows them what
   * to do (AssistantPreview.svelte): written here, it would be made as small as the page.
   */
  designate(enabled: boolean): void {
    this.designation?.stop();
    this.designation = null;
    if (!enabled) return;

    // The outline, in a blue of its own, not the site's: it must show on every page, the wine-red ones included.
    const box = document.createElement('div');
    box.setAttribute(OUT_OF_CAPTURE, '');
    Object.assign(box.style, {
      position: 'fixed',
      zIndex: '2147483647',
      pointerEvents: 'none',
      boxSizing: 'border-box',
      border: '3px solid #0b57d0',
      background: 'rgba(11, 87, 208, 0.12)',
      display: 'none',
    });
    document.body.append(box);
    const root = document.documentElement;
    // A crosshair; no text selected while a frame is drawn; on a touch screen, a finger draws it rather than scrolls.
    const before = { cursor: root.style.cursor, selection: root.style.userSelect, touch: root.style.touchAction };
    root.style.cursor = 'crosshair';
    root.style.userSelect = 'none';
    root.style.touchAction = 'none';

    let hovered: Element | null = null;
    let origin: { x: number; y: number } | null = null;
    let frame: { x: number; y: number; l: number; h: number } | null = null;
    let done = false;

    const show = (r: { left: number; top: number; width: number; height: number } | null) => {
      box.style.display = r ? 'block' : 'none';
      if (r) Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    };
    // The element under the pointer, or the block holding it when it is a bit of text (a word in bold, a link).
    const block = (t: EventTarget | null): Element | null => {
      let e = t instanceof Element ? t : t instanceof Node ? t.parentElement : null;
      if (e) e = whole(e);
      while (e && e !== document.body && getComputedStyle(e).display === 'inline' && !(e instanceof HTMLImageElement)) e = e.parentElement;
      return e && e !== document.body && e !== root && !e.hasAttribute(OUT_OF_CAPTURE) ? e : null;
    };
    const moved = (e: PointerEvent) => {
      // A press the frame didn't get (made just outside it, or before it got the pointer) starts the frame here.
      if (!origin && e.buttons & 1) origin = { x: e.clientX, y: e.clientY };
      if (origin && (frame || Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 6)) {
        frame = {
          x: Math.min(origin.x, e.clientX),
          y: Math.min(origin.y, e.clientY),
          l: Math.abs(e.clientX - origin.x),
          h: Math.abs(e.clientY - origin.y),
        };
        show({ left: frame.x, top: frame.y, width: frame.l, height: frame.h });
        return;
      }
      hovered = block(e.target);
      show(hovered?.getBoundingClientRect() ?? null);
    };
    const press = (e: PointerEvent) => {
      e.preventDefault();
      origin = { x: e.clientX, y: e.clientY };
      frame = null;
    };
    const released = () => {
      const c = frame;
      origin = null;
      if (c && c.l > 8 && c.h > 8) void finish(() => this.designateArea(c));
    };
    // A click takes the element; nothing of the page itself runs (a link isn't followed).
    const clicked = (e: MouseEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (frame) return;
      const el = block(e.target);
      if (el) void finish(() => this.designateElement(el));
    };
    // The parts of the page the arrows go through, in reading order: its sections, lists and figures, the blocks of
    // text with no block inside, the pictures.
    const isBlock = (e: Element) => block(e) === e;
    const parts = () =>
      [...document.body.querySelectorAll('*')].filter((e) => {
        if (!isBlock(e) || e.closest(`[${OUT_OF_CAPTURE}]`)) return false;
        const r = e.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) return false;
        if (CONTAINERS.has(e.localName) || e instanceof HTMLImageElement || e instanceof SVGSVGElement) return true;
        return !!e.textContent?.trim() && ![...e.children].some(isBlock);
      });
    const keyName = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void finish(async () => null);
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        const el = hovered;
        if (!el || frame) return;
        e.preventDefault();
        void finish(() => this.designateElement(el));
        return;
      }
      const stepSize = ({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 } as Record<string, number>)[e.key];
      if (!stepSize) return;
      e.preventDefault();
      const list = parts();
      if (!list.length) return;
      // From the part outlined; from the first part after the element the pointer left outlined; or, at first, from the
      // first part in sight.
      let i = hovered ? list.indexOf(hovered) + stepSize : -1;
      if (hovered && !list.includes(hovered)) {
        const s = hovered;
        const after = list.findIndex((x) => !!(s.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING));
        i = (after < 0 ? list.length : after) - (stepSize > 0 ? 0 : 1);
      } else if (!hovered) i = Math.max(0, list.findIndex((x) => x.getBoundingClientRect().bottom > 0));
      hovered = list[Math.min(list.length - 1, Math.max(0, i))];
      origin = null;
      frame = null;
      hovered.scrollIntoView({ block: 'nearest' });
      show(hovered.getBoundingClientRect());
    };
    const scrolled = () => hovered && !frame && show(hovered.getBoundingClientRect());
    const listeners: [string, EventListener][] = [
      ['pointermove', moved as EventListener],
      ['pointerdown', press as EventListener],
      ['pointerup', released as EventListener],
      ['click', clicked as EventListener],
      ['keydown', keyName as EventListener],
      ['scroll', scrolled],
    ];
    for (const [type, f] of listeners) window.addEventListener(type, f, { capture: true });

    const stop = () => {
      for (const [type, f] of listeners) window.removeEventListener(type, f, { capture: true });
      box.remove();
      root.style.cursor = before.cursor;
      root.style.userSelect = before.selection;
      root.style.touchAction = before.touch;
    };
    const finish = async (run: () => Promise<Designation | null>) => {
      if (done) return;
      done = true;
      stop();
      this.designation = null;
      try {
        this.send({ type: 'designated', designation: await run() });
      } catch (e) {
        console.error('[assistant preview]', e);
        this.send({ type: 'designated', designation: null, error: e instanceof Error ? e.message : String(e) });
      }
    };
    this.designation = { stop };
  }

  private async designateElement(e: Element): Promise<Designation> {
    const { canvas } = await this.photograph(e);
    return { image: await this.jpeg(canvas), width: innerWidth, description: describe(e) };
  }

  private async designateArea(c: { x: number; y: number; l: number; h: number }): Promise<Designation> {
    const a = ancestor(c);
    const text = textIn(c, a);
    const r = a.getBoundingClientRect();
    const { canvas, scale } = await this.photograph(a);
    const image = await this.jpeg(canvas, (c.x - r.left) * scale, (c.y - r.top) * scale, c.l * scale, c.h * scale);
    const where = `an area of ${Math.round(c.l)} × ${Math.round(c.h)} px, ${Math.round(c.y + scrollY)} px from the top of the page, in ${path(a)}`;
    return { image, width: innerWidth, description: text ? `${where}; text "${text}"` : where };
  }
}
