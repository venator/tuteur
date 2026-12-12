// The « Assistant » tab of the CMS (src/pages/admin/index.astro): a page of Sveltia's own, whose content is the Svelte
// component Assistant.svelte. Its code (the AI providers' libraries among it) loads only when the owner opens the tab.
import type SveltiaCMS from '@sveltia/cms';
import { words } from './i18n';
import { eraseWithSveltia } from './erase';

/** Registers the tab with Sveltia, before CMS.init(); its data goes when Sveltia's does (erase.ts). */
export function registerAssistant(CMS: typeof SveltiaCMS) {
  eraseWithSveltia();
  const { createElement: h, useEffect, useRef } = CMS.React;
  // Sveltia renders a React component; it mounts the Svelte tab, and unmounts it when the owner goes elsewhere in the CMS
  // (what the tab holds stays: session.svelte.ts).
  function AssistantPage() {
    const here = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
      let done = false;
      let unmountTab: (() => void) | undefined;
      import('./mount')
        .then((m) => {
          if (!done && here.current) unmountTab = m.mountAssistant(here.current);
        })
        .catch((e) => {
          if (here.current) here.current.textContent = words.loadFailed(String(e));
        });
      return () => {
        done = true;
        unmountTab?.();
      };
    }, []);
    return h('div', { ref: here, style: { height: '100%' } }, words.loading);
  }
  CMS.registerCustomPage({ id: 'assistant', label: 'Assistant', icon: 'forum', component: AssistantPage });
}
