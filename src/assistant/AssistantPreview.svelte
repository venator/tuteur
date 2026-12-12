<!-- The preview of the Assistant tab: the page of the file last changed, as the site will show it with the drafts, the
     model's changes to the code and styles included. It is drawn in a sandboxed frame of its own (frame/), which keeps
     the site's code and styles out of the CMS, and the CMS and its GitHub token out of reach of that code. Shown at a
     computer's width scaled down to the pane, or at a phone's. It keeps its scroll position while the drafts change, and
     goes back to the top for another page. A pane wider than the computer's width shows the page at the pane's, as a
     large screen does. Its links lead to the site's other pages, in the preview too; the menu above
     it lists them all. « Montrer une partie » lets the owner point at a part of the page, by a click or a frame drawn around
     it: its picture goes with his next message (frame/capture.ts). -->
<script lang="ts">
  import type { Workspace } from './workspace.svelte';
  import { collectionsOf, fileOf, pageOf, sitePages, photosOf, viewOf, type SitePage } from './preview';
  import type { Workshop } from './frame/workshop';
  import { frameAddress, SANDBOX, Frame } from './frame/frame';
  import type { Designation } from './frame/messages';
  import type { Excerpt } from './conversation.svelte';
  import { words } from './i18n';
  import { mainLanguage, site } from '../site';

  const w = words.preview;

  let {
    workspace,
    workshop,
    path,
    navigate,
    show,
  }: {
    workspace: Workspace;
    workshop: Workshop;
    path: string;
    navigate: (path: string) => void;
    /** A part of the page the owner designated, for their next message. */
    show: (e: Excerpt) => void;
  } = $props();

  const WIDTHS = { computer: 1280, phone: 390 } as const;
  // On a phone, the page as a phone shows it: the computer's, scaled down to the screen, would be too small to read.
  let device = $state<keyof typeof WIDTHS>(matchMedia('(max-width: 640px)').matches ? 'phone' : 'computer');
  let element = $state<HTMLIFrameElement>();
  let zoneWidth = $state(0);
  let zoneHeight = $state(0);
  let frame = $state<Frame | null>(null);
  let loading = $state(true);

  // A computer's width is 1280 pixels at least, scaled down to a narrower pane; a wider pane shows the page at its own
  // width, as a large screen would, rather than leaving an empty band beside it.
  const width = $derived(device === 'computer' ? Math.max(WIDTHS.computer, Math.floor(zoneWidth)) : WIDTHS.phone);
  const scale = $derived(zoneWidth ? Math.min(1, zoneWidth / width) : 1);

  $effect(() => {
    if (!element) return;
    const c = new Frame(element);
    c.onLink = follow;
    c.onDesignated = designated;
    frame = c;
    return () => c.close();
  });

  /** The site's pages for the menu, the entries of the drafts included. */
  let pages = $state<SitePage[]>([]);
  // The menu, in the order of the site's: a collection's entries in a group of their own (the classes after « Our classes »).
  const groups = $derived(
    pages
      .filter((x) => x.lang === mainLanguage())
      .reduce<{ label: string; pages: SitePage[] }[]>((l, x) => {
        const last = l.at(-1);
        if (x.group && last?.label === x.group) last.pages.push(x);
        else l.push({ label: x.group ?? '', pages: [x] });
        return l;
      }, []),
  );
  // Each other language's site in one group of its own, in the same order.
  const others = $derived(
    site()
      .languages.slice(1)
      .map((lang) => ({ lang, pages: pages.filter((x) => x.lang === lang) }))
      .filter((g) => g.pages.length),
  );
  $effect(() => {
    for (const _ of workspace.drafts.values());
    let stale = false;
    sitePages(workspace).then((p) => !stale && (pages = p));
    return () => {
      stale = true;
    };
  });

  /** Whether the owner is pointing at a part of the page; what went wrong with the last one. */
  let designation = $state(false);
  let designationRefused = $state('');

  function designate(enabled: boolean) {
    designation = enabled;
    designationRefused = '';
    frame?.designate(enabled);
    // The keys go to the page, Escape included.
    if (enabled) element?.focus();
  }

  /** The part the owner designated, named for the model: the page, the screen, then what the frame says of it. */
  function designated(d: Designation | string | null) {
    designation = false;
    // The reason, technical, is in the frame's console.
    if (typeof d === 'string') designationRefused = w.pictureFailed;
    if (!d || typeof d === 'string') return;
    const page = pages.find((p) => p.path === pageOf(path));
    const noun = page?.entry && (site().content.collections[page.entry]?.noun ?? page.entry);
    const name = page ? (noun ? `the ${noun} "${page.name}"` : `the page "${page.name}"`) : pageOf(path);
    show({ image: d.image, caption: `${name} (${pageOf(path)}), seen on a ${device}: ${d.description}` });
  }

  /** Where to go once the next page is drawn: a part of it (/find-us/#hours), or its top. */
  let anchor = '';
  /** Draws the same page again, to go to one of its parts. */
  let relaunched = $state(0);

  /** A link of the site clicked in the preview (the frame opens other sites itself): its page, shown here. */
  function follow(href: string) {
    const url = new URL(href, `${location.origin}/`);
    const f = fileOf(url.pathname);
    if (!f || !workspace.exists(f)) return;
    anchor = url.hash;
    if (f !== pageOf(path)) return navigate(f);
    last = '';
    relaunched++;
  }

  // Drawn again when the page, a draft or the drafts' code changes.
  let last = '';
  $effect(() => {
    const c = frame;
    const file = path;
    void relaunched;
    for (const _ of workspace.drafts.values());
    if (!c) return;
    let stale = false;
    loading = true;
    (async () => {
      const { modules, errors, tailwind } = await workshop.modules();
      if (stale) return;
      if (errors.length) {
        await c.note(words.preview.waiting(errors[0]));
        return;
      }
      await c.modules(modules, tailwind);
      const [collections, view] = await Promise.all([collectionsOf(workspace), viewOf(workspace, file)]);
      if (stale) return;
      const top = file !== last;
      last = file;
      const a = anchor;
      anchor = '';
      await c.render(collections, view, photosOf(workspace), top, a);
    })()
      .catch((e) => {
        if (!stale) c.note(words.preview.failed(e instanceof Error ? e.message : String(e)));
        console.error('[assistant preview]', e);
      })
      .finally(() => {
        if (!stale) loading = false;
      });
    return () => {
      stale = true;
    };
  });
</script>

<!-- Escape gives up pointing at a part, from the tab as from the page. -->
<svelte:window onkeydown={(e) => designation && e.key === 'Escape' && designate(false)} />

<section class="preview" aria-label={w.region}>
  <!-- The pane's header, as Sveltia's « Aperçu »: the page shown, then the tools. -->
  <header class="pane-head">
    <h3>{w.title}</h3>
    <select class="page" aria-label={w.page} value={pageOf(path)} onchange={(e) => navigate(e.currentTarget.value)}>
      {#each groups as g (g.pages[0].path)}
        {#if g.label}
          <optgroup label={g.label}>
            {#each g.pages as x (x.path)}<option value={x.path}>{x.name}</option>{/each}
          </optgroup>
        {:else}
          {#each g.pages as x (x.path)}<option value={x.path}>{x.name}</option>{/each}
        {/if}
      {/each}
      {#each others as g (g.lang)}
        <optgroup label={w.siteIn(g.lang)}>
          {#each g.pages as x (x.path)}<option value={x.path}>{x.name}</option>{/each}
        </optgroup>
      {/each}
    </select>
    <span class="state" aria-live="polite">{designationRefused || (loading ? w.updating : workspace.drafts.size ? w.withChanges : w.asOnline)}</span>
    <button
      type="button"
      class="b ghost show-part"
      aria-pressed={designation}
      title={w.showHint}
      onclick={() => designate(!designation)}><span class="ic" aria-hidden="true">ads_click</span><span class="label">{w.show}</span></button
    >
    <div class="devices" role="group" aria-label={w.width}>
      <button type="button" class="b ghost icon-only" aria-pressed={device === 'computer'} aria-label={w.computer} title={w.onComputer} onclick={() => (device = 'computer')}
        ><span class="ic" aria-hidden="true">computer</span></button
      >
      <button type="button" class="b ghost icon-only" aria-pressed={device === 'phone'} aria-label={w.phone} title={w.onPhone} onclick={() => (device = 'phone')}
        ><span class="ic" aria-hidden="true">smartphone</span></button
      >
    </div>
  </header>
  {#if designation}
    <p class="instruction" role="status">{w.showHow}</p>
  {/if}
  <div class="zone" bind:clientWidth={zoneWidth} bind:clientHeight={zoneHeight}>
    <iframe
      bind:this={element}
      title={w.frame}
      src={frameAddress()}
      sandbox={SANDBOX}
      style:width="{width}px"
      style:height="{zoneHeight / scale}px"
      style:transform="scale({scale})"
      style:margin-left={device === 'phone' && zoneWidth > width ? `${(zoneWidth - width) / 2}px` : '0'}
    ></iframe>
  </div>
</section>

<style>
  .preview {
    container: apercu / inline-size;
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  /* As the conversation's (Assistant.svelte), and Sveltia's own pane headers. */
  .pane-head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    height: 48px;
    padding: 0 8px 0 16px;
  }
  h3 {
    margin: 0 8px 0 0;
    font-size: var(--sui-font-size-default);
    font-weight: 600;
  }
  .page {
    box-sizing: border-box;
    min-width: 0;
    max-width: 16em;
    height: var(--sui-textbox-height);
    padding: 0 8px;
    font: inherit;
    color: var(--sui-control-foreground-color);
    border: 1px solid var(--sui-textbox-border-color);
    border-radius: var(--sui-textbox-border-radius);
    background: var(--sui-textbox-background-color);
  }
  .state {
    flex: 1;
    min-width: 0;
    padding-inline-start: 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--sui-font-size-small);
    color: var(--sui-secondary-foreground-color);
  }
  .devices {
    display: flex;
    gap: 2px;
  }
  /* Under 1024 px, the switch above the panes says « Aperçu » (Assistant.svelte). */
  @media (max-width: 1023px) {
    h3 {
      display: none;
    }
  }
  /* A narrower pane (a tablet, or the divider far to the right): the status, cut short, would say nothing. It is still
     read aloud. */
  @container apercu (width < 720px) {
    .state {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .show-part {
      margin-inline-start: auto;
    }
  }
  /* Narrower still (a phone): the page's name gets the room, and « Montrer une partie » keeps its icon, and its name for
     screen readers. */
  @container apercu (width < 560px) {
    .page {
      flex: 1 1 auto;
      max-width: none;
    }
    .show-part {
      width: var(--sui-button-medium-height);
      padding: 0;
    }
    .show-part .label {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  }
  .show-part[aria-pressed='true'] {
    color: var(--sui-primary-accent-color-text);
  }
  /* What to do while pointing, in Sveltia's information colours. */
  .instruction {
    flex: none;
    margin: 0 16px 8px;
    padding: 6px 12px;
    border: 1px solid var(--sui-info-border-color);
    border-radius: var(--sui-control-medium-border-radius);
    background: var(--sui-info-background-color);
    color: var(--sui-info-foreground-color);
    font-size: var(--sui-font-size-small);
  }
  .zone {
    flex: 1;
    min-height: 320px;
    overflow: hidden;
    background: var(--sui-secondary-background-color);
  }
  iframe {
    display: block;
    border: 0;
    transform-origin: 0 0;
  }
</style>
