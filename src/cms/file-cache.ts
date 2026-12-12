// Sveltia keeps the repository's files in this browser (IndexedDB) and, at the next load, reuses each one whose path and
// SHA haven't changed. A file it kept as an asset, without its text, is reused that way after a new config makes it an
// entry: Sveltia then can't read it (it reports errors while parsing the entry files), and the
// entry is missing. That happens to a CMS that reads a new commit while it still runs the old config: left open while a
// change of config is deployed, or reloaded before the deploy is over. So the first time this browser
// loads a config it hasn't loaded before, the cache is emptied before Sveltia starts, as Sveltia's own « Vider le cache
// des fichiers » does: Sveltia fetches the files again, once. Drafts, settings and the sign-in stay.

import { site } from '../site';

/** Sveltia's stores of what can always be fetched again (CACHE_STORE_NAMES, app/cache.js, in 5.6.8). */
const CACHE_STORES = ['file-cache', 'tree-cache', 'asset-thumbnails', 'asset-hashes'];

/** localStorage: the config this browser last loaded the CMS with, as its fingerprint, under the site's id (site.ts). */
export const configSeen = () => `${site().id}.cms.config`;

/** Sveltia's databases: a backend and a repository, `github:owner/repo`. */
const SVELTIA = /^[\w-]+:/;

/**
 * Empties Sveltia's cache when `config` (a fingerprint of public/admin/config.yml) is new to this browser. `database`
 * is the name Sveltia gives the repository's database, for a browser that can't list its databases.
 */
export async function emptyCacheOnNewConfig(config: string, database: string): Promise<void> {
  try {
    if (localStorage.getItem(configSeen()) === config) return;
    const listed = (await indexedDB.databases?.())?.map((d) => d.name ?? '') ?? [];
    const names = new Set([database, ...listed].filter((n) => SVELTIA.test(n)));
    await Promise.all([...names].map(empty));
    localStorage.setItem(configSeen(), config);
  } catch (e) {
    // No storage (some private windows): nothing was kept to go stale either.
    console.warn('[cms] cache not emptied', e);
  }
}

/** Empties the cache stores of one of Sveltia's databases, without creating the database when it doesn't exist. */
function empty(name: string): Promise<void> {
  return new Promise((done) => {
    const r = indexedDB.open(name);
    // A database being created has nothing to empty: the creation is called off.
    r.onupgradeneeded = () => r.transaction?.abort();
    r.onerror = (e) => {
      e.preventDefault();
      done();
    };
    r.onsuccess = () => {
      const base = r.result;
      const stores = CACHE_STORES.filter((s) => base.objectStoreNames.contains(s));
      if (!stores.length) {
        base.close();
        return done();
      }
      const t = base.transaction(stores, 'readwrite');
      for (const s of stores) t.objectStore(s).clear();
      t.oncomplete = t.onerror = t.onabort = () => {
        base.close();
        done();
      };
    };
  });
}
