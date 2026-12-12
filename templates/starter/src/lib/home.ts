// The home page's data, from its texts: the same steps in the build (src/pages/index.astro) and in the previews
// (src/preview/pages.ts). Reads no files.

/** An image as a page draws it: the build gives its size, a preview may not. */
export interface Photo {
  src: string;
  width?: number;
  height?: number;
}

/** What every page shows of the site. */
export interface Site {
  lang: string;
  name: string;
  email: string;
}

export interface HomeData {
  title: string;
  paragraphs: string[];
  photo: (Photo & { alt: string }) | null;
}

export function prepareHome(texts: { title: string; intro: string; photo?: Photo | string; photo_alt: string }): HomeData {
  const p = texts.photo;
  const photo = !p ? null : typeof p === 'string' ? { src: p, alt: texts.photo_alt } : { src: p.src, width: p.width, height: p.height, alt: texts.photo_alt };
  const paragraphs = texts.intro
    .split(/\n\s*\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  return { title: texts.title, paragraphs, photo };
}
