<script lang="ts">
  import type { Site } from '../lib/home';
  let { site }: { site: Site } = $props();
</script>

<footer class="site-footer">
  <p>{site.name}</p>
  {#if site.email}
    <p><a href={`mailto:${site.email}`}>{site.email}</a></p>
  {/if}
</footer>
