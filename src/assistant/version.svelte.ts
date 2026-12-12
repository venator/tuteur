// Whether the tab's code on this page is still the code online. A deploy replaces the tab's files, whose names carry a
// hash of their contents: a CMS page opened before an update then asks for files that are gone, and the providers'
// code, loaded with the first message, fails (« Failed to fetch dynamically imported module »). The tab's entry
// (mount.ts) names, directly or through the files it imports, every file the tab loads: while it is still served, they
// all are. A save in the CMS deploys the site too, but changes none of them, so no reload is asked for then.

/** The address of the tab's entry, as built (mount.ts); empty before it loads. */
let entry = '';

export const version = $state({
  /** This page's code is no longer online: the owner reloads the page (the work is kept on the device: memory.ts). */
  stale: false,
});

export function noteEntry(url: string): void {
  entry = url;
}

/** Whether the server still has this page's code. When it can't be asked (offline), the reply's own error will say. */
export async function upToDate(): Promise<boolean> {
  if (version.stale) return false;
  if (!entry) return true;
  try {
    const r = await fetch(entry, { method: 'HEAD', cache: 'no-store' });
    if (r.status === 404) version.stale = true;
  } catch {}
  return !version.stale;
}

/** A file of the tab's code that failed to load, as each browser says it: gone after an update, most likely. */
export function chunkMissing(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e);
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(m);
}

