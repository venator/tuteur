// The site's photos in the previews: their original files, bundled with the preview. Apart from pages.ts, which imports
// the components: a draft changing a component compiles again, in the « Assistant » tab, each module importing it, and
// import.meta.glob runs only in the build.
import type { ImageMetadata } from 'astro';
import { z } from 'astro/zod';
import { fromRoot, origin } from 'tuteur/paths';
import type { Photo } from '../lib/home';

const files = import.meta.glob<{ default: ImageMetadata }>('/src/assets/photos/*', { eager: true });

/** The preview frame is a document of its own, where /_astro/… doesn't resolve: full addresses only. */
const complete = (s: string) => (s.startsWith('/') ? origin() + s : s);

/** The image field of the schemas in the preview: the site's copy of the file, else what the CMS has for the entry. */
export function imageField(entry: string, getAsset?: (path: string) => { url: string } | undefined) {
  return () =>
    z.string().transform((path): Photo | string => {
      const f = files[fromRoot(path, entry)]?.default;
      return f ? { src: complete(f.src), width: f.width, height: f.height } : (getAsset?.(path)?.url ?? path);
    });
}
