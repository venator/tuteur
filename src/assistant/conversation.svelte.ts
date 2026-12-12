// The conversation with the model: the owner's messages and photos, the model's replies as they stream, and the loop that
// runs its tools (tools.ts) until it has answered. The provider is chosen with the model, before the first message: a
// conversation can't change model midway (each provider caches, and reads back its own reasoning only). Between turns
// it can be saved whole and taken up again (memory.ts, session.svelte.ts). A reply that failed (provider overloaded,
// connection lost) can be asked for again; a question the model asks with answers (offer_choices) is answered by a
// click. The owner can show the model a part of the preview with their message (an « extrait »): a picture, not a photo for the
// site.
import { DEFAULT_MODEL, choice, type Choice } from './models';
import type { Workspace } from './workspace.svelte';
import { instructions } from './instructions';
import { definitions, execute, type Context, type Series } from './tools';
import { base64, forModel, forSite } from './photos';
import { errorMessage, type Adapter, type ToolCall, type Attachment, type ToolResult } from './providers/common';
import type { ConversationState } from './memory';
import { chunkMissing, version } from './version.svelte';
import { cap, owner, verb } from '../site';
import { words } from './i18n';

export interface Bubble {
  /** The owner, the model, a question of the model's with its answers, one of its actions, a note from the tab, a failure. */
  kind: 'owner' | 'assistant' | 'choice' | 'action' | 'info' | 'error';
  text: string;
  /** The owner's photos sent with it, by their index among the conversation's. */
  photos?: number[];
  /** The parts of the preview they showed with it, by their index among the conversation's. */
  excerpts?: number[];
  /** A question's answers, shown as buttons. */
  options?: string[];
  /** The answer the owner clicked. */
  chosen?: number;
  /** An action's file (tools.ts, Result.chemin): its page opens in the preview. */
  path?: string;
  /** An action refused or failed: the model was told why, and tries otherwise. */
  failure?: boolean;
  /** An action of a kind that shows as one line with the others done in a row (tools.ts, Result.serie). */
  series?: Series;
}

/** A part of a page of the preview the owner designated (AssistantPreview.svelte), to show the model with their message. */
export interface Excerpt {
  image: Blob;
  /** For the model: the page, the width, what the part is (frame/capture.ts). */
  caption: string;
}

/** Tool rounds for one message of the owner's before the model is stopped. */
const MAX_STEPS = 40;
const MAX_CHECKS = 3;

export class Conversation {
  bubbles = $state<Bubble[]>([]);
  busy = $state(false);
  /** The model, as « <provider id>/<model id> » (models.ts). */
  model = $state(DEFAULT_MODEL);
  /** Whether the owner has written: the model can't change any more. */
  started = $derived(this.bubbles.some((b) => b.kind === 'owner'));

  /** When the owner first wrote, as an ISO date. */
  private start = '';
  private adapter: Adapter | null = null;
  /** The model's side of a conversation taken up again, until its adapter is made at the next turn. */
  private keptHistory: unknown[] | null = null;
  private attachments: Blob[] = [];
  private urls = new Map<number, string>();
  /** The parts of the preview the owner showed, kept apart from their photos: never added to the site. */
  private excerpts: Blob[] = [];
  private excerptUrls = new Map<number, string>();
  /** The last copy of the model's side, made again only once it has grown: it holds the photos sent, as text. */
  private copy: { source: unknown[]; length: number; json: unknown[] } | null = null;
  private aborter: AbortController | null = null;
  /** Calls the model made whose results it hasn't had yet, and the results of those already run. */
  private pending: ToolCall[] = [];
  private completed: ToolResult[] = [];
  /** What the tab tells the model with the owner's next message, without a turn of its own (publication.svelte.ts). */
  private notes: string[] = [];
  /** The checks the model started since the owner last wrote: three at most, or a model fixing in a loop would run them all day. */
  private checksStarted = 0;
  /**
   * After a reply that failed: the message to send again, or 'continuation' when the model's side already holds it (or holds the
   * results of its tools) and only its reply is missing. Not kept on the device: after a reload, the owner writes again.
   */
  private toResume: { text: string; images: Attachment[] } | 'continuation' | null = null;
  /** Whether « Try again » is offered. */
  canRetry = $state(false);

  constructor(
    private workspace: Workspace,
    private token: () => string,
    private callbacks: Pick<Context, 'show' | 'propose' | 'search' | 'tryOut' | 'look' | 'audit' | 'notes' | 'note' | 'check' | 'progress'>,
  ) {}

  /** The address of one of the owner's photos, for the conversation. */
  photoUrl(i: number): string {
    let u = this.urls.get(i);
    if (!u && this.attachments[i]) this.urls.set(i, (u = URL.createObjectURL(this.attachments[i])));
    return u ?? '';
  }

  /** The address of one of the parts of the preview the owner showed, for the conversation. */
  excerptUrl(i: number): string {
    let u = this.excerptUrls.get(i);
    if (!u && this.excerpts[i]) this.excerptUrls.set(i, (u = URL.createObjectURL(this.excerpts[i])));
    return u ?? '';
  }

  /** The conversation as the device keeps it. Only between turns: a turn half done would leave calls unanswered. */
  state(): ConversationState {
    const h = this.adapter ? this.adapter.history() : this.keptHistory;
    // As JSON: only what is sent to the provider, nothing its library may have added.
    if (h && (this.copy?.source !== h || this.copy.length !== h.length)) {
      this.copy = { source: h, length: h.length, json: JSON.parse(JSON.stringify(h)) };
    }
    return {
      model: this.model,
      start: this.start,
      bubbles: $state.snapshot(this.bubbles),
      attachments: [...this.attachments],
      excerpts: [...this.excerpts],
      notes: [...this.notes],
      history: h ? this.copy!.json : null,
      // Kept across a reload: the one way on after an update of the tab's code (version.svelte.ts).
      ...(this.canRetry && this.toResume ? { resumption: this.toResume } : {}),
    };
  }

  /** Takes up a conversation kept on the device; the model gets it back with the next message. */
  restore(e: ConversationState): void {
    this.restart();
    this.model = e.model;
    this.start = e.start;
    this.bubbles = e.bubbles;
    this.attachments = [...e.attachments];
    this.excerpts = [...(e.excerpts ?? [])];
    this.notes = [...e.notes];
    this.keptHistory = e.history;
    this.toResume = e.resumption ?? null;
    this.canRetry = !!e.resumption;
  }

  /** The chosen model and its provider. */
  get choice(): Choice {
    return choice().find((x) => x.key === this.model) ?? choice()[0];
  }

  /** Whether a question of the model's has had its answer: the owner has written since. */
  answered(i: number): boolean {
    return this.bubbles.slice(i + 1).some((b) => b.kind === 'owner');
  }

  /** The owner clicks one of the answers to the question in bubble `i`: it goes as their message. */
  async choose(i: number, j: number): Promise<void> {
    const b = this.bubbles[i];
    const option = b?.kind === 'choice' ? b.options?.[j] : undefined;
    if (this.busy || option === undefined || this.answered(i)) return;
    b.chosen = j;
    await this.send(option);
  }

  /** « Try again », after a reply that failed: the same message again, or the model's turn again where it broke off. */
  async retry(): Promise<void> {
    const r = this.toResume;
    if (this.busy || !r) return;
    if (this.bubbles.at(-1)?.kind === 'error') this.bubbles.pop();
    this.busy = true;
    try {
      await (r === 'continuation' ? this.turn(null, []) : this.turn(r.text, r.images));
    } finally {
      this.busy = false;
    }
  }

  /** The owner's message, with their photos, and the parts of the preview they show. */
  async send(text: string, files: File[] = [], excerpts: Excerpt[] = []): Promise<void> {
    if (this.busy || (!text.trim() && !files.length && !excerpts.length)) return;
    this.busy = true;
    this.checksStarted = 0;
    try {
      const images: Attachment[] = [];
      const numbers: number[] = [];
      for (const f of files) {
        const site = await forSite(f);
        this.attachments.push(site);
        numbers.push(this.attachments.length);
        images.push({ type: 'image/jpeg', base64: await base64(await forModel(f)) });
      }
      const shownOnes: number[] = [];
      for (const e of excerpts) {
        this.excerpts.push(e.image);
        shownOnes.push(this.excerpts.length - 1);
        images.push({ type: 'image/jpeg', base64: await base64(await forModel(e.image)) });
      }
      this.start ||= new Date().toISOString();
      this.bubbles.push({
        kind: 'owner',
        text,
        ...(numbers.length ? { photos: numbers.map((n) => n - 1) } : {}),
        ...(shownOnes.length ? { excerpts: shownOnes } : {}),
      });
      const joined = numbers.length ? `\n\n(${numbers.map((n) => `photo ${n}`).join(', ')} attached)` : '';
      // The parts of the preview come after the photos, in the same order as their images.
      const shown = excerpts.length
        ? `\n\n(${cap(owner().name)} shows, as image${excerpts.length > 1 ? 's' : ''}${numbers.length ? ` after ${owner().his} photos` : ''}, ${excerpts.length > 1 ? 'parts' : 'a part'} of the preview ${owner().he} designated with the mouse; they aren't photos for the site:\n- ${excerpts.map((e) => e.caption).join('\n- ')})`
        : '';
      await this.turn(text + joined + shown, images);
    } catch (e) {
      this.bubbles.push({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      this.busy = false;
    }
  }

  /**
   * A message from the tab itself (the result of the checks) for the model to act on: the owner reads `text`, the model
   * `forModel` when it says more (a log). If the model is busy, it waits for the owner's next message.
   */
  async report(text: string, forModel = text): Promise<void> {
    this.bubbles.push({ kind: 'info', text });
    if (this.busy || !this.adapter) {
      this.notes.push(forModel);
      return;
    }
    this.busy = true;
    try {
      await this.turn(forModel, []);
    } finally {
      this.busy = false;
    }
  }

  /** Something the model should know, told with the owner's next message. */
  note(text: string): void {
    this.notes.push(text);
  }

  stop(): void {
    this.aborter?.abort();
  }

  /** A new conversation; the drafts stay. */
  restart(): void {
    this.stop();
    this.adapter = null;
    this.keptHistory = null;
    this.start = '';
    this.bubbles = [];
    this.attachments = [];
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
    this.excerpts = [];
    for (const u of this.excerptUrls.values()) URL.revokeObjectURL(u);
    this.excerptUrls.clear();
    this.pending = [];
    this.completed = [];
    this.notes = [];
    this.toResume = null;
    this.canRetry = false;
  }

  private async createAdapter(): Promise<Adapter> {
    const { connection, model } = this.choice;
    const o = {
      model: model.id,
      instructions: await instructions(this.workspace),
      tools: definitions(),
      address: `${location.origin}/api/assistant/${connection.id}`,
      complete: !!connection.complete,
      token: this.token,
      history: this.keptHistory ?? undefined,
    };
    this.keptHistory = null;
    // Each format's library loads with the first message to it, not with the tab.
    switch (connection.format) {
      case 'anthropic':
        return (await import('./providers/anthropic')).anthropicAdapter(o);
      case 'openai-responses':
        return (await import('./providers/openai-responses')).responsesAdapter(o);
      case 'openai-chat':
        return (await import('./providers/openai-chat')).chatAdapter(o);
    }
  }

  /**
   * One message to the model, then its replies and tool calls until it has answered. Without a message (null), the
   * model's turn is asked for again over its side as it stands (« Try again »).
   */
  private async turn(text: string | null, images: Attachment[]): Promise<void> {
    const aborter = (this.aborter = new AbortController());
    this.toResume = null;
    this.canRetry = false;
    // Whether the model's side holds the message: a failure before that sends it again, one after asks for the reply.
    let delivered = text === null;
    try {
      if (!this.adapter) {
        const resumption = !!this.keptHistory;
        this.adapter = await this.createAdapter();
        // A conversation started over the drafts of an earlier one knows about them.
        const running = [...this.workspace.drafts.keys()];
        if (running.length && !resumption) this.notes.unshift(`[Drafts already in progress, from an earlier conversation: ${running.join(', ')}. list_changes says where they stand.]`);
      }
      if (text !== null) {
        const notes = this.notes.splice(0);
        this.adapter.user([...notes, text].join('\n\n'), images);
        delivered = true;
      }
      await this.loop(this.adapter, aborter.signal);
    } catch (e) {
      // Stopped by the owner: a note, not an error.
      const stale = chunkMissing(e);
      if (stale) version.stale = true;
      const message = aborter.signal.aborted
        ? words.conversation.stopped
        : stale
          ? words.conversation.newVersion
          : errorMessage(e, this.choice.connection.name);
      this.bubbles.push({ kind: aborter.signal.aborted ? 'info' : 'error', text: message });
      if (!aborter.signal.aborted) {
        this.toResume = delivered ? 'continuation' : { text: text!, images };
        this.canRetry = true;
      }
    } finally {
      // Calls left without results (stopped, failed) are answered, so the history stays valid for the next message;
      // those already run keep their real result (a file written stays written).
      if (this.adapter && (this.pending.length || this.completed.length)) {
        const remaining = this.pending.map((a) => ({ id: a.id, content: 'Not run: the reply was interrupted.', error: true }));
        this.adapter.results([...this.completed, ...remaining]);
      }
      this.pending = [];
      this.completed = [];
      if (this.aborter === aborter) this.aborter = null;
    }
  }

  private async loop(a: Adapter, signal: AbortSignal): Promise<void> {
    // A question with buttons ends the reply: the model isn't asked to go on, which made it ask again, not seeing the
    // buttons. Its tools' results wait for the owner's answer, which goes with them.
    let question = false;
    // Two notes for the developer per reply at most: a model in a loop would fill GitHub with them.
    let notes = 0;
    const context: Context = {
      workspace: this.workspace,
      attachments: this.attachments,
      show: (c) => this.callbacks.show(c),
      propose: (p) => this.callbacks.propose(p),
      search: (r) => this.callbacks.search(r),
      tryOut: (c) => this.callbacks.tryOut(c),
      look: (c, width, selector, state, from) => this.callbacks.look(c, width, selector, state, from),
      audit: (c, width) => this.callbacks.audit(c, width),
      notes: () => this.callbacks.notes(),
      progress: () => this.callbacks.progress(),
      check: async (title) => {
        if (this.checksStarted >= MAX_CHECKS) {
          return { started: false, text: `Three checks already started since ${owner().name}'s last message: tell ${owner().him} where you are; ${owner().he} ${verb(owner(), 'starts', 'start')} them again ${owner().himself} with « ${words.tab.check} ».` };
        }
        const r = await this.callbacks.check(title);
        if (r.started) this.checksStarted++;
        return r;
      },
      note: (title, body) => {
        if (++notes > 2) throw new Error('Two notes per reply at most: put what is left in a single one.');
        return this.callbacks.note(title, `${body}\n\n---\nNoted by the CMS « Assistant » with ${this.choice.model.name}, working with ${owner().name}, on ${new Date().toISOString().slice(0, 10)}.`);
      },
      ask: (text, options) => {
        if (question) return false;
        question = true;
        this.bubbles.push({ kind: 'choice', text, options });
        return true;
      },
    };
    for (let step = 0; step < MAX_STEPS; step++) {
      this.bubbles.push({ kind: 'assistant', text: '' });
      const bubble = this.bubbles[this.bubbles.length - 1];
      let t;
      try {
        t = await a.turn({ onText: (d) => (bubble.text += d), signal });
      } finally {
        if (!bubble.text) this.bubbles.splice(this.bubbles.indexOf(bubble), 1);
      }
      this.pending = [...t.calls];
      if (t.end === 'done') return;
      if (t.end === 'truncated' || t.end === 'refused') {
        this.bubbles.push({
          kind: 'info',
          text: t.end === 'truncated' ? words.conversation.truncated : words.conversation.refused,
        });
        return;
      }
      while (this.pending.length) {
        if (signal.aborted) return;
        const call = this.pending[0];
        const r = await execute(call, context);
        if (r.action) {
          this.bubbles.push({
            kind: 'action',
            text: r.action,
            ...(r.path ? { path: r.path } : {}),
            ...(r.error ? { failure: true } : {}),
            ...(r.series && !r.error ? { series: r.series } : {}),
          });
        }
        this.completed.push({ id: call.id, content: r.content, error: r.error, ...(r.images ? { images: r.images } : {}) });
        this.pending.shift();
      }
      a.results(this.completed);
      this.completed = [];
      if (question) return;
    }
    this.bubbles.push({ kind: 'info', text: words.conversation.manySteps });
  }
}
