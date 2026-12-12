<!-- The « Assistant » tab of the CMS: the conversation on the left, or the past ones kept on this device; on the right,
     the changes under way, their checking and publication, and the preview of the page last changed. It follows the
     CMS's own look (Sveltia's CSS variables), not the site's. -->
<script lang="ts">
  import { untrack } from 'svelte';
  import type { Session } from './session.svelte';
  import type { Change } from './workspace.svelte';
  import type { CheckItem } from './publication.svelte';
  import type { Bubble, Excerpt } from './conversation.svelte';
  import { readableDate, type Archive } from './memory';
  import { CONNECTIONS, choice } from './models';
  import { label } from './tools';
  import { typeOf } from './content';
  import { addressOf } from './preview';
  import RichText from './RichText.svelte';
  import { typography } from './typography';
  import { upToDate, version } from './version.svelte';
  import { splitKey } from './storage';
  import { codeKindOf } from './rules';
  import AssistantPreview from './AssistantPreview.svelte';
  import { inTabLanguage, words } from './i18n';
  import { forgeName } from './forge';
  import { site } from '../site';

  const w = words.tab;

  let { session }: { session: Session } = $props();
  const c = $derived(session.conversation);
  const p = $derived(session.publication);

  /**
   * What the owner is writing, with their photos and the parts of the preview they pointed at: held by the session, so that it is
   * still there when they come back from elsewhere in the CMS, after a reload, or with the browser opened again.
   */
  const m = $derived(session.message);

  /** A newer version online (version.svelte.ts): the work is saved now, then the page loads again. */
  async function reload() {
    if (reloadBlocked) return;
    await session.saveNow();
    location.reload();
  }
  let input = $state<HTMLTextAreaElement>();
  let thread = $state<HTMLDivElement>();
  let stuck = true;
  let confirmCancel = $state(false);

  /**
   * The share of the width the conversation takes, in %, the preview having the rest: moved by the divider between them,
   * as in Sveltia's entry editor (its limits, 30 to 70 %), and kept on this device.
   */
  const SPLIT = { min: 30, max: 70, default: 40 };
  let part = $state(readSplit());
  let panes = $state<HTMLDivElement>();
  let dragged = $state(false);
  function readSplit(): number {
    try {
      const x = Number(localStorage.getItem(splitKey()));
      return x >= SPLIT.min && x <= SPLIT.max ? x : SPLIT.default;
    } catch {
      return SPLIT.default;
    }
  }
  function place(x: number, keep = true) {
    part = Math.round(Math.min(SPLIT.max, Math.max(SPLIT.min, x)) * 10) / 10;
    if (keep)
      try {
        localStorage.setItem(splitKey(), String(part));
      } catch {
        // Private browsing without storage: the width holds until the tab closes.
      }
  }
  function grab(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragged = true;
  }
  function moveTo(e: PointerEvent) {
    if (!dragged || !panes) return;
    const r = panes.getBoundingClientRect();
    place(((e.clientX - r.left) / r.width) * 100, false);
  }
  function release() {
    if (!dragged) return;
    dragged = false;
    place(part);
  }
  /** Sveltia's keys for its dividers: arrows by 1 %, with Shift by 10 %, Home and End to the limits. */
  function keyboardSplit(e: KeyboardEvent) {
    const stepSize = e.shiftKey ? 10 : 1;
    const target = ({ ArrowLeft: part - stepSize, ArrowRight: part + stepSize, Home: SPLIT.min, End: SPLIT.max } as Record<string, number>)[e.key];
    if (target === undefined) return;
    e.preventDefault();
    place(target);
  }

  /**
   * A popover opened by a button (popovertarget) shows under it, its right edge on the button's, within the window: it
   * is placed before it shows, so it never appears elsewhere first.
   */
  function underButton(e: ToggleEvent) {
    const p = e.currentTarget as HTMLElement;
    const b = e.newState === 'open' && document.querySelector(`[popovertarget="${p.id}"]`);
    if (!b) return;
    const r = b.getBoundingClientRect();
    p.style.top = `${r.bottom + 4}px`;
    p.style.right = `${Math.max(8, innerWidth - r.right)}px`;
    p.style.maxWidth = `${Math.min(r.right, innerWidth) - 8}px`;
    p.style.maxHeight = `${innerHeight - r.bottom - 12}px`;
  }
  /** Closes the popover holding an element, after a choice in it. */
  const closeMenu = (e: Event) => ((e.currentTarget as HTMLElement).closest('[popover]') as HTMLElement | null)?.hidePopover();

  /** « Take out » on one change: the change awaiting confirmation, and why the last one couldn't go. */
  let toRemove = $state<string | null>(null);
  let removalRefused = $state('');
  async function removeChange(path: string) {
    toRemove = null;
    removalRefused = (await session.remove(path)) ?? '';
  }

  /** The past conversations: their list, or one of them read again. */
  let archivesOpen = $state(false);
  let read = $state<Archive | null>(null);
  let confirmDelete = $state(false);
  let readUrls = $state<{ photos: string[]; excerpts: string[] }>({ photos: [], excerpts: [] });
  $effect(() => {
    const u = {
      photos: read ? read.attachments.map((p) => URL.createObjectURL(p)) : [],
      excerpts: (read?.excerpts ?? []).map((p) => URL.createObjectURL(p)),
    };
    readUrls = u;
    return () => [...u.photos, ...u.excerpts].forEach((x) => URL.revokeObjectURL(x));
  });
  const modelName = (key: string) => choice().find((x) => x.key === key)?.model.name ?? key;
  function goBack() {
    archivesOpen = false;
    read = null;
    confirmDelete = false;
  }
  async function deleteOpened() {
    if (!read) return;
    await session.deleteConversation(read.id);
    read = null;
    confirmDelete = false;
    archivesOpen = session.archives.length > 0;
  }

  $effect(() => {
    untrack(() => session.begin());
  });

  /** The changes under way. */
  const list = $derived(
    [...session.workspace.drafts].map(([path, b]): Change => ({
      path,
      kind: b.deleted ? 'deleted' : session.workspace.shaOnMain(path) ? 'modified' : 'added',
    })),
  );

  // A draft changed after « Check »: checked again before « Publish ».
  $effect(() => {
    for (const _ of session.workspace.drafts.values());
    untrack(() => p.watchDrafts());
  });

  // The conversation follows the reply as it comes, unless the owner has scrolled up to read.
  $effect(() => {
    void c.bubbles.length;
    void c.bubbles.at(-1)?.text.length;
    void c.busy;
    if (thread && stuck) thread.scrollTop = thread.scrollHeight;
  });
  const onScroll = () => thread && (stuck = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 48);

  const add = (files: Iterable<File>) => session.addPhotos(files);
  /** A part of the preview the owner pointed at: added to their message, which they then write. */
  function show(e: Excerpt) {
    session.addExcerpt(e);
    look('conversation');
    input?.focus();
  }

  /**
   * On a narrow screen (under 1024 px, in the styles), one pane at a time, chosen with a switch above them. A dot on
   * « Preview » tells that the preview changed out of sight: a draft, or the page the Assistant shows.
   */
  let pane = $state<'conversation' | 'preview'>('conversation');
  let previewChanged = $state(false);
  let firstTime = true;
  $effect(() => {
    for (const _ of session.workspace.drafts.values());
    void session.path;
    if (firstTime) firstTime = false;
    else untrack(() => pane !== 'preview' && (previewChanged = true));
  });
  function look(v: typeof pane) {
    pane = v;
    if (v === 'preview') previewChanged = false;
  }
  /** A page clicked in the conversation or the list of changes: the preview shows it, brought forward on a narrow screen. */
  function showPage(path: string, e: Event) {
    session.path = path;
    closeMenu(e);
    look('preview');
  }
  async function send(e?: Event) {
    e?.preventDefault();
    const nothing = () => c.busy || (!m.text.trim() && !m.photos.length && !m.excerpts.length);
    if (nothing()) return;
    // Nothing goes with code no longer online: the message stays here, under the notice to reload.
    if (!(await upToDate()) || nothing()) return;
    const { text, photos, excerpts } = session.takeMessage();
    const t = text.trim() || (photos.length ? words.conversation.aPhoto : words.conversation.aPart);
    stuck = true;
    await c.send(t, photos, excerpts);
  }

  function keyName(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) send(e);
  }

  /** The state of a check, as the owner reads it. */
  const STATES: Record<CheckItem['state'], { text: string; className: string }> = {
    running: { text: words.publication.states.running, className: 'running' },
    passed: { text: words.publication.states.passed, className: 'ok' },
    failed: { text: words.publication.states.failed, className: 'ko' },
    cancelled: { text: words.publication.states.cancelled, className: 'running' },
  };

  /**
   * A line of the checklist: one action, or several in a row that read the same (`times`), or a series of one kind
   * (searches), with what each was about, once.
   */
  type Line = { text: string; path?: string; failure?: boolean; times: number; series?: { template: string; details: string[] } };
  /** Within a reply: a text, a question, or the actions done in a row, as one checklist; `i` is its first bubble. */
  type Part = { type: 'text'; i: number; b: Bubble } | { type: 'actions'; i: number; actions: Line[] };

  /** An action added to the checklist: with the line before it, if it is the same again or of the same series. */
  function addAction(lines: Line[], b: Bubble) {
    const d = lines.at(-1);
    if (d && b.series && d.series?.template === b.series.template) {
      if (!d.series.details.includes(b.series.detail)) d.series.details.push(b.series.detail);
      d.text = d.series.template.replace('{}', d.series.details.join(', '));
    } else if (d && !d.series && !b.series && d.text === b.text && d.path === b.path && !!d.failure === !!b.failure) d.times++;
    else
      lines.push({
        text: b.text,
        times: 1,
        ...(b.path ? { path: b.path } : {}),
        ...(b.failure ? { failure: true } : {}),
        ...(b.series ? { series: { template: b.series.template, details: [b.series.detail] } } : {}),
      });
  }
  /** The conversation as shown: a message of the owner's, a reply of the Assistant's, or a note or failure of the tab's. */
  type Block = { type: 'owner' | 'note' | 'error'; i: number; b: Bubble } | { type: 'reply'; i: number; parts: Part[] };

  /**
   * The bubbles, as the conversation keeps them (conversation.svelte.ts), grouped for reading: what the model says, asks
   * and does between two messages of the owner's, or two notes, is one reply.
   */
  function group(bubbles: Bubble[]): Block[] {
    const blocks: Block[] = [];
    bubbles.forEach((b, i) => {
      if (b.kind === 'owner' || b.kind === 'info' || b.kind === 'error') {
        blocks.push({ type: b.kind === 'info' ? 'note' : b.kind, i, b });
        return;
      }
      let r = blocks.at(-1);
      if (r?.type !== 'reply') blocks.push((r = { type: 'reply', i, parts: [] }));
      const d = r.parts.at(-1);
      if (b.kind !== 'action') r.parts.push({ type: 'text', i, b });
      else if (d?.type === 'actions') addAction(d.actions, b);
      else {
        const actions: Line[] = [];
        addAction(actions, b);
        r.parts.push({ type: 'actions', i, actions });
      }
    });
    return blocks;
  }
  const blocks = $derived(group(c.bubbles));

  const publicationBusy = $derived(['sending', 'checking', 'publishing'].includes(p.step));
  /** Not while a reply comes or GitHub is being written to: that work would be lost. */
  const reloadBlocked = $derived(c.busy || ['sending', 'publishing'].includes(p.step));

  /**
   * The one button that takes the changes online, as Sveltia's « Save »: « Check » first, « Publish » once
   * everything passed; with the reason it waits, when it does.
   */
  const button = $derived.by((): { text: string; enabled: boolean; reason: string; run?: () => void } => {
    const wait = w.busy;
    if (p.step === 'sending' || p.step === 'checking') return { text: w.checkingButton, enabled: false, reason: w.checkingWhy };
    if (p.step === 'publishing') return { text: w.publishing, enabled: false, reason: '' };
    if (p.step === 'ready') return { text: w.publish, enabled: !c.busy, reason: c.busy ? wait : '', run: () => p.publish() };
    if (!list.length) return { text: w.publish, enabled: false, reason: w.nothingWhy };
    return { text: p.sent ? w.checkAgain : w.check, enabled: !c.busy, reason: c.busy ? wait : '', run: () => p.check() };
  });

  /** Where the publication stands, in a few words beside the button; the details are in the « Changes » panel. */
  const status = $derived.by(() => {
    switch (p.step) {
      case 'sending':
      case 'checking':
        return w.statusChecking;
      case 'ready':
        return w.statusReady;
      case 'failed':
        return w.statusFailed;
      case 'publishing':
        return w.publishing;
      case 'published':
        return list.length ? '' : p.online ? w.statusOnline : w.statusPublished;
      default:
        return '';
    }
  });

  /** Whether the publishing controls found Sveltia's title row. */
  let moved = $state(false);
  /**
   * The publishing controls go to the right of Sveltia's title row (« Assistant »), where its entry editor has
   * « Save ». Sveltia's custom pages offer no place there: the row is found in its markup (@sveltia/cms is pinned
   * to an exact version, and the tests look for the controls there). If it isn't, they stay at the top of the tab.
   */
  function toTitleRow(node: HTMLElement) {
    let trials = 0;
    let pending = 0;
    const search = () => {
      const row = [...document.querySelectorAll('[role="toolbar"]')].find((t) => t.querySelector('h2')?.textContent?.trim() === 'Assistant');
      const inner = row?.querySelector(':scope > .inner') ?? row;
      if (inner) {
        inner.append(node);
        moved = true;
      } else if (trials++ < 30) pending = requestAnimationFrame(search);
    };
    search();
    return () => {
      cancelAnimationFrame(pending);
      node.remove();
      moved = false;
    };
  }
</script>

<!--
  The conversation as read: the owner's messages, one block per reply of the Assistant's (its text, its questions, what it
  did as a checklist), the tab's notes. A question's answers are buttons while it waits for one (`choose` gives them
  their action), then the one chosen stays marked.
-->
{#snippet conversation(
  list: Block[],
  photo: (n: number) => string,
  excerpt: (n: number) => string,
  choose: (i: number) => ((j: number) => void) | undefined,
)}
  {#each list as block (block.i)}
    {#if block.type === 'reply'}
      <li class="reply">
        <span class="invisible">{w.assistantSays}</span>
        {#each block.parts as segment (segment.i)}
          {#if segment.type === 'actions'}
            <ul class="steps" aria-label={w.done}>
              {#each segment.actions as a, k (k)}
                <li class:failed={a.failure}>
                  <span class="ic" aria-hidden="true">{a.failure ? 'block' : 'check'}</span>
                  <!-- What it did to a page opens that page; a refusal stays text. -->
                  {#if !a.failure && a.path && typeOf(a.path) && session.workspace.exists(a.path)}
                    {@const path = a.path}
                    <button type="button" class="link" title={w.showPage} onclick={(e) => showPage(path, e)}
                      >{a.text}</button
                    >
                  {:else}
                    <span>{a.text}</span>
                  {/if}
                  {#if a.times > 1}<span class="times" title={w.times(a.times)}>× {a.times}</span>{/if}
                </li>
              {/each}
            </ul>
          {:else if segment.b.text}
            <RichText text={segment.b.text} />
            {#if segment.b.options?.length}
              {@const choice = choose(segment.i)}
              <span class="options" role="group" aria-label={w.answers}>
                {#each segment.b.options as o, j (j)}
                  <button
                    type="button"
                    class="b tertiary"
                    aria-pressed={segment.b.chosen === undefined ? undefined : segment.b.chosen === j}
                    aria-disabled={!choice}
                    onclick={() => choice?.(j)}>{o}</button
                  >
                {/each}
              </span>
            {/if}
          {/if}
        {/each}
      </li>
    {:else if block.type === 'owner'}
      <li class="owner">
        <span class="invisible">{w.youSay}</span>
        {#if block.b.photos?.length || block.b.excerpts?.length}
          <span class="photos">
            {#each block.b.photos ?? [] as n (n)}<img src={photo(n)} alt={w.photo} />{/each}
            {#each block.b.excerpts ?? [] as n (n)}<img class="excerpt" src={excerpt(n)} alt={w.part} />{/each}
          </span>
        {/if}
        <span class="text">{block.b.text}</span>
      </li>
    {:else}
      <li class={block.type}>
        <span class="ic" aria-hidden="true">{block.type === 'note' ? 'info' : 'error'}</span>
        <span class="text">{block.b.text}</span>
      </li>
    {/if}
  {/each}
{/snippet}

<!-- French typography on all the text shown, in a tab speaking French (typography.ts), here and in the controls moved to
     the title row. -->
<div class="tab assistant" {@attach typography}>
  {#if !session.ready}
    <div class="waiting">
      {#if session.error}
        <p class="error" role="alert">{session.error}</p>
        <button type="button" class="b tertiary" onclick={() => session.begin()}>{w.retry}</button>
      {:else}
        <p role="status">{w.loadingSite}</p>
      {/if}
    </div>
  {:else}
  <!-- The publishing controls: moved into Sveltia's title row (toTitleRow), or else shown here, at the top of the tab. -->
  <div class="holder" hidden={moved}>
    <div class="publish assistant" {@attach toTitleRow} {@attach typography}>
      <span class="status" class:ko={p.step === 'failed'} class:ok={p.step === 'ready' || (p.step === 'published' && p.online)} role="status"
        >{status}</span
      >
      <button type="button" class="b ghost open-changes" popovertarget="publication-panel">
        {w.changes}
        {#if list.length}<span class="count">{list.length}</span>{/if}
        <span class="ic" aria-hidden="true">expand_more</span>
      </button>
      <button
        type="button"
        class="b primary"
        disabled={!button.enabled}
        title={button.reason || undefined}
        aria-describedby={button.reason ? 'publication-reason' : undefined}
        onclick={() => button.run?.()}>{button.text}</button
      >
      {#if button.reason}<span id="publication-reason" class="invisible">{button.reason}</span>{/if}

      <div id="publication-panel" class="panel publication" popover role="dialog" aria-labelledby="changes-title" onbeforetoggle={underButton}>
        <h3 id="changes-title">{w.changesTitle}</h3>
        {#if !list.length}
          <p class="subtle">{w.none}</p>
          <!-- What « Cancel the changes » last took away, until other changes are made. -->
          {#if session.cancellation && !publicationBusy}
            {@const a = session.cancellation}
            <div class="cancelled">
              <p>
                {w.cancelledOn(readableDate(a.when))}
                {a.drafts.map(([path]) => label(path)).join(', ')}.
              </p>
              <button
                type="button"
                class="b tertiary"
                aria-disabled={c.busy}
                title={c.busy ? w.whenDone : undefined}
                onclick={() => !c.busy && session.reinstate()}>{w.reinstate}</button
              >
            </div>
          {/if}
        {:else}
          <ul class="changes">
            {#each list as m (m.path)}
              <li>
                {#if typeOf(m.path) && m.kind !== 'deleted'}
                  <button type="button" class="link" aria-current={session.path === m.path} onclick={(e) => showPage(m.path, e)}>
                    {label(m.path)}
                  </button>
                {:else}
                  <span>{label(m.path)}</span>
                {/if}
                <span class="state">
                  <span class="subtle">{words.kinds[m.kind]}</span>
                  {#if !c.busy && !publicationBusy}
                    {#if toRemove === m.path}
                      <button type="button" class="b tertiary danger small" onclick={() => removeChange(m.path)}>{w.confirmTakeOut}</button>
                      <button type="button" class="b tertiary small" onclick={() => (toRemove = null)}>{w.keep}</button>
                    {:else}
                      <button
                        type="button"
                        class="link"
                        aria-label={w.takeOutOne(label(m.path))}
                        onclick={() => {
                          toRemove = m.path;
                          removalRefused = '';
                        }}>{w.takeOut}</button
                      >
                    {/if}
                  {/if}
                </span>
              </li>
            {/each}
          </ul>
          {#if removalRefused}
            <p class="message" role="status">{removalRefused}</p>
          {/if}
          {#if list.some((m) => codeKindOf(m.path))}
            <p class="subtle">{w.layout}</p>
          {/if}
        {/if}

        {#if p.proposal}
          <div class="proposal">
            <h4>{w.whatChanges}</h4>
            <p class="text">{p.proposal.summary}</p>
          </div>
        {/if}
        {#if p.message}
          <p class="message" role="status">{p.message}</p>
        {:else if list.length && p.step === 'draft'}
          <p class="subtle">{w.checkHow}</p>
        {/if}
        {#if p.step === 'sending' || p.step === 'checking'}
          <p class="subtle">{w.goOn}</p>
        {/if}
        {#if p.checks.length}
          <ul class="checks">
            {#each p.checks as v (v.id)}
              {@const e = STATES[v.state]}
              <li><span>{v.name}</span> <span class={e.className}>{e.text}</span></li>
            {/each}
          </ul>
        {/if}

        <div class="buttons">
          {#if p.preview}
            <a href={p.preview} target="_blank" rel="noopener">{w.testSite}</a>
          {/if}
          {#if p.step === 'published' && p.online}
            <a href={addressOf(session.path)} target="_blank" rel="noopener">{w.online}</a>
          {/if}
          {#if list.length && !publicationBusy}
            {#if confirmCancel}
              <button
                type="button"
                class="b tertiary danger"
                onclick={() => {
                  confirmCancel = false;
                  p.cancel();
                }}>{w.confirmCancel}</button
              >
              <button type="button" class="b tertiary" onclick={() => (confirmCancel = false)}>{w.keep}</button>
            {:else}
              <button type="button" class="link" onclick={() => (confirmCancel = true)}>{w.cancel}</button>
            {/if}
          {/if}
        </div>
        {#if p.link}
          <p class="subtle"><a href={p.link} target="_blank" rel="noopener">{w.details(forgeName())}</a></p>
        {/if}
      </div>
    </div>
  </div>

  <!-- On a narrow screen, the panes come one at a time (styles): this switch chooses. -->
  <div class="pane-switch" role="group" aria-label={w.pane}>
    <button type="button" class="b tertiary" aria-pressed={pane === 'conversation'} aria-controls="conversation-pane" onclick={() => look('conversation')}
      >{w.conversation}</button
    >
    <button
      type="button"
      class="b tertiary"
      aria-pressed={pane === 'preview'}
      aria-controls="preview-pane"
      aria-label={previewChanged ? w.previewUpdated : undefined}
      onclick={() => look('preview')}
    >
      {w.preview}
      {#if previewChanged}<span class="dot"></span>{/if}
    </button>
  </div>

  <!-- Two panes, as in Sveltia's entry editor: the conversation, a divider to move, the preview. -->
  <div class="panes" class:dragged data-pane={pane} bind:this={panes}>
    <section class="pane conversation" id="conversation-pane" aria-label={w.conversationPane} style:flex-basis="{part}%">
      <header class="pane-head">
        {#if archivesOpen || read}
          <button type="button" class="b ghost icon-only" onclick={goBack} aria-label={w.back} title={w.back}>
            <span class="ic" aria-hidden="true">arrow_back</span>
          </button>
          <h3>{read ? w.conversationOf(readableDate(read.start)) : w.past}</h3>
          <span class="spacer"></span>
          {#if read}
            <button type="button" class="b tertiary" onclick={() => ((read = null), (confirmDelete = false))}>{w.all}</button>
          {/if}
        {:else}
          <h3>{w.conversation}</h3>
          <span class="current-model" title={w.modelOf}>{modelName(c.model)}</span>
          <span class="spacer"></span>
          {#if c.bubbles.length}
            <button
              type="button"
              class="b ghost icon-only"
              onclick={() => session.newConversation()}
              disabled={c.busy}
              aria-label={w.new}
              title={w.new}><span class="ic" aria-hidden="true">edit_square</span></button
            >
          {/if}
          <button type="button" class="b ghost icon-only" popovertarget="conversation-menu" aria-label={w.options} title={w.options}>
            <span class="ic" aria-hidden="true">more_vert</span>
          </button>
          <div id="conversation-menu" class="panel menu" popover onbeforetoggle={underButton}>
            {#if session.archives.length}
              <button
                type="button"
                class="b ghost item"
                onclick={(e) => {
                  closeMenu(e);
                  archivesOpen = true;
                }}><span class="ic" aria-hidden="true">history</span>{w.past}</button
              >
            {/if}
            <label class="field">
              <span>{w.model}</span>
              <!-- Only the providers whose key is set on the relay (models.ts). -->
              <select bind:value={c.model} disabled={c.started || c.busy} aria-describedby={c.started ? 'fixed-model' : undefined}>
                {#each CONNECTIONS.filter((x) => session.providers?.[x.id]) as connection (connection.id)}
                  <optgroup label={connection.name}>
                    {#each connection.models as m (m.id)}
                      <option value="{connection.id}/{m.id}">{m.name}{inTabLanguage(m.detail) ? ` · ${inTabLanguage(m.detail)}` : ''}</option>
                    {/each}
                  </optgroup>
                {/each}
              </select>
            </label>
            {#if c.started}
              <p class="subtle" id="fixed-model">{w.modelFixed}</p>
            {/if}
          </div>
        {/if}
      </header>
      {#if session.warning}
        <p class="subtle" role="note">{session.warning}</p>
      {/if}

      {#if read}
        <ol class="thread" aria-label={w.conversationOf(readableDate(read.start))}>
          <li class="intro">
            <p>{w.reread(readableDate(read.start), modelName(read.model))}</p>
            {#if confirmDelete}
              <button type="button" class="b tertiary danger" onclick={deleteOpened}>{w.confirmDelete}</button>
              <button type="button" class="b tertiary" onclick={() => (confirmDelete = false)}>{w.keep}</button>
            {:else}
              <button type="button" class="link" onclick={() => (confirmDelete = true)}>{w.delete}</button>
            {/if}
          </li>
          {@render conversation(
            group(read.bubbles),
            (n) => readUrls.photos[n] ?? '',
            (n) => readUrls.excerpts[n] ?? '',
            () => undefined,
          )}
        </ol>
      {:else if archivesOpen}
        <ul class="thread archives" aria-label={w.past}>
          <li class="intro"><p>{w.pastIntro}</p></li>
          {#each session.archives as a (a.id)}
            <li>
              <button type="button" class="archive" onclick={() => (read = a)}>
                <span class="title">{a.title}</span>
                <span class="subtle">{readableDate(a.start)} · {modelName(a.model)}</span>
              </button>
            </li>
          {/each}
        </ul>
      {:else}
      <div class="scroll" bind:this={thread} onscroll={onScroll}>
        <!-- Busy while a reply comes: screen readers read it whole, not word by word. -->
        <div role="log" aria-label={w.messages} aria-busy={c.busy}>
          <ol class="thread">
            {#if !c.bubbles.length}
              <li class="intro">
                {#if site().suggestions?.length}
                  <p>{w.askFor}</p>
                  <ul>
                    {#each site().suggestions ?? [] as x (x)}<li>{x}</li>{/each}
                  </ul>
                {:else}
                  <p>{w.ask}</p>
                {/if}
                <p>{w.promise}</p>
              </li>
            {/if}
            {@render conversation(
              blocks,
              (n) => c.photoUrl(n),
              (n) => c.excerptUrl(n),
              (i) =>
                !c.busy && !c.answered(i)
                  ? async (j) => {
                      if (!(await upToDate())) return;
                      stuck = true;
                      c.choose(i, j);
                    }
                  : undefined,
            )}
            {#if c.canRetry && !c.busy}
              <li class="retry">
                <button
                  type="button"
                  class="b tertiary"
                  onclick={async () => {
                    if (!(await upToDate())) return;
                    stuck = true;
                    c.retry();
                  }}><span class="ic" aria-hidden="true">refresh</span>{w.retry}</button
                >
              </li>
            {/if}
          </ol>
        </div>
        {#if c.busy}
          <p class="working" role="status"><span class="ic spinning" aria-hidden="true">progress_activity</span>{w.working}</p>
        {/if}
      </div>
      {/if}

      {#if version.stale}
        <!-- The page's code is no longer online (version.svelte.ts): nothing more is sent until it is reloaded. -->
        <div class="stale" role="alert" hidden={archivesOpen || !!read}>
          <p>{w.stale}</p>
          <button
            type="button"
            class="b primary"
            aria-disabled={reloadBlocked}
            title={reloadBlocked ? w.whenDone : undefined}
            onclick={reload}>{w.reload}</button
          >
        </div>
      {/if}
      <form
        class="composer"
        hidden={archivesOpen || !!read}
        onsubmit={send}
        ondragover={(e) => e.preventDefault()}
        ondrop={(e) => {
          e.preventDefault();
          add(e.dataTransfer?.files ?? []);
        }}
      >
        {#if m.photos.length || m.excerpts.length}
          <ul class="attachments" aria-label={w.toSend}>
            {#each m.photos as x, i (x.url)}
              <li>
                <img src={x.url} alt={x.file.name} />
                <button type="button" class="b tertiary icon-only" onclick={() => session.removePhoto(i)} aria-label={w.removeFile(x.file.name)}
                  ><span class="ic" aria-hidden="true">close</span></button
                >
              </li>
            {/each}
            {#each m.excerpts as x, i (x.url)}
              <li>
                <img class="excerpt" src={x.url} alt={w.part} />
                <button type="button" class="b tertiary icon-only" onclick={() => session.removeExcerpt(i)} aria-label={w.removePart(i + 1)}
                  ><span class="ic" aria-hidden="true">close</span></button
                >
              </li>
            {/each}
          </ul>
        {/if}
        <textarea
          bind:this={input}
          bind:value={session.message.text}
          rows="3"
          placeholder={w.placeholder}
          aria-label={w.message}
          aria-describedby="composer-hint"
          onkeydown={keyName}
          onpaste={(e) => add(e.clipboardData?.files ?? [])}
        ></textarea>
        <div class="actions">
          <label class="b tertiary attach">
            <span class="ic" aria-hidden="true">add_photo_alternate</span>{w.attach}
            <input
              type="file"
              accept="image/*"
              multiple
              onchange={(e) => {
                add(e.currentTarget.files ?? []);
                e.currentTarget.value = '';
              }}
            />
          </label>
          <!-- Shown where there is a keyboard and a mouse; on a touch screen the key does what it does there. -->
          <span class="hint" id="composer-hint">{w.keys}</span>
          {#if c.busy}
            <button type="button" class="b tertiary" onclick={() => c.stop()}><span class="ic" aria-hidden="true">stop</span>{w.stop}</button>
          {:else}
            <button type="submit" class="b primary" disabled={version.stale || (!m.text.trim() && !m.photos.length && !m.excerpts.length)}>{w.send}</button>
          {/if}
        </div>
      </form>
    </section>

    <!-- Sveltia's divider (role, keys, look), between the two panes: a separator that moves is a widget, focused
         and dragged (WAI-ARIA « separator »), which Svelte's checks take for a plain element. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="divider"
      class:active={dragged}
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      aria-label={w.divider}
      aria-controls="conversation-pane"
      aria-valuenow={Math.round(part)}
      aria-valuemin={SPLIT.min}
      aria-valuemax={SPLIT.max}
      title={w.dividerHint}
      onpointerdown={grab}
      onpointermove={moveTo}
      onpointerup={release}
      onpointercancel={release}
      onkeydown={keyboardSplit}
      ondblclick={() => place(SPLIT.default)}
    >
      <span class="handle"></span>
    </div>

    <!-- The preview is a region of its own (AssistantPreview.svelte). -->
    <div class="pane side" id="preview-pane">
      <AssistantPreview
        workspace={session.workspace}
        workshop={session.workshop}
        path={session.path}
        navigate={(f) => (session.path = f)}
        {show}
      />
    </div>
  </div>
  {/if}
</div>

<style>
  .tab {
    box-sizing: border-box;
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    font-size: var(--sui-font-size-default);
    color: var(--sui-primary-foreground-color);
  }
  .waiting {
    padding: 16px;
  }

  /* The two panes and their divider, as in Sveltia's entry editor. */
  .panes {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .pane {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .conversation {
    flex-grow: 0;
    flex-shrink: 0;
  }
  .side {
    flex: 1 1 0;
  }
  /* While the divider moves: the preview's frame would take the pointer, and the text would get selected. */
  .panes.dragged {
    cursor: col-resize;
    user-select: none;
  }
  .panes.dragged :global(iframe) {
    pointer-events: none;
  }
  .divider {
    position: relative;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 4px;
    border-inline: 1px solid var(--sui-secondary-border-color);
    background-color: var(--sui-secondary-background-color);
    cursor: col-resize;
    touch-action: none;
    transition: background-color 0.2s;
  }
  /* A grip wider than the line, as Sveltia's. */
  .divider::before {
    content: '';
    position: absolute;
    inset: 0 -10px;
    z-index: 1;
  }
  .divider:hover,
  .divider:focus-visible,
  .divider.active {
    z-index: 1;
    outline: none;
    background-color: var(--sui-primary-accent-color-translucent-light);
  }
  .handle {
    width: 2px;
    height: 40px;
    border-radius: 1px;
    background-color: hsl(var(--sui-border-color-1-hsl));
    transition: background-color 0.2s;
  }
  .divider:hover .handle,
  .divider:focus-visible .handle,
  .divider.active .handle {
    background-color: var(--sui-primary-accent-color);
  }

  /* A pane's header, as Sveltia's (« Edit », « Preview »): 48 px, its title at 15 px. */
  .pane-head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    height: 48px;
    padding: 0 8px 0 16px;
  }
  .pane-head h3 {
    margin: 0;
    font-size: var(--sui-font-size-default);
    font-weight: 600;
    white-space: nowrap;
  }
  .pane-head .b.icon-only:first-child {
    margin-left: -8px;
  }
  .current-model {
    min-width: 0;
    margin-left: 8px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--sui-secondary-foreground-color);
    font-size: var(--sui-font-size-small);
  }
  .spacer {
    flex: 1;
  }

  /* Sveltia's buttons: 32 px high; tertiary (bordered), ghost (bare until hovered), primary; icons from its symbols. */
  .assistant :global(.b) {
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: var(--sui-button-medium-height);
    padding: 0 12px;
    border: 1px solid transparent;
    border-radius: var(--sui-button-medium-border-radius);
    background: transparent;
    color: var(--sui-control-foreground-color);
    font: inherit;
    white-space: nowrap;
    cursor: pointer;
  }
  .assistant :global(.b.tertiary) {
    border-color: var(--sui-button-border-color);
    background: var(--sui-button-background-color);
  }
  .assistant :global(.b:hover:not(:disabled, [aria-disabled='true'])) {
    background: var(--sui-hover-background-color);
    color: var(--sui-highlight-foreground-color);
  }
  .assistant :global(.b:active:not(:disabled, [aria-disabled='true'])) {
    background: var(--sui-active-background-color);
  }
  .assistant :global(.b[aria-pressed='true']) {
    background: var(--sui-selected-background-color);
    color: var(--sui-highlight-foreground-color);
  }
  /* As Sveltia's disabled buttons: greyed out, its « Save » with nothing to save included. */
  /* aria-disabled: a button that keeps the focus, an answer just clicked among them. */
  .assistant :global(.b:disabled),
  .assistant :global(.b[aria-disabled='true']) {
    cursor: default;
    filter: grayscale(1) opacity(var(--sui-disabled-opacity));
  }
  .assistant :global(.b.primary) {
    border-color: var(--sui-primary-accent-color);
    background: var(--sui-primary-accent-color);
    color: var(--sui-primary-accent-color-inverted);
  }
  .assistant :global(.b.primary:hover:not(:disabled)) {
    background: var(--sui-primary-accent-color-light);
    color: var(--sui-primary-accent-color-inverted);
  }
  .assistant :global(.b.primary:active:not(:disabled)) {
    background: var(--sui-primary-accent-color-dark);
  }
  /* As Sveltia's « danger » buttons, on its error background: what can't be undone. */
  .assistant :global(.b.danger) {
    border-color: var(--sui-error-border-color);
    background: var(--sui-error-background-color);
    color: var(--sui-error-foreground-color);
  }
  .assistant :global(.b.small) {
    height: var(--sui-button-small-height);
    padding: 0 8px;
    border-radius: var(--sui-button-small-border-radius);
    font-size: var(--sui-font-size-small);
  }
  .assistant :global(.b.icon-only) {
    width: var(--sui-button-medium-height);
    padding: 0;
  }
  .assistant :global(.ic) {
    font-family: 'Material Symbols Outlined';
    font-size: 20px;
    font-weight: normal;
    font-style: normal;
    font-variation-settings:
      'FILL' 0,
      'wght' 300,
      'GRAD' 0,
      'opsz' 20;
    line-height: 1;
    letter-spacing: normal;
    text-transform: none;
    white-space: nowrap;
    direction: ltr;
    font-feature-settings: 'liga';
    -webkit-font-smoothing: antialiased;
    user-select: none;
  }

  /* A menu or panel opened from a button: on top of the CMS, under its button (underButton). */
  .panel {
    position: fixed;
    inset: auto;
    box-sizing: border-box;
    margin: 0;
    padding: 8px;
    overflow: auto;
    border: 1px solid var(--sui-secondary-border-color);
    border-radius: var(--sui-control-medium-border-radius);
    background: var(--sui-listbox-background-color, var(--sui-primary-background-color));
    color: var(--sui-primary-foreground-color);
    font-size: var(--sui-font-size-default);
    box-shadow: 0 8px 16px hsl(var(--sui-shadow-color) / 16%);
  }
  .menu {
    width: 320px;
  }

  /* The publishing controls, in Sveltia's title row (or at the top of the tab): a few words, the panel, the button. */
  .holder {
    flex: none;
    display: flex;
    justify-content: flex-end;
    padding: 8px 16px;
  }
  .holder[hidden] {
    display: none;
  }
  .publish {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    margin-inline-start: 8px;
    font-size: var(--sui-font-size-default);
    font-weight: normal;
    color: var(--sui-primary-foreground-color);
  }
  .status {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--sui-font-size-small);
    color: var(--sui-secondary-foreground-color);
  }
  /* Always there, so that screen readers announce its changes; empty, it takes back the gap it adds. */
  .status:empty {
    margin-inline-end: -8px;
  }
  /* On a phone the row has no room for it: still read aloud, and the panel says the same. */
  @media (max-width: 640px) {
    .status {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  }
  .status.ok {
    color: var(--sui-success-foreground-color);
  }
  .status.ko {
    color: var(--sui-error-foreground-color);
  }
  .count {
    box-sizing: border-box;
    min-width: 20px;
    height: 20px;
    padding: 0 6px;
    border-radius: 10px;
    background: var(--sui-selected-background-color);
    font-size: var(--sui-font-size-small);
    line-height: 20px;
    text-align: center;
  }
  .invisible {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .publication {
    width: 400px;
    padding: 16px;
  }
  /* Headings of their own level: Sveltia styles every h2 of its title row, where the panel lives. */
  .publication h3 {
    margin: 0 0 8px;
    font-size: var(--sui-font-size-default);
    font-weight: 600;
  }
  .publication h4 {
    margin: 0 0 4px;
    font-size: var(--sui-font-size-small);
    font-weight: 600;
    color: var(--sui-secondary-foreground-color);
  }
  .menu .b.item {
    justify-content: flex-start;
    width: 100%;
    padding: 0 8px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px;
  }
  .field span {
    font-size: var(--sui-font-size-small);
    font-weight: 600;
    color: var(--sui-secondary-foreground-color);
  }
  .menu .subtle {
    margin: 0;
    padding: 0 8px 4px;
  }
  p {
    margin: 0 0 8px;
  }
  button,
  select,
  textarea {
    font: inherit;
    color: var(--sui-control-foreground-color);
  }
  button.link {
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
    color: var(--sui-primary-accent-color);
    text-decoration: underline;
    text-align: left;
  }
  button.link[aria-current='true'] {
    font-weight: 600;
  }
  :focus-visible {
    outline: var(--sui-focus-ring-width) solid var(--sui-focus-ring-color);
    outline-offset: 1px;
  }
  .subtle {
    color: var(--sui-secondary-foreground-color);
    font-size: var(--sui-font-size-small);
  }
  .error {
    color: var(--sui-error-foreground-color);
  }

  select {
    box-sizing: border-box;
    min-width: 0;
    height: var(--sui-textbox-height);
    padding: 0 8px;
    border: 1px solid var(--sui-textbox-border-color);
    border-radius: var(--sui-textbox-border-radius);
    background: var(--sui-textbox-background-color);
  }

  .thread {
    /* The CMS turns text selection off in its interface: the conversation can be selected and copied. */
    -webkit-user-select: text;
    user-select: text;
    flex: 1;
    min-height: 120px;
    overflow-y: auto;
    margin: 0;
    padding: 8px 16px 16px;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  /* The live conversation scrolls in a box of its own, around its log and the working line. */
  .scroll {
    -webkit-user-select: text;
    user-select: text;
    flex: 1;
    min-height: 120px;
    overflow-y: auto;
    padding: 8px 16px 16px;
  }
  .scroll .thread {
    overflow: visible;
    min-height: 0;
    padding: 0;
  }
  .scroll .working {
    margin: 10px 0 0;
  }
  .warning {
    margin: 0;
    padding: 0 16px 8px;
  }
  .intro {
    color: var(--sui-secondary-foreground-color);
  }
  .intro ul {
    margin: 0 0 8px;
    padding-left: 20px;
  }
  .archives li {
    list-style: none;
  }
  /* A past conversation: a row of the list, as an entry in Sveltia's collections. */
  .archive {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    width: 100%;
    padding: 8px 12px;
    border: 0;
    border-radius: var(--sui-control-medium-border-radius);
    background: none;
    text-align: left;
    cursor: pointer;
  }
  .archive:hover {
    background: var(--sui-hover-background-color);
  }
  .archive .title {
    font-weight: 500;
  }
  .thread > li {
    overflow-wrap: anywhere;
    line-height: 1.5;
  }
  /* The message's own line breaks, not the template's. */
  .text {
    display: block;
    margin: 0;
    white-space: pre-wrap;
  }
  /* The owner's messages to the right, set off; the replies read as plain text across the pane. */
  .owner {
    align-self: flex-end;
    max-width: 75%;
    padding: 8px 12px;
    border-radius: var(--sui-control-medium-border-radius);
    background: var(--sui-selected-background-color);
  }
  .reply {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .steps {
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--sui-font-size-small);
    color: var(--sui-secondary-foreground-color);
  }
  .steps li {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    padding: 1px 0;
  }
  /* The lines that start with an icon: their line height as a length, which the icon inherits as it is (a plain number
     would be multiplied by the icon's larger size), so that the icon stands one line of text high, on its middle. */
  .steps li,
  .thread > .note,
  .thread > .error,
  .working {
    line-height: 1.5em;
  }
  .assistant .steps .ic,
  .assistant .note .ic,
  .assistant .thread > .error .ic,
  .assistant .working .ic {
    flex: none;
    font-size: 16px;
    line-height: inherit;
  }
  .steps .ic {
    color: var(--sui-success-foreground-color);
  }
  /* « × 4 »: the same action again, folded into its line. */
  .steps .times {
    flex: none;
    font-variant-numeric: tabular-nums;
  }
  /* Refused by the site's rules: the model is told, and tries otherwise. Not an error of the owner's to deal with. */
  .steps .failed .ic {
    color: var(--sui-warning-foreground-color);
  }
  .steps button.link {
    color: inherit;
    text-decoration-style: dotted;
    text-underline-offset: 3px;
  }
  .steps button.link:hover {
    color: var(--sui-primary-accent-color);
    text-decoration-style: solid;
  }
  .options {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  /* The answer chosen stays readable once the others are off. */
  .assistant .options .b[aria-pressed='true'] {
    filter: none;
    font-weight: 600;
  }
  .note,
  .working {
    display: flex;
    gap: 6px;
    font-size: var(--sui-font-size-small);
    color: var(--sui-secondary-foreground-color);
  }
  .retry {
    align-self: flex-start;
  }
  .thread > .error {
    display: flex;
    gap: 8px;
    padding: 8px 12px;
    border: 1px solid var(--sui-error-border-color);
    border-radius: var(--sui-control-medium-border-radius);
    background: var(--sui-error-background-color);
  }
  .spinning {
    animation: spin 1.2s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(1turn);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spinning {
      animation: none;
    }
  }
  .photos {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 6px;
  }
  .photos img {
    height: 96px;
    border-radius: var(--sui-control-medium-border-radius);
  }
  /* A part of the page, often wide and short (a title): narrower, whole, and framed, so a white strip doesn't melt into
     the bubble. */
  .photos img.excerpt,
  .attachments img.excerpt {
    max-width: min(100%, 320px);
    object-fit: contain;
    border: 1px solid var(--sui-secondary-border-color);
    background: var(--sui-primary-background-color);
  }
  .attachments img.excerpt {
    max-width: 200px;
  }

  /* The notice to reload, above the message box: Sveltia's colours for a warning. */
  .stale {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 12px 16px;
    border-top: 1px solid var(--sui-warning-border-color);
    background: var(--sui-warning-background-color);
    color: var(--sui-warning-foreground-color);
  }
  .stale[hidden] {
    display: none;
  }
  .stale p {
    flex: 1 1 240px;
    margin: 0;
  }
  .composer {
    container: saisie / inline-size;
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 16px 16px;
    border-top: 1px solid var(--sui-secondary-border-color);
  }
  .composer[hidden] {
    display: none;
  }
  textarea {
    box-sizing: border-box;
    width: 100%;
    resize: vertical;
    padding: 8px 10px;
    border: 1px solid var(--sui-textbox-border-color);
    border-radius: var(--sui-textbox-border-radius);
    background: var(--sui-textbox-background-color);
    color: var(--sui-textbox-foreground-color);
  }
  .actions {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .attach input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
  .attach:focus-within {
    outline: var(--sui-focus-ring-width) solid var(--sui-focus-ring-color);
  }
  .attachments {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .attachments li {
    position: relative;
  }
  .attachments img {
    display: block;
    height: 64px;
    border-radius: var(--sui-control-medium-border-radius);
  }
  /* Big enough for a finger, over the picture's corner. */
  .assistant .attachments .b {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 28px;
    height: 28px;
  }
  .hint {
    flex: 1;
    align-self: center;
    overflow: hidden;
    font-size: var(--sui-font-size-small);
    color: var(--sui-secondary-foreground-color);
    text-align: end;
    white-space: nowrap;
  }
  /* Only where there is a keyboard and a mouse, and room for it on one line. */
  @media not (pointer: fine) {
    .hint {
      display: none;
    }
  }
  @container saisie (width < 500px) {
    .hint {
      visibility: hidden;
    }
  }
  .actions .b.primary {
    flex: none;
  }

  .changes,
  .checks {
    margin: 0 0 8px;
    padding: 0;
    list-style: none;
  }
  .changes li,
  .checks li {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 2px 0;
  }
  .changes .state {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: baseline;
    gap: 8px;
  }
  .checks .ok {
    font-weight: 600;
  }
  .checks .ko {
    font-weight: 600;
    color: var(--sui-error-foreground-color);
  }
  .checks .running {
    color: var(--sui-secondary-foreground-color);
  }
  .proposal {
    margin-bottom: 8px;
    padding: 8px 12px;
    border-radius: var(--sui-control-medium-border-radius);
    background: var(--sui-secondary-background-color);
  }
  .proposal p:last-child {
    margin: 0;
  }
  .message {
    font-weight: 500;
  }
  /* What « Cancel the changes » took away, and the way back: as the proposal's box. */
  .cancelled {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    margin-bottom: 8px;
    padding: 8px 12px;
    border-radius: var(--sui-control-medium-border-radius);
    background: var(--sui-secondary-background-color);
  }
  .cancelled p {
    margin: 0;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    margin-bottom: 4px;
  }
  .buttons a {
    color: var(--sui-primary-accent-color);
  }

  .pane-switch {
    display: none;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--sui-primary-accent-color);
  }
  /* Too narrow for two panes side by side: one at a time, the whole width, and the switch above them. */
  @media (max-width: 1023px) {
    .pane-switch {
      flex: none;
      display: flex;
      gap: 8px;
      padding: 8px 16px;
      border-bottom: 1px solid var(--sui-secondary-border-color);
    }
    .pane-switch .b {
      flex: 1;
    }
    .conversation {
      flex: 1 1 0;
      flex-basis: 0 !important;
    }
    .divider,
    .panes[data-pane='preview'] .conversation,
    .panes[data-pane='conversation'] .side {
      display: none;
    }
  }
</style>
