// Sveltia's « erase all data » (in its settings, under data management) deletes what the CMS keeps in this
// browser, then reloads the page. It has no hook for what a page adds to the CMS, but it is the only thing in Sveltia that
// deletes a database (app/cache.js, eraseAllData, in 5.6.8): the first of its databases it deletes tells the Assistant to
// forget as well, so that its conversations go with the rest. Its confirmation already says that all the data
// stored in this browser goes.
import { signedIn } from './forge';
import { database, pendingMessage, splitKey } from './storage';

/** Sveltia's databases are named after a backend and a repository, `github:owner/repo`; the Assistant's has no colon. */
const SVELTIA = /^[\w-]+:/;

/** Watches for Sveltia erasing its data, before CMS.init() (register.ts). */
export function eraseWithSveltia(): void {
  const factory = globalThis.indexedDB;
  if (!factory) return;
  const remove = factory.deleteDatabase.bind(factory);
  let erased = false;
  factory.deleteDatabase = (name: string) => {
    if (!erased && SVELTIA.test(name)) {
      erased = true;
      forget(remove, () => factory.databases?.() ?? Promise.resolve([]));
    }
    return remove(name);
  };
}

function forget(remove: (name: string) => IDBOpenDBRequest, listed: () => Promise<IDBDatabaseInfo[]>): void {
  // The Assistant's open connection closes when asked (memory.ts, onversionchange) and the deletion goes through; at the
  // latest, it does when the page unloads, as Sveltia's own. A save on the way out (session.svelte.ts) can't bring it
  // back: it comes before the deletion, or fails on the closed connection. Each person's store goes (storage.ts): the
  // site's own and the signed-in person's at once, the others as the browser lists them.
  remove(database());
  const me = signedIn().login;
  if (me) remove(database(me));
  listed()
    .then((all) => {
      for (const { name } of all) if (name?.startsWith(`${database()}.`) && name !== database(me)) remove(name);
    })
    .catch(() => {});
  const drop = () => {
    try {
      localStorage.removeItem(splitKey());
      for (const key of Object.keys(sessionStorage)) {
        if (key === pendingMessage() || key.startsWith(`${pendingMessage()}.`)) sessionStorage.removeItem(key);
      }
    } catch {
      // Storage refused (some private windows): nothing was kept there either.
    }
  };
  drop();
  // The message being written is kept again in this browser tab as the page goes (getSession, on pagehide): this
  // listener, added later, runs after that one.
  window.addEventListener('pagehide', drop);
}
