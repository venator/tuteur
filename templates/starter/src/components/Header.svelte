<script lang="ts">
  import type { Site } from '../lib/home';
  let { site }: { site: Site } = $props();
</script>

<header class="site-header">
  <a class="site-name" href="/">{site.name}</a>
</header>
