// Paths and addresses, as tuteur's code and the preview frames need them.

/**
 * The file a path written in a content file points to, from the repository root: « ../../../assets/photos/Spring
 * morning.jpg » in src/content/news/en/spring.md is /src/assets/photos/Spring morning.jpg. Plain path steps,
 * not new URL(), which would write the spaces as %20 and read # or ? as the start of something else.
 */
export function fromRoot(path: string, entry: string): string {
  const parts = path.startsWith('/') ? [] : entry.split('/').slice(0, -1);
  for (const p of path.split('/')) {
    if (p === '..') parts.pop();
    else if (p && p !== '.') parts.push(p);
  }
  return '/' + parts.join('/');
}

/**
 * The site's address, from a preview frame too: a blob: document has the CMS's origin; the Assistant's sandboxed frame
 * has none of its own ("null"), but its address is the site's.
 */
export const origin = () => (location.origin !== 'null' ? location.origin : new URL(document.baseURI).origin);
