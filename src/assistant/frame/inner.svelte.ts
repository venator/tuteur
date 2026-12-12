// Inside the Assistant's preview frame (the site's /admin/cadre/ page, or /admin/cadre, which calls startFrame()), sandboxed: an origin
// of its own, so the code it runs, the model's included, can't reach the CMS, its GitHub token or the conversation. It
// draws the pages the tab asks for, with the content it sends (messages.ts), through the site's own steps (its preview
// module, site.ts frame.preview) and components.
//
// The site's modules are bundled here as the last build made them. When the drafts change code, the tab compiles the
// modules concerned (workshop.ts): those changed and every module importing one of them, up to the preview module. They run in
// place of the bundled ones, as CommonJS, each with a require() that finds the others: compiled ones first, then the
// bundled ones, then the packages of messages.ts. It also makes pictures of the page it draws (capture.ts).
import * as svelte from 'svelte';
import { PACKAGES } from './packages';
import { frameModules } from './modules';
import { Photographer } from './capture';
import { words } from '../i18n';
import { fromRoot, origin } from '../../paths';
import { absoluteUrls } from '../../preview/styles';
import { site as theSite } from '../../site';
import type { State, Props, Rendered, SitePreview } from '../../preview/types';
import type { Collections, FromFrame, Entry, Violation, Modules, Breakdown, ToFrame, View } from './messages';

// Only what this frame's address allows: the site's own scripts, styles, images and fonts, the drafts' photos (blob:),
// and the code the tab compiles (eval). Nothing reaches another site, whatever the code asks, and nothing is fetched: the
// files a picture of the page needs come from the tab (capture.ts).
const site = origin();
const policy = document.createElement('meta');
policy.httpEquiv = 'Content-Security-Policy';
policy.content = [
  "default-src 'none'",
  `script-src ${site} 'unsafe-eval'`,
  `style-src ${site} 'unsafe-inline'`,
  `img-src ${site} blob: data:`,
  `font-src ${site} blob: data:`,
  `media-src ${site} blob:`,
  "connect-src 'none'",
].join('; ');
document.head.prepend(policy);

// A frame out of sight (hiddenFrame, frame.ts) shows no scrollbar: a phone has none taking room from the page, and a
// picture of the page is taken at the screen's whole width.
if (location.hash === '#out-of-sight') document.documentElement.style.scrollbarWidth = 'none';

/** A namespace as CommonJS code expects one: flagged as an ES module, so a default import reads its `default`. */
const esModule = (ns: object) => Object.assign(Object.create(null), ns, { __esModule: true });

// The site's modules as built, from its frame page (modules.ts), and the packages they may import.
const given = frameModules();
const base = new Map<string, object>();
for (const [id, ns] of Object.entries(given.built)) base.set(id, esModule(ns as object));
for (const [id, css] of Object.entries(given.styles)) base.set(`${id}?inline`, esModule({ default: css }));
for (const [id, ns] of Object.entries({ ...PACKAGES, ...given.packages })) base.set(id, esModule(ns));

/** What compiled modules read of import.meta (workshop.ts rewrites it so). */
const LIVE = {
  env: { ...import.meta.env },
  glob() {
    throw new Error("import.meta.glob doesn't work in the Assistant's preview.");
  },
};

let compiles: Modules = {};
let instances = new Map<string, { exports: any }>();

/** A module by id: compiled from the drafts, or as built. */
function load(id: string): any {
  const c = compiles[id];
  if (!c) {
    const m = base.get(id);
    if (!m) throw new Error(`Module not found in the preview: ${id}`);
    return m;
  }
  let m = instances.get(id);
  if (m) return m.exports;
  m = { exports: {} };
  instances.set(id, m);
  const require = (s: string) => load(c.deps[s] ?? s);
  try {
    new Function('require', 'module', 'exports', '__vif', c.code)(require, m, m.exports, LIVE);
  } catch (e) {
    instances.delete(id);
    throw new Error(`${id.slice(1)}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return m.exports;
}

/** The site's preview module, from the modules of now: its pages, how its content becomes them, its page frame. */
const preview = (): SitePreview => load(theSite().frame.preview);

/** Sveltia's immutable entries, as the preview reads them (get, toJS). */
const immutable = (o: Record<string, any>) => ({ get: (key: string) => o[key], toJS: () => o });

/** The drafts' photos, as addresses of this frame. */
const photos = new Map<string, { image: Blob; url: string }>();
function keepPhotos(images: Record<string, Blob>) {
  for (const [path, p] of photos) {
    if (images[path] !== undefined && images[path].size === p.image.size) continue;
    URL.revokeObjectURL(p.url);
    photos.delete(path);
  }
  for (const [path, image] of Object.entries(images)) {
    if (!photos.has(path)) photos.set(path, { image, url: URL.createObjectURL(image) });
  }
}

/** A stylesheet's images of the drafts (workshop.ts, DRAFT), at their addresses in this frame. */
const withPhotos = (css: string) =>
  css.replace(/url\("brouillon:\/([^"]+)"\)/g, (whole, path: string) => {
    const p = photos.get(path);
    return p ? `url("${p.url}")` : whole;
  });

/** What Sveltia would hand the preview for this entry, read from the content the tab sent. */
function props(c: Collections, entry: Entry, document: Document): Props {
  return {
    entry: immutable(entry),
    getAsset: (f) => {
      const p = photos.get(fromRoot(f, entry.path).slice(1));
      return p ? { url: p.url } : undefined;
    },
    getCollection: async (collection, slug) => {
      const entries = c[collection];
      if (!entries) throw new Error(`Unknown collection: ${collection}`);
      if (Array.isArray(entries)) return entries.map(immutable);
      return slug === undefined ? Object.values(entries).map(immutable) : entries[slug] && immutable(entries[slug]);
    },
    document,
  };
}

/** A page's data, its component and its stylesheet, from the modules of now. */
async function prepare(c: Collections, view: View) {
  const pages = preview();
  const p = props(c, view.entry, document);
  const rendered: Rendered = await pages.render(view.type, p, await pages.readContent(p));
  const page = pages.PAGES[pages.ENTRY_TYPES[view.type].page];
  return { rendered, Page: page.component, css: page.css as string };
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// The visible page: mounted once, then fed each change, so the preview keeps its scroll position while the drafts change.
const state = $state<State>({ site: null, props: null, error: '', remark: '' });
const mounting = $state<{ state: State; Page: any }>({ state, Page: null });
let mounted: { component: Record<string, any>; PreviewPage: unknown } | null = null;
let commonStyles = false;

/** Where to go once a page is drawn: a part of it (#hours), or its top. */
function showAnchor(a: string) {
  const target = a.length > 1 ? document.getElementById(decodeURIComponent(a.slice(1))) : null;
  if (target) target.scrollIntoView();
  else document.scrollingElement?.scrollTo(0, 0);
}

/** The last page asked for: an earlier one, slower to prepare, must not be drawn over it. */
let latest = 0;

async function render(m: Extract<ToFrame, { type: 'render' }>): Promise<string | undefined> {
  const n = ++latest;
  keepPhotos(m.images);
  try {
    if (!commonStyles) {
      document.getElementById('common')!.textContent = absoluteUrls(preview().commonCss());
      commonStyles = true;
    }
    const { rendered, Page, css } = await prepare(m.collections, m.view);
    if (n !== latest) return undefined;
    if ('error' in rendered) {
      state.error = rendered.error;
      return rendered.error;
    }
    document.getElementById('page')!.textContent = withPhotos(absoluteUrls(css));
    document.body.className = rendered.className;
    // The page's language, for the screen reader and the checks, as on the site (layouts/Base.astro).
    document.documentElement.lang = rendered.site.lang;
    const PreviewPage = preview().PreviewPage;
    // New modules: the page is mounted again, at the same scroll position.
    const scrollTop = document.scrollingElement?.scrollTop ?? 0;
    if (mounted && mounted.PreviewPage !== PreviewPage) {
      svelte.unmount(mounted.component);
      mounted = null;
    }
    mounting.Page = Page;
    Object.assign(state, { site: rendered.site, props: rendered.props, remark: rendered.remark, error: '' });
    if (!mounted) {
      mounted = { component: svelte.mount(PreviewPage, { target: document.body, props: mounting }), PreviewPage };
      svelte.flushSync();
      document.scrollingElement?.scrollTo(0, scrollTop);
    }
    await svelte.tick();
    if (m.top) {
      preview().afterDraw?.(document.body);
      showAnchor(m.anchor);
    }
    return undefined;
  } catch (e) {
    console.error('[assistant preview]', e);
    if (n === latest) state.error = words.preview.failed(message(e));
    return message(e);
  }
}

/** Draws each page out of sight, with the modules of now: what fails, page by page. */
async function tryOut(m: Extract<ToFrame, { type: 'try' }>): Promise<Breakdown[]> {
  keepPhotos(m.images);
  const errors: Breakdown[] = [];
  const breakdowns: string[] = [];
  const onBreakdown = (e: ErrorEvent | PromiseRejectionEvent) => breakdowns.push(message('error' in e ? e.error : e.reason));
  window.addEventListener('error', onBreakdown);
  window.addEventListener('unhandledrejection', onBreakdown);
  try {
    for (const view of m.views) {
      const here = document.createElement('div');
      let component: Record<string, any> | null = null;
      try {
        const { rendered, Page } = await prepare(m.collections, view);
        if ('error' in rendered) {
          errors.push({ page: view.name, error: rendered.error });
          continue;
        }
        const PreviewPage = preview().PreviewPage;
        const fixed: State = { site: rendered.site, props: rendered.props, error: '', remark: '' };
        component = svelte.mount(PreviewPage, { target: here, props: { state: fixed, Page } });
        svelte.flushSync();
        await svelte.tick();
        for (const f of preview().invariants?.(here, rendered.site) ?? []) errors.push({ page: view.name, error: f });
      } catch (e) {
        errors.push({ page: view.name, error: message(e) });
      } finally {
        if (component) svelte.unmount(component);
      }
      for (const p of breakdowns.splice(0)) errors.push({ page: view.name, error: p });
    }
  } finally {
    window.removeEventListener('error', onBreakdown);
    window.removeEventListener('unhandledrejection', onBreakdown);
  }
  return errors;
}

/**
 * The accessibility of the page drawn, checked by axe-core as the tests check the built site (tests/pages.spec.ts), the
 * preview's own notes left out. Loaded at the first check only: it is large. The frame's document (its title and
 * language) stands in for the page's .astro frame, which the tests of « Vérifier » check.
 */
async function audit(): Promise<Violation[]> {
  const axe = (await import('axe-core')).default;
  const r = await axe.run({ exclude: [['.preview-note'], ['[data-no-capture]']] }, { resultTypes: ['violations'] });
  return r.violations.map((v) => ({
    rule: v.id,
    severity: v.impact ?? '',
    help: v.help,
    count: v.nodes.length,
    elements: v.nodes.slice(0, 5).map((n) => ({ target: n.target.join(' '), summary: (n.failureSummary ?? '').replace(/\s+/g, ' ').trim().slice(0, 400) })),
  }));
}

const send = (m: FromFrame) => parent.postMessage(m, '*');

// A site styled with Tailwind: its compiler for the browser watches the page and writes the CSS of every class on it,
// from the site's stylesheet (its @theme), as the drafts have it. The CSS the build made stays for the rest.
const tailwind = given.tailwind;
let tailwindStyle: HTMLStyleElement | null = null;
function tailwindSource(text: string | undefined) {
  if (!tailwind) return;
  if (!tailwindStyle) {
    tailwindStyle = document.createElement('style');
    tailwindStyle.type = 'text/tailwindcss';
    document.head.append(tailwindStyle);
  }
  const css = text ?? tailwind.css;
  if (tailwindStyle.textContent !== css) tailwindStyle.textContent = css;
}
tailwindSource(undefined);
const tailwindLoaded = tailwind?.runtime().then(
  () => undefined,
  (e) => console.warn('[frame] Tailwind', e),
);

/**
 * Once Tailwind has written the CSS of the page as it is now, before a picture or an audit: its compiler loaded, then
 * the document's head quiet for a moment (it writes its CSS there, some time after the page changes), at most 2 s.
 */
async function styled(): Promise<void> {
  if (!tailwindLoaded) return;
  await tailwindLoaded;
  await new Promise<void>((ok) => {
    const done = () => {
      watch.disconnect();
      clearTimeout(quiet);
      clearTimeout(cap);
      ok();
    };
    let quiet = setTimeout(done, 100);
    const cap = setTimeout(done, 2000);
    const watch = new MutationObserver(() => {
      clearTimeout(quiet);
      quiet = setTimeout(done, 100);
    });
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
  });
}

const photographer = new Photographer(site, send, (url) => [...photos.values()].find((p) => p.url === url)?.image);

window.addEventListener('message', async (e: MessageEvent<ToFrame>) => {
  if (e.source !== parent) return;
  const m = e.data;
  switch (m.type) {
    case 'modules':
      tailwindSource(m.tailwind);
      compiles = m.modules;
      instances = new Map();
      commonStyles = false;
      break;
    case 'render':
      send({ type: 'rendered', id: m.id, error: await render(m) });
      break;
    case 'try':
      send({ type: 'tried', id: m.id, errors: await tryOut(m) });
      break;
    case 'note':
      state.error = m.text;
      break;
    case 'capture':
      try {
        await styled();
        send({ type: 'captured', id: m.id, capture: await photographer.capture(m) });
      } catch (e) {
        send({ type: 'captured', id: m.id, error: message(e) });
      }
      break;
    case 'designate':
      photographer.designate(m.enabled);
      break;
    case 'audit':
      try {
        await styled();
        send({ type: 'audited', id: m.id, violationList: await audit() });
      } catch (e) {
        send({ type: 'audited', id: m.id, error: message(e) });
      }
      break;
    case 'resource':
      photographer.receive(m.n, m.data);
      break;
  }
});

// A link of the site goes to the tab, which shows its page; an anchor scrolls here; another site opens in a tab of the
// browser, out of the sandbox.
document.addEventListener('click', (e) => {
  const link = (e.target as Element).closest?.('a[href]');
  if (!link) return;
  e.preventDefault();
  const href = link.getAttribute('href') ?? '';
  if (href.startsWith('#')) return showAnchor(href);
  const url = new URL(href, `${site}/`);
  if (url.origin === site || theSite().hosts.test(url.hostname)) send({ type: 'link', href: url.pathname + url.hash });
  else if (url.protocol === 'https:' || url.protocol === 'http:') window.open(url.href, '_blank', 'noopener');
});

send({ type: 'ready' });
