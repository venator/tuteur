import { en } from './en';
import { fr, type AssistantWords } from './fr';

export type { AssistantWords };

/** The languages the tab speaks, by their code. Another one adds a file beside these, with the same keys. */
export const WORDS: Record<string, AssistantWords> = { en, fr };

/** The words for a language tag (« fr-FR », « en », or a browser's Accept-Language): its first language's, or English. */
export const wordsFor = (tag: string | null | undefined): AssistantWords => WORDS[/^\s*([a-z]{2,3})\b/i.exec(tag ?? '')?.[1].toLowerCase() ?? ''] ?? en;

/**
 * The language of the CMS as Sveltia chooses it, from its saved settings and the browser's languages: the one picked in
 * its settings (« auto » until someone picks one), or else the browser's first.
 */
export function cmsLanguageOf(prefs: string | null, browser: readonly string[]): string | undefined {
  try {
    const picked = JSON.parse(prefs || '{}')?.locale;
    if (typeof picked === 'string' && /^[a-z]{2,3}(-|$)/i.test(picked)) return picked;
  } catch {
    // Settings that don't read leave the choice to the browser.
  }
  return browser[0];
}

/**
 * Read in the page, where Sveltia keeps its settings; the sandboxed preview frame has no storage of its own, and
 * follows the browser alone.
 */
function cmsLanguage(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  let prefs: string | null = null;
  try {
    prefs = localStorage.getItem('sveltia-cms.prefs');
  } catch {
    // The preview frame.
  }
  return cmsLanguageOf(prefs, navigator.languages?.length ? navigator.languages : [navigator.language]);
}

/**
 * The tab's words: in the CMS's language when the tab speaks it, English otherwise, and outside a browser (tests). The
 * relay, on the server, answers in the language the tab names with each request (relay.ts).
 */
export const words: AssistantWords = wordsFor(cmsLanguage());

/** A text given in one language or in several (`{ en, fr }`, models.ts): the tab's, or English, or the first. */
export const inTabLanguage = (text: string | Record<string, string>): string =>
  typeof text === 'string' ? text : (text[words.locale.slice(0, 2)] ?? text.en ?? Object.values(text)[0] ?? '');

/** The header naming the tab's language to the relay, which answers in it. */
export const LANGUAGE_HEADER = 'x-tuteur-language';

/** What the tab sends the relay with each request: the owner's forge token, which it checks, and the tab's language. */
export const toRelay = (token: string) => ({ 'x-forge-token': token, [LANGUAGE_HEADER]: words.locale });
