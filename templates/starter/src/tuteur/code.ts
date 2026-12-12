// Which design and code files the CMS « Assistant » may change (tuteur reads it through src/tuteur/site.ts).
import type { CodeKind } from 'tuteur/site';

/**
 * The design and code the Assistant may change at the design level: the components, the stylesheets, the page logic.
 * Never the CMS, tuteur and this description (src/tuteur/), the server, the tests, the settings, the dependencies.
 */
export function codeKindOf(path: string): CodeKind | null {
  if (/^src\/components\/(?:[\w-]+\/)*[\w-]+\.svelte$/.test(path)) return 'component';
  if (/^src\/styles\/(?:[\w-]+\/)*[\w-]+\.css$/.test(path)) return 'style';
  if (/^src\/lib\/[\w-]+\.ts$/.test(path) && !['src/lib/schemas.ts', 'src/lib/site.ts'].includes(path)) return 'logic';
  if (/^src\/(?:pages|layouts)\/(?:[\w-]+\/)*[\w-]+\.astro$/.test(path) && !path.startsWith('src/pages/admin/')) return 'template';
  return null;
}

/** What the model is told of the files it may change, after a refusal. */
export const SCOPE =
  'What can: the content (src/content/), the components (src/components/), the styles (src/styles/), the page logic (src/lib/, except schemas.ts and site.ts) and the pages (src/pages/, src/layouts/, except src/pages/admin/).';

/** At the structure level, besides: the content's schemas and form, the build's reading of it, and the project's documents. */
const STRUCTURE = new Set(['src/lib/schemas.ts', 'src/lib/site.ts', 'src/content.config.ts', 'public/admin/config.yml', 'PRODUCT.md', 'DESIGN.md', 'AGENTS.md', 'public/_redirects']);

export const structure = {
  allows: (path: string) => STRUCTURE.has(path),
  scope:
    "the schemas (src/lib/schemas.ts) with the CMS's form (public/admin/config.yml) that mirrors them, how the build reads the content (src/content.config.ts, src/lib/site.ts), the redirects of addresses taken away (public/_redirects, one line each: /old/ /new/ 301), and PRODUCT.md, DESIGN.md and AGENTS.md.",
};
