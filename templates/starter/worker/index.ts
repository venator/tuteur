// The site's Worker (wrangler.jsonc). Cloudflare serves the pages and files of dist/ by itself; only addresses under
// /api/ run this code: the relay of the CMS's « Assistant » tab (tuteur/relay).
import { relay, type AssistantEnv } from 'tuteur/relay';
import { FORGE } from '../src/tuteur/forge';

interface Env extends AssistantEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname.startsWith('/api/assistant/')) {
      const cache = (globalThis as unknown as { caches: { default: Cache } }).caches.default;
      return relay(request, env, { forge: FORGE, fetch: (entry, init) => fetch(entry, init), cache });
    }
    return env.ASSETS.fetch(request);
  },
};
