// Everything the Assistant tab holds, kept at module level: Sveltia unmounts the tab when the owner opens another page of the
// CMS, and the conversation, the drafts and a publication under way must be there when they come back. They are also
// kept on the device between the model's turns (memory.ts): a reload, or the browser closed and opened again, takes
// them up where they were. So is the message the owner is writing, with its photos and the parts of the preview it shows.
// « New conversation » moves the old one to the past conversations; the message being written stays.
import { forgeName, forgeToken, signedIn } from './forge';
import { makeForge } from './forges';
import { Workspace } from './workspace.svelte';
import { Conversation, type Excerpt } from './conversation.svelte';
import { Publication } from './publication.svelte';
import { home, collectionsOf, photosOf, allViews, viewOf } from './preview';
import { Workshop, inPreview } from './frame/workshop';
import { hiddenFrame, screenOf, type Frame } from './frame/frame';
import type { Capture, ForcedState, Violation } from './frame/messages';
import { choice, type Choice } from './models';
import { isContent, problems } from './content';
import { codeKindOf, structureDrafted } from './rules';
import { upToDate, chunkMissing } from './version.svelte';
import { Memory, search, titleOf, type Cancellation, type Archive, type ConversationState, type KeptMessage, type Work } from './memory';
import { lockName, pendingMessage as pendingKey } from './storage';
import { cap, editorOf, owner, useEditor } from '../site';
import { toRelay, words } from './i18n';

const w = words.session;

/**
 * Whether this browser tab may keep the work on the device: the first tab of the CMS holds it until it closes, and a
 * second one works without, rather than both writing over each other.
 */
function holdLock(): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise((ok) => {
    navigator.locks.request(lockName(), { ifAvailable: true }, (lock) => {
      ok(!!lock);
      return lock ? new Promise<void>(() => {}) : undefined;
    });
  });
}

/** The message the owner is writing; its photos and parts of the preview with the address of their thumbnail. */
export interface Message {
  text: string;
  photos: { file: File; url: string }[];
  excerpts: (Excerpt & { url: string })[];
}

/**
 * The message this person's page kept in this browser tab as it went (getSession), when the device's store couldn't be
 * written in time; read once. Another person's waits there for them. Before tuteur 0.0.1, it was kept for no one.
 */
function keptHere(login: string): string {
  try {
    for (const key of [pendingKey(login), pendingKey()]) {
      const text = sessionStorage.getItem(key);
      if (text === null) continue;
      sessionStorage.removeItem(key);
      return text;
    }
  } catch {}
  return '';
}

export class Session {
  gh = makeForge(forgeToken);
  workspace = new Workspace(this.gh);
  /** The page in the preview: the content file it comes from. */
  path = $state(home());
  /** Which providers have a key on the relay, by id (models.ts); null until known. */
  providers = $state<Record<string, boolean> | null>(null);
  ready = $state(false);
  error = $state('');
  /** Why the work isn't kept on this device, when it isn't. */
  warning = $state('');
  /** The past conversations kept on this device, the last first. */
  archives = $state<Archive[]>([]);
  /** The drafts « Cancel the changes » last took away, which « Bring back » brings back while there are no others. */
  cancellation = $state.raw<Cancellation | null>(null);
  conversation: Conversation;
  publication: Publication;
  /** The message being written, until it is sent: here rather than in the tab, which Sveltia unmounts. */
  message = $state<Message>({ text: '', photos: [], excerpts: [] });
  /** The device's store, while this tab holds it. */
  memory: Memory | null = null;
  /** The drafts' code, compiled for the preview frames. */
  workshop = new Workshop(this.workspace);
  /** The frame out of sight where the tools try the drafts, opened at the first trial. */
  private trials: Frame | null = null;
  /** The frames out of sight that draw a page for the model to look at (view_page), one per width, opened when asked. */
  /** The frames view_page draws in, by width: the last two kept, the computer's and the phone's most often. */
  private viewers = new Map<number, Frame>();

  private starting: Promise<void> | null = null;
  private scheduled = 0;
  private typing = 0;

  constructor() {
    this.conversation = new Conversation(this.workspace, forgeToken, {
      show: (c) => (this.path = c),
      propose: (p) => (this.publication.proposal = p),
      search: async (r) => search(this.memory ? await this.memory.conversations() : [], r),
      tryOut: (c) => this.tryOut(c),
      look: (c, width, selector, state, from) => this.look(c, width, selector, state, from),
      audit: (c, width) => this.audit(c, width),
      notes: () => this.gh.notes(),
      note: (title, body) => this.gh.note(title, body),
      check: (title) => this.runChecks(title),
      progress: async () => ({
        publication: this.publication.underWay(),
        cancelled: this.cancellation ? { when: this.cancellation.when, files: this.cancellation.drafts.map(([path]) => path) } : null,
        history: await this.gh.publications().catch((e) => {
          console.warn('[assistant] publications not read', e);
          return null;
        }),
      }),
    });
    const model = () => this.conversation.choice.model.name;
    this.publication = new Publication(this.gh, this.workspace, this.conversation, model);
    // A CMS page left open across an update: checked when the owner comes back to it, and every 5 minutes while in view.
    const check = () => {
      if (document.visibilityState === 'visible') void upToDate();
    };
    document.addEventListener('visibilitychange', check);
    setInterval(check, 5 * 60_000);
    this.publication.onCancellation = (a) => {
      this.cancellation = a;
      this.memory?.writeCancellation(a).catch((e) => console.warn('[assistant] cancellation not kept', e));
    };
    // A new change ends the way back: what was cancelled would otherwise come back over newer work, after a publication.
    $effect.root(() => {
      $effect(() => {
        if (!this.workspace.drafts.size || !this.cancellation) return;
        this.cancellation = null;
        this.memory?.writeCancellation(null).catch((e) => console.warn('[assistant] cancellation not cleared', e));
      });
    });
  }

  /** Who the session started with (signedIn().login): the person, their level, the model's instructions are theirs. */
  private person: string | null = null;

  /**
   * Reads main and asks the relay which providers it can reach. Tried again at each visit until it works. Someone else
   * signed in since, in this same page (Sveltia signs out without reloading it): the page is loaded again, so that the
   * Assistant works with them, at their level, and never at the one before's.
   */
  begin(): Promise<void> {
    if (this.person !== null && signedIn().login !== this.person) {
      location.reload();
      return new Promise(() => {});
    }
    if (this.ready) return Promise.resolve();
    this.starting ??= this.launch().finally(() => (this.starting = null));
    return this.starting;
  }

  private async launch(): Promise<void> {
    this.error = '';
    if (!forgeToken()) {
      this.error = w.noForge(forgeName());
      return;
    }
    try {
      const r = await fetch('/api/assistant/providers', { headers: toRelay(forgeToken()), cache: 'no-store' });
      if (!r.ok) {
        const message = ((await r.json().catch(() => ({}))) as { error?: string }).error;
        throw new Error(message ?? w.unavailable);
      }
      const providers = (await r.json()) as Record<string, boolean>;
      // Who is signed in, and so how far the Assistant goes with them (site.ts, editors and levels).
      const role = r.headers.get('x-forge-role');
      useEditor(editorOf({ ...signedIn(), role: role === 'maintain' ? 'maintain' : 'write' }));
      this.person = signedIn().login;
      // The message this person was writing when the page last went, kept in this tab.
      const kept = keptHere(this.person);
      if (kept && !this.message.text.trim()) this.message.text = kept;
      await this.workspace.load();
      this.providers = providers;
      // The default model, or the first one whose provider has a key.
      const available = choice().filter((x) => providers[x.connection.id]);
      if (!available.some((x) => x.key === this.conversation.model) && available.length) this.conversation.model = available[0].key;
      if (!available.length) {
        throw new Error(w.noKey);
      }
      if (!this.memory && !this.warning) await this.resumeWork(available);
      this.ready = true;
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
    }
  }

  /** Takes up the work kept on this device, then keeps it as it changes. */
  private async resumeWork(available: Choice[]): Promise<void> {
    if (!(await holdLock())) {
      this.warning = w.otherTab;
      return;
    }
    this.memory = await Memory.open(this.person ?? '');
    if (!this.memory) {
      this.warning = w.notKept;
      return;
    }
    this.archives = await this.memory.conversations();
    this.cancellation = (await this.memory.readCancellation().catch(() => undefined)) ?? null;
    const t = await this.memory.readWork().catch(() => undefined);
    if (t) {
      this.workspace.restore(t.drafts, t.seenShas);
      if (this.workspace.exists(t.path)) this.path = t.path;
      // A conversation goes on with its own model only; without its key any more, it joins the past ones.
      if (available.some((x) => x.key === t.conversation.model)) this.conversation.restore(t.conversation);
      else await this.archive(t.conversation);
      await this.publication.resumeWork(t.publication);
    }
    const m = await this.memory.readMessage().catch(() => undefined);
    if (m) this.restoreMessage(m);
    this.keep();
    this.keepMessage();
  }

  addPhotos(files: Iterable<File>): void {
    for (const f of files) if (f.type.startsWith('image/')) this.message.photos.push({ file: f, url: URL.createObjectURL(f) });
  }

  removePhoto(i: number): void {
    URL.revokeObjectURL(this.message.photos[i].url);
    this.message.photos.splice(i, 1);
  }

  addExcerpt(e: Excerpt): void {
    this.message.excerpts.push({ ...e, url: URL.createObjectURL(e.image) });
  }

  removeExcerpt(i: number): void {
    URL.revokeObjectURL(this.message.excerpts[i].url);
    this.message.excerpts.splice(i, 1);
  }

  /** The message as it goes to the model; the box is empty after. */
  takeMessage(): KeptMessage {
    const m = this.message;
    const taken = { text: m.text, photos: m.photos.map((p) => p.file), excerpts: m.excerpts.map(({ image, caption }) => ({ image, caption })) };
    for (const p of [...m.photos, ...m.excerpts]) URL.revokeObjectURL(p.url);
    this.message = { text: '', photos: [], excerpts: [] };
    return taken;
  }

  /** The message kept on the device, unless the owner has started another meanwhile, or the page kept a newer one as it went. */
  private restoreMessage(m: KeptMessage): void {
    if (!this.message.text.trim()) this.message.text = m.text;
    if (this.message.photos.length || this.message.excerpts.length) return;
    this.addPhotos(m.photos);
    for (const e of m.excerpts) this.addExcerpt(e);
  }

  /** Keeps the message on the device: its text shortly after the owner stops typing, its images as soon as they change. */
  private keepMessage(): void {
    $effect.root(() => {
      $effect(() => {
        const text = this.message.text;
        clearTimeout(this.typing);
        this.typing = window.setTimeout(() => this.memory?.writeMessageText(text).catch((e) => console.warn('[assistant] message not kept', e)), 400);
      });
      $effect(() => {
        const photos = this.message.photos.map((p) => p.file);
        const excerpts = this.message.excerpts.map(({ image, caption }) => ({ image, caption }));
        this.memory?.writeMessageImages({ photos, excerpts }).catch((e) => console.warn('[assistant] message images not kept', e));
      });
    });
  }

  /** As the page goes: the message's text in this browser tab, at once, should the device's store not be written in time. */
  keepMessageHere(): void {
    try {
      if (this.message.text.trim()) sessionStorage.setItem(pendingKey(this.person ?? signedIn().login), this.message.text);
    } catch {}
  }

  private work(): Work {
    return { conversation: this.conversation.state(), ...this.workspace.state(), publication: this.publication.state(), path: this.path };
  }

  /** Saves the work at once, before the page reloads: what changed in the last instant isn't saved yet (garder). */
  async saveNow(): Promise<void> {
    clearTimeout(this.typing);
    this.memory?.writeMessageText(this.message.text).catch((e) => console.warn('[assistant] message not kept', e));
    if (!this.memory || this.conversation.busy || ['sending', 'publishing'].includes(this.publication.step)) return;
    clearTimeout(this.scheduled);
    await this.memory.writeWork(this.work()).catch((e) => console.warn('[assistant] work not kept', e));
  }

  /** Saves the work on the device shortly after it changes, never in the middle of a turn or of a request to GitHub. */
  private keep(): void {
    $effect.root(() => {
      $effect(() => {
        if (this.conversation.busy || ['sending', 'publishing'].includes(this.publication.step)) return;
        // Everything kept is read here, so that any change of it plans a save.
        const t = this.work();
        clearTimeout(this.scheduled);
        this.scheduled = window.setTimeout(() => {
          this.memory?.writeWork(t).catch((e) => console.warn('[assistant] work not kept', e));
        }, 400);
      });
    });
  }

  /**
   * The checks of « Check », started by the model (run_checks) once its change of layout or code is done:
   * whether they were started, and what the model is told.
   */
  async runChecks(title: string): Promise<{ started: boolean; text: string }> {
    const p = this.publication;
    const notStarted = (text: string) => ({ started: false, text });
    if (p.step === 'sending' || p.step === 'publishing') return notStarted('A check or a publication is already under way.');
    const unchanged = !!p.sent && (await p.fingerprint()) === p.sent;
    if (unchanged && p.step === 'checking') return notStarted('This draft is already being checked: the result will come back to you by itself.');
    if (unchanged && p.step === 'ready') return notStarted(`This draft has already passed all the checks: ${owner().name} can publish.`);
    if (unchanged && p.step === 'failed') return notStarted('This draft, as it is, has already failed the checks: fix it before starting them again.');
    // Content alone is tried whole in the preview, against the same rules as the build: the owner checks it before publishing.
    if (![...this.workspace.drafts.keys()].some((c) => codeKindOf(c))) {
      return notStarted(`The draft changes only content, already tried in the preview against the site's rules: ${owner().name} clicks « ${words.tab.check} » ${owner().himself} before publishing.`);
    }
    const problem = await p.check({ byModel: true, title });
    if (problem) return notStarted(problem);
    return {
      started: true,
      text:
        `Checks started: the site is built at a test address, with its types and all its tests, in 3 to 5 minutes. A failure will come back to you with its report, and a success with ${owner().name}'s next message. Don't change the draft until then: a change would need them started again.`,
    };
  }

  /**
   * Draws, out of sight, what a draft changes, as the preview would: the page of a content file, or every page for a
   * change of code. What went wrong, or null. The page frames (.astro) and the site's structure (its schemas, its form,
   * its documents) aren't drawn in the browser: the checks of « Check » build them.
   */
  async tryOut(path: string): Promise<string | null> {
    try {
      const { modules, errors, tailwind } = await this.workshop.modules();
      if (errors.length) return errors.join('\n');
      if (path.endsWith('.astro') || codeKindOf(path) === 'structure') return null;
      // Content under a drafted schema: the preview holds main's schemas and page logic, the build the drafted ones.
      if (isContent(path) && structureDrafted(this.workspace)) return null;
      const [collections, views] = await Promise.all([
        collectionsOf(this.workspace),
        inPreview(path) ? allViews(this.workspace) : viewOf(this.workspace, path).then((v) => [{ ...v, name: 'the page' }]),
      ]);
      this.trials ??= hiddenFrame();
      await this.trials.modules(modules, tailwind);
      const breakdowns = await this.trials.tryOut(collections, views, photosOf(this.workspace));
      if (!breakdowns.length) return null;
      // The same failure on several pages is said once, with the pages.
      const byMistake = new Map<string, string[]>();
      for (const p of breakdowns) byMistake.set(p.error, [...(byMistake.get(p.error) ?? []), p.page]);
      const where = (pages: string[]) => (views.length > 1 && pages.length === views.length ? 'every page' : pages.join(', '));
      return [...byMistake].slice(0, 8).map(([error, pages]) => `${where(pages)}: ${error}`).join('\n');
    } catch (e) {
      if (chunkMissing(e)) throw e;
      // A frame that no longer answers is replaced at the next trial.
      this.trials?.close();
      this.trials?.element.remove();
      this.trials = null;
      return e instanceof Error ? e.message : String(e);
    }
  }

  /**
   * A picture of the page of a content file as the preview draws it, drafts included, at a width in CSS pixels: the
   * whole page or the element a CSS selector names, hovered or focused if asked, in slices of about a screen from
   * `from`.
   */
  async look(path: string, width: number, selector: string, state: ForcedState, from: number): Promise<Capture> {
    // About a screen per slice: 1000 pixels at a computer's width, 780 at a phone's (drawn twice as large).
    return this.inViewer(path, width, (c) =>
      c.capture({ zone: selector ? { selector } : null, state, from, slice: width < 600 ? 780 : 1000, slices: 4 }),
    );
  }

  /** The accessibility rules the page of a content file breaks, drawn with the drafts at a width, as the tests check. */
  async audit(path: string, width: number): Promise<Violation[]> {
    return this.inViewer(path, width, (c) => c.audit());
  }

  /** Draws the page of a content file, drafts included, in the frame kept for a width, then does something with it. */
  private async inViewer<T>(path: string, width: number, run: (c: Frame) => Promise<T>): Promise<T> {
    const { modules, errors, tailwind } = await this.workshop.modules();
    if (errors.length) throw new Error(`the drafts' code doesn't compile: ${errors[0]}`);
    const [collections, view] = await Promise.all([collectionsOf(this.workspace), viewOf(this.workspace, path)]);
    let c = this.viewers.get(width);
    if (!c) {
      c = hiddenFrame(screenOf(width), words.preview.viewer);
      this.viewers.set(width, c);
      for (const [l, v] of [...this.viewers].slice(0, -2)) this.forgetViewer(l, v);
    }
    try {
      await c.modules(modules, tailwind);
      const error = await c.render(collections, view, photosOf(this.workspace), true, '');
      if (error) throw new Error(error);
      return await run(c);
    } catch (e) {
      // Made again at the next call: a frame that no longer answers, or one left with a page that failed.
      this.forgetViewer(width, c);
      throw e;
    }
  }

  private forgetViewer(width: number, c: Frame): void {
    c.close();
    c.element.remove();
    this.viewers.delete(width);
  }

  /** Whether leaving the page now would lose something. */
  get toLose(): boolean {
    if (this.conversation.busy || ['sending', 'publishing'].includes(this.publication.step)) return true;
    return !this.memory && this.workspace.drafts.size > 0;
  }

  /** « New conversation »: the drafts stay, the conversation joins the past ones. */
  async newConversation(): Promise<void> {
    const e = this.conversation.state();
    this.conversation.restart();
    await this.archive(e);
  }

  private async archive(e: ConversationState): Promise<void> {
    if (!this.memory || !e.bubbles.some((b) => b.kind === 'owner')) return;
    const end = new Date().toISOString();
    await this.memory.archive({ start: e.start || end, end, model: e.model, title: titleOf(e.bubbles), bubbles: e.bubbles, attachments: e.attachments, excerpts: e.excerpts });
    this.archives = await this.memory.conversations();
  }

  /**
   * « Take out », on one change of the list: its file goes back to the site's version, if the other drafts still hold
   * without it (a page showing a photo it added, a component importing one it made). Otherwise it stays, and the
   * reason is returned for the owner. The model learns of it with the owner's next message.
   */
  async remove(path: string): Promise<string | null> {
    const before = this.workspace.drafts.get(path);
    if (!before || this.conversation.busy || ['sending', 'publishing'].includes(this.publication.step)) return null;
    this.workspace.drafts.delete(path);
    if (!(await this.holds(path))) {
      this.workspace.drafts.set(path, before);
      return w.needed;
    }
    if (!this.workspace.exists(this.path)) this.path = home();
    // The summary proposed for the publication may name this change: the model proposes again.
    this.publication.proposal = null;
    // The last one gone, it is « Cancel the changes »: the pull request of a check, if any, goes too.
    if (!this.workspace.drafts.size) await this.publication.cancel();
    else {
      const state = this.workspace.shaOnMain(path) ? 'is back to its live version' : 'no longer exists in the draft';
      this.conversation.note(`[Draft] ${cap(owner().name)} took back the change to ${path}: the file ${state}.`);
    }
    return null;
  }

  /**
   * « Bring back »: the drafts last cancelled come back as they were, while there are no others, with the versions of main
   * they were made over: a file changed on main since then stops the publication rather than being overwritten. The
   * model learns of it with the owner's next message.
   */
  async reinstate(): Promise<void> {
    const a = this.cancellation;
    if (!a || this.workspace.drafts.size || this.conversation.busy || ['sending', 'publishing'].includes(this.publication.step)) return;
    this.workspace.restore(a.drafts, a.seenShas);
    this.cancellation = null;
    await this.memory?.writeCancellation(null).catch((e) => console.warn('[assistant] cancellation not cleared', e));
    this.publication.message = w.reinstated;
    const files = a.drafts.map(([c]) => c).join(', ');
    this.conversation.note(`[Draft] ${cap(owner().name)} brought back the changes ${owner().he} had cancelled: ${files}.`);
  }

  /** Whether the drafts still hold together: the content's rules, then every page drawn with the code changed. */
  private async holds(removed: string): Promise<boolean> {
    for (const [f, b] of this.workspace.drafts) {
      if (b.text !== undefined && isContent(f) && problems(f, b.text, (p) => this.workspace.exists(p)).length) return false;
    }
    const code = [removed, ...this.workspace.drafts.keys()].find((f) => inPreview(f));
    return !code || (await this.tryOut(code)) === null;
  }

  async deleteConversation(id: number): Promise<void> {
    if (!this.memory) return;
    await this.memory.deleteFile(id);
    this.archives = await this.memory.conversations();
  }
}

let session: Session | null = null;

/** The one session of this page of the CMS. */
export function getSession(): Session {
  if (!session) {
    session = new Session();
    // Leaving while the model works, or with drafts this browser can't keep, asks first (the browser's own question).
    window.addEventListener('beforeunload', (e) => {
      if (session?.toLose) e.preventDefault();
    });
    // The work is saved shortly after it changes (garder): a reload or a closing in between saves it at once. The
    // message being written goes in this browser tab too, at once: the device's store may not be written in time.
    window.addEventListener('pagehide', () => {
      session?.keepMessageHere();
      void session?.saveNow();
    });
  }
  return session;
}
