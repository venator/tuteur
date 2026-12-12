// What the Assistant keeps on this device, in the browser's IndexedDB: the work in progress (the conversation, the
// model's side of it, the owner's photos, the drafts and a publication under way, and the message they are writing), so that a
// reload or closing the browser loses nothing; the drafts last cancelled, which « Rétablir » brings back; and the last
// conversations, which the owner can reread and the model can search (search_conversations, tools.ts). None of it leaves
// the device: it is neither on GitHub nor shared between browsers.
import type { Bubble, Excerpt } from './conversation.svelte';
import type { Draft } from './workspace.svelte';
import type { Attachment } from './providers/common';
import type { PublicationState } from './publication.svelte';
import { words } from './i18n';
import { cap, owner } from '../site';
import { database } from './storage';

// The names of the base, its stores and keys stay as version 1 made them: renaming them would only cost a migration.
const VERSION = 2;
/** Past conversations kept; the oldest go first. */
export const CONVERSATIONS_MAX = 20;

/** A conversation as it is kept: what the owner saw, and what the model needs to go on. */
export interface ConversationState {
  /** « <provider id>/<model id> » (models.ts). */
  model: string;
  /** When the owner first wrote, as an ISO date; '' before that. */
  start: string;
  bubbles: Bubble[];
  /** The owner's photos, ready for the site (photos.ts); bubbles name them by their index. */
  attachments: Blob[];
  /** The parts of the preview the owner showed, likewise; absent from what was kept before they could. */
  excerpts?: Blob[];
  /** What the tab will tell the model with the owner's next message. */
  notes: string[];
  /** The model's side of the conversation, in its provider's own format (providers/); null before the first turn. */
  history: unknown[] | null;
  /** After a reply that failed, what « Réessayer » sends again: the owner's message, or the model's turn where it broke off. */
  resumption?: { text: string; images: Attachment[] } | 'continuation';
}

/** The message the owner is writing, before they send it: its text, their photos, the parts of the preview they pointed at. */
export interface KeptMessage {
  text: string;
  photos: File[];
  excerpts: Excerpt[];
}

/** The work in progress. */
export interface Work {
  conversation: ConversationState;
  drafts: [string, Draft][];
  seenShas: [string, string | null][];
  publication: PublicationState;
  /** The page in the preview. */
  path: string;
}

/** The drafts « Annuler les modifications » took away, and when: « Rétablir » brings them back. */
export interface Cancellation {
  drafts: [string, Draft][];
  seenShas: [string, string | null][];
  /** An ISO date. */
  when: string;
}

/** A conversation the owner has left for a new one. */
export interface Archive {
  id: number;
  start: string;
  end: string;
  model: string;
  /** The owner's first message, shortened: how the list names it. */
  title: string;
  bubbles: Bubble[];
  attachments: Blob[];
  excerpts?: Blob[];
}

/** The kinds of bubble. One kept under another name is the owner's message, which the first versions named otherwise. */
const BUBBLE_KINDS = new Set<string>(['owner', 'assistant', 'choice', 'action', 'info', 'error']);
const kindOf = (kind: string): Bubble['kind'] => (BUBBLE_KINDS.has(kind) ? (kind as Bubble['kind']) : 'owner');
/** Bubbles as they were kept, their kinds as they are now. */
export const asNow = (bubbles: Bubble[]): Bubble[] => bubbles.map((b) => (BUBBLE_KINDS.has(b.kind) ? b : { ...b, kind: kindOf(b.kind) }));

/** A bubble as version 1 kept it, under French names (read once, untyped). */
function bubbleFrom1(b: any): Bubble {
  const KINDS: Record<string, Bubble['kind']> = { choix: 'choice', erreur: 'error' };
  return {
    kind: KINDS[b.genre] ?? kindOf(b.genre),
    text: b.texte ?? '',
    ...(b.photos ? { photos: b.photos } : {}),
    ...(b.extraits ? { excerpts: b.extraits } : {}),
    ...(b.options ? { options: b.options } : {}),
    ...(b.choisie !== undefined ? { chosen: b.choisie } : {}),
    ...(b.chemin ? { path: b.chemin } : {}),
    ...(b.echec ? { failure: true } : {}),
    ...(b.serie ? { series: { template: b.serie.gabarit, detail: b.serie.detail } } : {}),
  };
}

/**
 * Version 1 (until December 2026) kept the same things under French names. The past conversations are renamed. The work
 * in progress joins them as a past conversation, without its drafts: they were written for the site's files and fields
 * of then, renamed since, and published they would bring the old ones back. The owner reads in it that they were not kept.
 * The drafts last cancelled go for the same reason.
 */
function fromVersion1(x: IDBTransaction): void {
  const work = x.objectStore('travail');
  const conversations = x.objectStore('conversations');
  const all = conversations.openCursor();
  all.onsuccess = () => {
    const c = all.result;
    if (c) {
      const a = c.value;
      c.update({ id: a.id, start: a.debut, end: a.fin, model: a.modele, title: a.titre, bubbles: (a.bulles ?? []).map(bubbleFrom1), attachments: a.pieces ?? [], excerpts: a.extraits ?? [] });
      c.continue();
      return;
    }
    // Once the past ones are renamed, the one in progress joins them.
    const current = work.get('courant');
    current.onsuccess = () => {
      const t = current.result;
      work.delete('courant');
      work.delete('annulation');
      const e = t?.conversation;
      if (!e?.bulles?.length) return;
      const bubbles: Bubble[] = e.bulles.map(bubbleFrom1);
      const drafts = ((t.brouillons ?? []) as [string, unknown][]).map(([path]) => path);
      if (drafts.length) {
        bubbles.push({
          kind: 'info',
          text: words.conversation.draftsDropped(drafts.join(', ')),
        });
      }
      const end = new Date().toISOString();
      conversations.add({ start: e.debut || end, end, model: e.modele, title: titleOf(bubbles), bubbles, attachments: e.pieces ?? [], excerpts: e.extraits ?? [] });
    };
  };
}

const wait = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, ko) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });

const done = (t: IDBTransaction) =>
  new Promise<void>((ok, ko) => {
    t.oncomplete = () => ok();
    t.onerror = t.onabort = () => ko(t.error);
  });

/** A store of the device, made or brought up to this version. */
function openBase(name: string): Promise<IDBDatabase> {
  const r = indexedDB.open(name, VERSION);
  r.onupgradeneeded = (e) => {
    const b = r.result;
    if (!b.objectStoreNames.contains('travail')) b.createObjectStore('travail');
    if (!b.objectStoreNames.contains('conversations')) b.createObjectStore('conversations', { keyPath: 'id', autoIncrement: true });
    if (e.oldVersion === 1) fromVersion1(r.transaction!);
  };
  return wait(r);
}

export class Memory {
  private constructor(private base: IDBDatabase) {}

  /**
   * The device's store of the person signed in, by their login (storage.ts), or null when the browser refuses one (some
   * private windows). The site's own store belongs to the first login that opens it, which it keeps; with none (Sveltia's
   * test backend), it is opened as it is.
   */
  static async open(login: string): Promise<Memory | null> {
    try {
      let base = await openBase(database());
      const me = login.toLowerCase();
      const first = await wait<string | undefined>(base.transaction('travail').objectStore('travail').get('login'));
      if (me && first === undefined) {
        const x = base.transaction('travail', 'readwrite');
        x.objectStore('travail').put(me, 'login');
        await done(x);
      } else if (me && first !== me) {
        base.close();
        base = await openBase(database(me));
      }
      // A newer version of the tab, opened elsewhere, upgrades the base once this one lets go of it.
      base.onversionchange = () => base.close();
      return new Memory(base);
    } catch (e) {
      console.warn('[assistant] memory unavailable', e);
      return null;
    }
  }

  async readWork(): Promise<Work | undefined> {
    const t: Work | undefined = await wait(this.base.transaction('travail').objectStore('travail').get('courant'));
    return t?.conversation ? { ...t, conversation: { ...t.conversation, bubbles: asNow(t.conversation.bubbles ?? []) } } : t;
  }

  async writeWork(t: Work): Promise<void> {
    const x = this.base.transaction('travail', 'readwrite');
    x.objectStore('travail').put(t, 'courant');
    await done(x);
  }

  /**
   * The message being written, kept next to the work in progress: its text under one key, its images under another, so
   * that typing doesn't write the images again.
   */
  async readMessage(): Promise<KeptMessage> {
    const s = this.base.transaction('travail').objectStore('travail');
    const [text, images] = await Promise.all([wait<string | undefined>(s.get('message')), wait<Omit<KeptMessage, 'text'> | undefined>(s.get('message-images'))]);
    return { text: text ?? '', photos: images?.photos ?? [], excerpts: images?.excerpts ?? [] };
  }

  async writeMessageText(text: string): Promise<void> {
    const x = this.base.transaction('travail', 'readwrite');
    x.objectStore('travail').put(text, 'message');
    await done(x);
  }

  async writeMessageImages(images: Omit<KeptMessage, 'text'>): Promise<void> {
    const x = this.base.transaction('travail', 'readwrite');
    x.objectStore('travail').put(images, 'message-images');
    await done(x);
  }

  /** The drafts last cancelled, kept next to the work in progress; null once restored. */
  async readCancellation(): Promise<Cancellation | undefined> {
    return wait(this.base.transaction('travail').objectStore('travail').get('annulation'));
  }

  async writeCancellation(a: Cancellation | null): Promise<void> {
    const x = this.base.transaction('travail', 'readwrite');
    if (a) x.objectStore('travail').put(a, 'annulation');
    else x.objectStore('travail').delete('annulation');
    await done(x);
  }

  /** Keeps a conversation the owner leaves, and only the last CONVERSATIONS_MAX. */
  async archive(a: Omit<Archive, 'id'>): Promise<void> {
    const x = this.base.transaction('conversations', 'readwrite');
    const s = x.objectStore('conversations');
    s.add(a);
    const keys = (await wait(s.getAllKeys())) as number[];
    for (const key of keys.sort((m, n) => m - n).slice(0, Math.max(0, keys.length - CONVERSATIONS_MAX))) s.delete(key);
    await done(x);
  }

  /** The past conversations, the last first. */
  async conversations(): Promise<Archive[]> {
    const all = (await wait(this.base.transaction('conversations').objectStore('conversations').getAll())) as Archive[];
    return all.map((a) => ({ ...a, bubbles: asNow(a.bubbles) })).sort((a, b) => b.id - a.id);
  }

  async deleteFile(id: number): Promise<void> {
    const x = this.base.transaction('conversations', 'readwrite');
    x.objectStore('conversations').delete(id);
    await done(x);
  }
}

/** A date as the owner reads it, in the tab's language. */
export const readableDate = (iso: string) =>
  iso ? new Intl.DateTimeFormat(words.locale, { dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso)) : '';

/** The owner's first message, as the list of conversations names it. */
export function titleOf(bubbles: Bubble[]): string {
  const t = bubbles.find((b) => b.kind === 'owner')?.text.trim().replace(/\s+/g, ' ') ?? '';
  return t.length > 80 ? `${t.slice(0, 79)}…` : t;
}

const WHO: Partial<Record<Bubble['kind'], string>> = { assistant: 'Assistant', choice: 'Assistant', action: 'Action', info: 'Note' };
/** Who wrote a bubble, in a passage found: the owner's messages by name. */
const who = (kind: Bubble['kind']) => (kind === 'owner' ? cap(owner().name) : WHO[kind]);
/** A date as the model reads it, at the owner's time: « 8 December 2026 at 14:05 ». */
const modelDate = (iso: string) => (iso ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso)) : '');
const withoutAccents = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** A long text cut around its first match. */
function around(text: string, words: string[], length: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= length) return t;
  const flat = withoutAccents(t);
  const i = Math.min(...words.map((m) => flat.indexOf(m)).filter((n) => n >= 0), t.length);
  const start = Math.max(0, Math.min(i - length / 3, t.length - length));
  return `${start > 0 ? '…' : ''}${t.slice(start, start + length)}${start + length < t.length ? '…' : ''}`;
}

/**
 * What the model reads when it searches the past conversations: the passages holding the most words of the search, the
 * best first, each with the message before it; without words, the list of the conversations.
 */
export function search(archives: Archive[], query: string): string {
  if (!archives.length) return 'No earlier conversation on this device.';
  const words = [...new Set(withoutAccents(query).split(/[^a-z0-9]+/).filter((m) => m.length > 1))];
  if (!words.length) {
    return [
      `${archives.length} earlier conversation${archives.length > 1 ? 's' : ''}, the latest first:`,
      ...archives.map((a) => `- ${modelDate(a.start)}: "${a.title}"`),
    ].join('\n');
  }
  const passages: { score: number; a: Archive; i: number }[] = [];
  for (const a of archives) {
    a.bubbles.forEach((b, i) => {
      if (!who(b.kind)) return;
      const t = withoutAccents(b.text);
      const score = words.filter((m) => t.includes(m)).length;
      if (score) passages.push({ score, a, i });
    });
  }
  if (!passages.length) return `Nothing about "${query}" in the ${archives.length} earlier conversation${archives.length > 1 ? 's' : ''}.`;
  passages.sort((x, y) => y.score - x.score || y.a.id - x.a.id || x.i - y.i);
  return passages
    .slice(0, 8)
    .map(({ a, i }) => {
      const b = a.bubbles[i];
      const before = a.bubbles.slice(0, i).findLast((x) => who(x.kind) && x.kind !== b.kind);
      return [
        `Conversation of ${modelDate(a.start)} ("${a.title}"):`,
        ...(before ? [`  ${who(before.kind)}: ${around(before.text, words, 200)}`] : []),
        `  ${who(b.kind)}: ${around(b.text, words, 600)}`,
      ].join('\n');
    })
    .join('\n\n');
}
