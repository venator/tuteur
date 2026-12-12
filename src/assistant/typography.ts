// French typography for the tab's text (typo(), ../typo.ts): a narrow no-break space before ; : ! ? » and % and after
// «, so that a line never starts with a colon. The tab's own strings, the CMS's messages, the owner's messages and the
// model's replies are all written with ordinary spaces: they are typeset here, as they are shown, rather than string by
// string. Code, and what the owner is typing, are left as they are; so is the preview, in its own frame. Only when the
// tab speaks French: another language is shown as written.
import type { Attachment } from 'svelte/attachments';
import { typo } from '../typo';
import { words } from './i18n';

const SKIP = 'code, pre, textarea, input, [contenteditable], script, style';
/** The attributes the owner reads: a tooltip, a hint in a field. */
const ATTRIBUTES = ['title', 'placeholder'];

function text(n: Node) {
  const v = n.nodeValue;
  if (!v?.trim() || n.parentElement?.closest(SKIP)) return;
  const t = typo(v);
  // Svelte remembers the value it wrote, not the one shown: it writes again only when its own value changes.
  if (t !== v) n.nodeValue = t;
}

function attribute(e: Element, name: string) {
  const v = e.getAttribute(name);
  if (!v?.trim()) return;
  const t = typo(v);
  if (t !== v) e.setAttribute(name, t);
}

function walk(n: Node) {
  if (n.nodeType === Node.TEXT_NODE) return text(n);
  if (!(n instanceof Element) || n.closest(SKIP)) return;
  const w = document.createTreeWalker(n, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (x) => (x instanceof Element && x.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let x: Node | null = w.currentNode; x; x = w.nextNode()) {
    if (x.nodeType === Node.TEXT_NODE) text(x);
    else for (const a of ATTRIBUTES) attribute(x as Element, a);
  }
}

/** Typesets an element's text, then what is added or changed in it, until it goes. */
export const typography: Attachment<HTMLElement> = (root) => {
  if (!words.locale.startsWith('fr')) return;
  walk(root);
  // The changes made here come back as records too: typesetting again changes nothing, so it stops there.
  const o = new MutationObserver((changes) => {
    for (const c of changes) {
      if (c.type === 'characterData') text(c.target);
      else if (c.type === 'attributes') attribute(c.target as Element, c.attributeName!);
      else c.addedNodes.forEach(walk);
    }
  });
  o.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
  return () => o.disconnect();
};
