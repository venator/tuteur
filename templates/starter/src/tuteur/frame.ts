// The CMS « Assistant »'s preview frame (src/pages/admin/frame.astro): the site's description, then its modules as
// built, given to tuteur before its frame starts. The same lists as the sources the tab compiles drafts from
// (sources.ts): keep them together. Left out: what only the build runs (src/lib/site.ts reads the content's files).
import './site';
import { useFrameModules } from 'tuteur/assistant/frame/modules';

useFrameModules({
  built: import.meta.glob(['/src/components/**/*.{svelte,ts}', '/src/lib/*.ts', '!/src/lib/site.ts', '/src/preview/*.{svelte,ts}'], {
    eager: true,
  }),
  styles: import.meta.glob<string>('/src/styles/**/*.css', { query: '?inline', import: 'default', eager: true }),
  packages: {},
});
