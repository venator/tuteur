// The tab's content, loaded when the owner first opens it (register.ts).
import { mount, unmount } from 'svelte';
import Assistant from './Assistant.svelte';
import { getSession } from './session.svelte';
import { noteEntry } from './version.svelte';
import { onPage } from './mark.svelte';

// This file's address names this version of the tab's code: still served, still online (version.svelte.ts).
noteEntry(import.meta.url);

export function mountAssistant(target: HTMLElement): () => void {
  target.textContent = '';
  const session = getSession();
  const c = mount(Assistant, { target: target, props: { session } });
  // Elsewhere in the CMS, Sveltia's « Assistant » button shows what the tab does meanwhile (mark.svelte.ts).
  const leave = onPage(session);
  return () => {
    leave();
    unmount(c);
  };
}
