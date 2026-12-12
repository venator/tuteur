<!--
  A reply of the model's, with the little Markdown it writes (markdown.ts) drawn: paragraphs, lists, bold, italic, code.
  Every piece of text goes through Svelte's text nodes, never as HTML.
-->
<script lang="ts">
  import { readMarkdown, type Chunk } from './markdown';

  let { text }: { text: string } = $props();
  const blocks = $derived(readMarkdown(text));
</script>

{#snippet online(chunks: Chunk[])}{#each chunks as m, i (i)}{#if m.code}<code>{m.text}</code
    >{:else if m.bold && m.italic}<strong><em>{m.text}</em></strong>{:else if m.bold}<strong>{m.text}</strong
    >{:else if m.italic}<em>{m.text}</em>{:else}{m.text}{/if}{/each}{/snippet}

<div class="rich">
  {#each blocks as b, i (i)}
    {#if b.type === 'paragraphe'}
      <p>{#each b.lines as l, j (j)}{#if j}<br />{/if}{@render online(l)}{/each}</p>
    {:else if b.type === 'titre'}
      <p><strong>{@render online(b.chunks)}</strong></p>
    {:else if b.type === 'liste' && b.ordered}
      <ol start={b.start}>
        {#each b.elements as e, j (j)}<li>{#each e as l, k (k)}{#if k}<br />{/if}{@render online(l)}{/each}</li>{/each}
      </ol>
    {:else if b.type === 'liste'}
      <ul>
        {#each b.elements as e, j (j)}<li>{#each e as l, k (k)}{#if k}<br />{/if}{@render online(l)}{/each}</li>{/each}
      </ul>
    {:else if b.type === 'code'}
      <pre><code>{b.text}</code></pre>
    {/if}
  {/each}
</div>

<style>
  .rich {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  p,
  ul,
  ol,
  pre {
    margin: 0;
  }
  ul,
  ol {
    padding-inline-start: 22px;
  }
  li + li {
    margin-top: 2px;
  }
  strong {
    font-weight: 600;
  }
  code {
    padding: 0 3px;
    border-radius: var(--sui-control-medium-border-radius);
    background: var(--sui-selected-background-color);
    font-family: var(--sui-font-family-monospace, ui-monospace, monospace);
    font-size: 0.92em;
  }
  pre {
    overflow-x: auto;
    padding: 8px 10px;
    border-radius: var(--sui-control-medium-border-radius);
    background: var(--sui-selected-background-color);
    white-space: pre;
  }
  pre code {
    padding: 0;
    background: none;
  }
</style>
