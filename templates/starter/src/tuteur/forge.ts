// The site's repository, for the CMS « Assistant » (src/tuteur/site.ts) and the relay of the Worker (worker/index.ts),
// which imports only this.
import type { ForgeOf } from 'tuteur/relay';

export const FORGE: ForgeOf = { kind: '__FORGE_KIND__', repo: '__REPO__' };
