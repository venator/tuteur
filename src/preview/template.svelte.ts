// Sveltia's preview template, one per kind of entry (the site's preview module, types.ts). Sveltia hands a React
// component the entry being edited; this one mounts the site's page component once (its PreviewPage), then feeds it
// each change, so what the owner sees while typing is the page the site will publish, apart from the images (originals
// here, optimized by the build).
import { mount, tick, unmount } from 'svelte';
import { origin } from '../paths';
import type { Lang } from '../site';
import type { Props, SitePreview, State } from './types';
import { words } from '../assistant/i18n';

export type { Props, Rendered, State } from './types';

/**
 * Sveltia's preview pane is a blob: document, where an address from the site's root (/images/…, in the components and
 * the content) leads nowhere: it is read from the site's address instead. Nothing changes where the document already
 * has the site's address, or a <base> of its own.
 */
function fromTheSite(document: Document): void {
  if (document.baseURI.startsWith(`${origin()}/`) || document.querySelector('base')) return;
  const base = document.createElement('base');
  base.href = `${origin()}/`;
  document.head.prepend(base);
}

/** The React component Sveltia renders in the preview pane for one kind of entry, given Sveltia's own React. */
export function previewTemplate(React: any, type: string, preview: SitePreview) {
  const { createElement: h, useEffect, useRef } = React;
  const { PAGES, ENTRY_TYPES, PreviewPage, languageOf, readContent, render } = preview;
  const Page = PAGES[ENTRY_TYPES[type].page].component;
  return function PreviewTemplate(p: Props) {
    const here: { current: HTMLDivElement | null } = useRef(null);
    const view: {
      current: { state: State; target: HTMLElement; content: Partial<Record<Lang, ReturnType<typeof readContent>>>; center?: boolean } | null;
    } = useRef(null);

    // Mount the Svelte page once; later changes update its state, so the preview keeps its scroll position.
    useEffect(() => {
      fromTheSite(p.document);
      const target = here.current!;
      const state = $state<State>({ site: null, props: null, error: '', remark: '' });
      const component = mount(PreviewPage, { target: target, props: { state, Page } });
      // A link in the preview would leave the entry: the page is for looking at, not browsing.
      const link = (e: Event) => (e.target as Element).closest?.('a[href]') && e.preventDefault();
      target.addEventListener('click', link);
      view.current = { state, target, content: {} };
      return () => {
        target.removeEventListener('click', link);
        unmount(component);
        view.current = null;
      };
    }, []);

    useEffect(() => {
      const v = view.current;
      if (!v) return;
      let stale = false;
      // The rest of the site is read once in each language the pane shows; the entry, at each change.
      const lang = languageOf(p);
      v.content[lang] ??= readContent(p, lang);
      v.content[lang]
        .then((content) => render(type, p, content))
        .then((r) => {
          if (stale) return;
          if ('error' in r) {
            v.state.error = r.error;
            return;
          }
          Object.assign(v.state, { site: r.site, props: r.props, remark: r.remark, error: '' });
          p.document.body.className = r.className;
          // Once only: afterwards the page stays as the owner scrolled it.
          if (!v.center) {
            v.center = true;
            tick().then(() => preview.afterDraw?.(v.target));
          }
        })
        .catch((e) => {
          if (!stale) v.state.error = words.preview.failed(e instanceof Error ? e.message : String(e));
          console.error(`[preview ${type}]`, e);
        });
      return () => {
        stale = true;
      };
    }, [p.entry]);

    return h('div', { ref: here });
  };
}
