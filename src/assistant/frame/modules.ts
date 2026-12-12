// The site's modules as its build made them, handed to the Assistant's preview frame by the site's frame page before
// the frame starts (inner.svelte.ts): Vite's import.meta.glob takes only literal lists, so the site, which knows its
// folders, makes them. The same lists as its sources for the tab (site.ts, frame.sources): keep them together.

export interface FrameModules {
  /** The site's modules, by id from the repository root (« /src/components/Footer.svelte »). */
  built: Record<string, unknown>;
  /** Its stylesheets as text, by id (« /src/styles/home.css »). */
  styles: Record<string, string>;
  /** The packages its modules import beyond tuteur's own (svelte, astro/zod, marked): the site's fonts… */
  packages: Record<string, object>;
  /**
   * For a site styled with Tailwind (site.ts, design.tailwind): Tailwind's compiler for the browser, to import
   * (`() => import('@tailwindcss/browser')`), and the text of the site's Tailwind stylesheet as it is (`?raw`). The frame
   * makes from them the CSS of every class on the page, those the drafts add included.
   */
  tailwind?: { runtime(): Promise<unknown>; css: string };
}

let given: FrameModules | null = null;

/** Gives the frame the site's modules: in a module the frame page imports before tuteur/assistant/frame. */
export function useFrameModules(m: FrameModules) {
  given = m;
}

export function frameModules(): FrameModules {
  if (!given) throw new Error('tuteur: no modules given to the preview frame (useFrameModules)');
  return given;
}
