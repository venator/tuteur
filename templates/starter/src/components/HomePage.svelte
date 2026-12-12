<script lang="ts">
  import type { HomeData, Site } from '../lib/home';
  let { site, page }: { site: Site; page: HomeData } = $props();
</script>

<main class="home" lang={site.lang}>
  <h1>{page.title}</h1>
  {#each page.paragraphs as p}
    <p>{p}</p>
  {/each}
  {#if page.photo}
    <img src={page.photo.src} width={page.photo.width} height={page.photo.height} alt={page.photo.alt} />
  {/if}
</main>
