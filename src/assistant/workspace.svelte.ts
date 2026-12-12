// The files the Assistant works on: the site as it is on main, read from GitHub as needed, and the drafts written over
// it during the conversation. Nothing leaves the browser until the owner asks to prepare the publication (publication.svelte.ts).
import { SvelteMap } from 'svelte/reactivity';
import type { Forge } from './forge';

export interface Draft {
  /** The new text of a text file. */
  text?: string;
  /** A photo added from the conversation, already resized and stripped of its metadata (photos.ts). */
  image?: Blob;
  deleted?: boolean;
}

export type Change = { path: string; kind: 'added' | 'modified' | 'deleted' };

export class Workspace {
  /** main when the conversation started, or since the last publication. */
  commit = $state('');
  treeSha = '';
  /** The files on main: path → blob. */
  private tree = new Map<string, { sha: string; size: number }>();
  private texts = new Map<string, Promise<string>>();
  private urls = new Map<string, { image: Blob; url: string }>();
  drafts = new SvelteMap<string, Draft>();
  /**
   * The version on main of each file the Assistant read or wrote, when it did: before publishing, a file changed on main
   * since then (the owner saving in the CMS meanwhile) stops the publication instead of being overwritten.
   */
  seenShas = new Map<string, string | null>();

  constructor(private gh: Forge) {}

  /** Reads main: its last commit and the list of its files. */
  async load(): Promise<void> {
    const t = await this.gh.head('main');
    const files = await this.gh.tree(t.tree);
    this.tree = new Map(files.map((f) => [f.path, { sha: f.sha, size: f.size ?? 0 }]));
    this.commit = t.commit;
    this.treeSha = t.tree;
  }

  /** The version of a file on main, or null if it isn't there. */
  shaOnMain(path: string): string | null {
    return this.tree.get(path)?.sha ?? null;
  }

  private note(path: string) {
    if (!this.seenShas.has(path)) this.seenShas.set(path, this.shaOnMain(path));
  }

  exists(path: string): boolean {
    const b = this.drafts.get(path);
    return b ? !b.deleted : this.tree.has(path);
  }

  size(path: string): number {
    const b = this.drafts.get(path);
    if (b?.text !== undefined) return new TextEncoder().encode(b.text).length;
    if (b?.image) return b.image.size;
    return this.tree.get(path)?.size ?? 0;
  }

  /** Whether the file holds an image rather than text. */
  isImage(path: string): boolean {
    return !!this.drafts.get(path)?.image || /\.(jpe?g|png|webp|gif|avif|svg|ico)$/i.test(path);
  }

  /** The files whose path starts with `folder`, drafts included, deleted ones left out. */
  listFiles(folder: string): string[] {
    const prefix = folder.replace(/\/?$/, '/').replace(/^\/$/, '');
    const everything = new Set([...this.tree.keys(), ...this.drafts.keys()]);
    return [...everything].filter((c) => c.startsWith(prefix) && this.exists(c)).sort();
  }

  /** A text file as it is now: the draft, or main's version. */
  async read(path: string): Promise<string> {
    const b = this.drafts.get(path);
    if (b?.deleted) throw new Error(`${path} is deleted in the draft.`);
    if (b?.text !== undefined) return b.text;
    const f = this.tree.get(path);
    if (!f) throw new Error(`${path} doesn't exist.`);
    this.note(path);
    let t = this.texts.get(f.sha);
    if (!t) {
      t = this.gh.blob(f.sha).then((o) => new TextDecoder().decode(o));
      // A failed read is tried again next time.
      t.catch(() => this.texts.delete(f.sha));
      this.texts.set(f.sha, t);
    }
    return t;
  }

  /** An image as it is now: a photo added in the conversation, or main's file, typed after its extension. */
  async image(path: string): Promise<Blob> {
    const b = this.drafts.get(path);
    if (b?.image) return b.image;
    if (b?.deleted || !this.tree.has(path)) throw new Error(`${path} doesn't exist.`);
    this.note(path);
    const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
    const type = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    return new Blob([await this.gh.blob(this.tree.get(path)!.sha)], { type });
  }

  write(path: string, text: string): void {
    this.note(path);
    this.drafts.set(path, { text });
  }

  deleteFile(path: string): void {
    this.note(path);
    if (this.tree.has(path)) this.drafts.set(path, { deleted: true });
    else this.drafts.delete(path);
  }

  addImage(path: string, image: Blob): void {
    this.note(path);
    this.drafts.set(path, { image });
  }

  /** The address of a photo added in the conversation, for the preview; undefined for other files. */
  imageUrl(path: string): string | undefined {
    const image = this.drafts.get(path)?.image;
    if (!image) return undefined;
    const u = this.urls.get(path);
    if (u?.image === image) return u.url;
    if (u) URL.revokeObjectURL(u.url);
    const url = URL.createObjectURL(image);
    this.urls.set(path, { image, url });
    return url;
  }

  /** The drafts, as changes to main. A text written back exactly as main has it is dropped first. */
  async changes(): Promise<Change[]> {
    for (const [path, b] of [...this.drafts]) {
      if (b.text !== undefined && this.tree.has(path)) {
        const f = this.tree.get(path)!;
        const original = await (this.texts.get(f.sha) ?? this.gh.blob(f.sha).then((o) => new TextDecoder().decode(o)));
        if (original === b.text) this.drafts.delete(path);
      }
    }
    return [...this.drafts].map(([path, b]) => ({
      path,
      kind: b.deleted ? 'deleted' : this.tree.has(path) ? 'modified' : 'added',
    }));
  }

  /** The drafts and the versions read, as the device keeps them (memory.ts). */
  state(): { drafts: [string, Draft][]; seenShas: [string, string | null][] } {
    return { drafts: [...this.drafts].map(([c, b]) => [c, { ...b }]), seenShas: [...this.seenShas] };
  }

  /** Drafts kept on the device, over main as it is now: a file changed there meanwhile is caught before publishing. */
  restore(drafts: [string, Draft][], seenShas: [string, string | null][]): void {
    this.drafts.clear();
    for (const [c, b] of drafts) this.drafts.set(c, b);
    this.seenShas = new Map(seenShas);
  }

  /** After a publication: main now holds the drafts. */
  async reset(): Promise<void> {
    this.drafts.clear();
    this.seenShas.clear();
    for (const u of this.urls.values()) URL.revokeObjectURL(u.url);
    this.urls.clear();
    await this.load();
  }
}
