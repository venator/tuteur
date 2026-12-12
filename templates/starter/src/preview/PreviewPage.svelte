<!-- A page as the site shows it, inside a preview: its header, its own component and its footer, fed with the entry being
     edited. While a required field is empty, the last complete preview stays, under a note saying what is missing. -->
<script lang="ts">
  import type { Component } from 'svelte';
  import type { State } from 'tuteur/preview/types';
  import type { Site } from '../lib/home';
  import Header from '../components/Header.svelte';
  import Footer from '../components/Footer.svelte';
  let { state, Page }: { state: State<Site>; Page: Component<any> } = $props();
</script>

{#if state.error}
  <p class="preview-note" role="status">{state.error}</p>
{:else if state.remark}
  <p class="preview-note" role="status">{state.remark}</p>
{/if}
{#if state.site && state.props}
  <Header site={state.site} />
  <Page site={state.site} {...state.props} />
  <Footer site={state.site} />
{/if}
