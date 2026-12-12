// While the owner is elsewhere in the CMS, Sveltia's « Assistant » button (in the page switcher, top left) shows that the
// Assistant is still working, or that something new waits in the tab: a reply, a question, how the checks ended. The
// same dot as « Preview » on a narrow screen (Assistant.svelte), and the button's name says it. Sveltia offers no badge
// for a custom page: the button is found in its markup, as the publishing controls find the title row (toTitleRow);
// if it isn't there, nothing shows and nothing else changes.
import type { Session } from './session.svelte';
import { dotClass } from './storage';
import { words } from './i18n';

type Mark = '' | 'working' | 'unread';
const NAME = 'Assistant';
const NAMES = words.mark;

/** Whether the tab is on screen, and what the owner had seen of it when they left. */
const state = $state({ here: false, seen: '' });
let followed: Session | null = null;
let currentMark: Mark = '';
let pending = 0;

/** What the owner sees of the tab: its messages, and how the last checks ended. */
function signature(s: Session): string {
  const e = s.publication.step;
  return `${s.conversation.bubbles.length}|${e === 'ready' || e === 'failed' || e === 'published' ? e : ''}`;
}

/** The tab is on screen until the returned function is called. The button follows the session from the first call on. */
export function onPage(s: Session): () => void {
  if (!followed) {
    followed = s;
    $effect.root(() => {
      $effect(() => mark(state.here ? '' : s.conversation.busy ? 'working' : signature(s) !== state.seen ? 'unread' : ''));
    });
    // Sveltia may draw its buttons again when the page changes: the mark is put back.
    window.addEventListener('hashchange', () => requestAnimationFrame(() => mark(currentMark)));
  }
  state.here = true;
  return () => {
    state.seen = signature(s);
    state.here = false;
  };
}

/** The colour behind an element: the first of its ancestors' that isn't transparent. */
function background(e: Element): string {
  for (let p = e.parentElement; p; p = p.parentElement) {
    const c = getComputedStyle(p).backgroundColor;
    if (c && c !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return 'Canvas';
}

function mark(m: Mark, trials = 0): void {
  currentMark = m;
  cancelAnimationFrame(pending);
  const button = document.querySelector<HTMLElement>(`[role="radiogroup"] [role="radio"][aria-label^="${NAME}"]`);
  if (!button) {
    // Sveltia still drawing its page: tried again for half a second.
    if (trials < 30) pending = requestAnimationFrame(() => mark(m, trials + 1));
    return;
  }
  let dot = button.querySelector<HTMLElement>(`:scope > .${dotClass()}`);
  if (!m) {
    dot?.remove();
    button.setAttribute('aria-label', NAME);
    return;
  }
  if (!dot) {
    dot = document.createElement('span');
    dot.className = dotClass();
    dot.setAttribute('aria-hidden', 'true');
    Object.assign(dot.style, { position: 'absolute', top: '4px', right: '4px', width: '8px', height: '8px', borderRadius: '50%', pointerEvents: 'none' });
    if (getComputedStyle(button).position === 'static') button.style.position = 'relative';
    button.append(dot);
  }
  // A ring of the toolbar's own colour keeps it apart from the icon, in Sveltia's light and dark themes alike.
  dot.style.outline = `2px solid ${background(button)}`;
  // Working: grey, and breathing unless the owner's device asks for less motion. Something new: Sveltia's accent colour.
  dot.style.background = m === 'unread' ? 'var(--sui-primary-accent-color)' : 'var(--sui-secondary-foreground-color)';
  for (const a of dot.getAnimations()) a.cancel();
  if (m === 'working' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    dot.animate([{ opacity: 1 }, { opacity: 0.3 }], { duration: 900, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' });
  }
  button.setAttribute('aria-label', NAMES[m]);
}
