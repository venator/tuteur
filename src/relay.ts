// The relay behind the CMS's « Assistant » tab (assistant/). The conversation runs in the owner's browser; the API keys
// stay here, as the site's server secrets, and never reach the browser. The relay answers only someone who can write to
// the site's repository on GitHub or GitLab (the people who can already publish through the CMS), only for the providers
// and models the tab offers (assistant/models.ts), and passes the provider's streamed reply through as it comes. It also
// fetches, for the tab, the log of a check that failed on GitHub (log()), which GitHub serves from an address the
// browser may not read; GitLab's the tab reads itself.
//
// It reads each request once to check it and forwards the original text untouched: on Cloudflare's free plan a request
// gets 10 ms of processor time, and copying a long conversation with photos would use most of it.
import { PATHS, CONNECTIONS, MAX_OUTPUT, type Connection, type Format } from './assistant/models';
import { LANGUAGE_HEADER, wordsFor, type AssistantWords } from './assistant/i18n';

/** The relay's refusals, in the tab's language. */
type Words = AssistantWords['relay'];

/** The Worker's environment: each provider's key under the name its entry gives (Connection.cle). */
export type AssistantEnv = Record<string, unknown>;

/** The site's repository: whoever can write to it may use the relay (site.ts, forge). */
export interface ForgeOf {
  kind: 'github' | 'gitlab';
  /** owner/name on GitHub, group/name on GitLab. */
  repo: string;
  /** The API's address for a forge of its own (GitHub Enterprise, a self-hosted GitLab); none for github.com, gitlab.com. */
  url?: string;
}

/** What someone may do on the repository: nothing, write (push, open requests), or maintain it (merge, settings). */
export type Role = 'none' | 'write' | 'maintain';

/** What the relay needs from the platform: the Worker passes its own, the tests theirs. */
export interface Dependencies {
  forge: ForgeOf;
  fetch: (entry: string, init: RequestInit) => Promise<Response>;
  /** Remembers the forge's answer about a token for a few minutes (the Worker's caches.default). */
  cache?: Pick<Cache, 'match' | 'put'>;
  /** The providers: the Worker's are those of src/assistant/models.ts, the tests give their own. */
  connections?: Connection[];
}

/** A provider's key, if set. */
function keyOf(env: AssistantEnv, c: Connection): string {
  const v = env[c.key];
  return typeof v === 'string' ? v : '';
}

/**
 * What the relay refuses in a request, by format: a reply allowed to run longer than MAX_OUTPUT, several replies at once,
 * a copy of the conversation kept by the provider (the tab sends it whole each time instead).
 */
function refusal(format: Format, body: Record<string, unknown>, w: Words): string | null {
  const capped = (field: string) => typeof body[field] === 'number' && (body[field] as number) <= MAX_OUTPUT;
  switch (format) {
    case 'anthropic':
      return capped('max_tokens') ? null : w.maxTokens('max_tokens', MAX_OUTPUT);
    case 'openai-responses':
      if (!capped('max_output_tokens')) return w.maxTokens('max_output_tokens', MAX_OUTPUT);
      return body.store === false ? null : w.store;
    case 'openai-chat': {
      const fields = ['max_tokens', 'max_completion_tokens'].filter((c) => c in body);
      if (!fields.length || !fields.every(capped)) return w.maxTokens('max_tokens ou max_completion_tokens', MAX_OUTPUT);
      // Chat Completions keeps nothing unless asked: store may only be left out or false.
      if (body.store !== undefined && body.store !== false) return w.store;
      if (body.n !== undefined && body.n !== 1) return w.oneReply;
      return null;
    }
  }
}

/** A conversation with a few photos stays well under this. */
export const MAX_SIZE = 8 * 1024 * 1024;

/** The headers of the provider's answer the SDKs use: its type, and when to try again after a refusal. */
const RETURNED_HEADERS = ['content-type', 'retry-after', 'retry-after-ms', 'x-should-retry', 'request-id', 'x-request-id'];

const error = (status: number, message: string) =>
  new Response(JSON.stringify({ error: message }), {
    status: status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

async function fingerprint(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((o) => o.toString(16).padStart(2, '0')).join('');
}

/** GitHub's request headers, with the caller's token. */
const toGitHub = (token: string) => ({
  authorization: `Bearer ${token}`,
  accept: 'application/vnd.github+json',
  'user-agent': 'tuteur-assistant',
  'x-github-api-version': '2022-11-28',
});

const GITHUB = 'https://api.github.com';
const GITLAB = 'https://gitlab.com';

/** The forge's name, as people read it. */
const nameOf = (f: ForgeOf) => (f.kind === 'gitlab' ? 'GitLab' : 'GitHub');

/** The token's role on the repository, as the forge says it; null when it can't say right now. */
async function askRole(token: string, d: Dependencies): Promise<Role | null> {
  const f = d.forge;
  if (f.kind === 'gitlab') {
    const api = `${f.url ?? GITLAB}/api/v4`;
    const project = `${api}/projects/${encodeURIComponent(f.repo)}`;
    const headers = { authorization: `Bearer ${token}`, 'user-agent': 'tuteur-assistant' };
    const r = await d.fetch(project, { headers });
    if (!r.ok) return [401, 403, 404].includes(r.status) ? 'none' : null;
    // Developer (30) may push and open merge requests, Maintainer (40) and Owner (50) merge into a protected main.
    const roleAt = (level: number): Role => (level >= 40 ? 'maintain' : level >= 30 ? 'write' : 'none');
    const p = ((await r.json()) as { permissions?: Record<string, { access_level?: number } | null> }).permissions ?? {};
    const level = Math.max(p.project_access?.access_level ?? 0, p.group_access?.access_level ?? 0);
    if (level >= 30) return roleAt(level);
    // Those permissions leave out access through a group the project is shared with: GitLab's list of every member,
    // inherited and invited ones included, has it.
    const me = await d.fetch(`${api}/user`, { headers });
    if (!me.ok) return me.status === 401 ? 'none' : null;
    const { id } = (await me.json()) as { id: number };
    const m = await d.fetch(`${project}/members/all/${id}`, { headers });
    if (m.status === 404) return roleAt(level);
    if (!m.ok) return null;
    return roleAt(Math.max(level, ((await m.json()) as { access_level?: number }).access_level ?? 0));
  }
  const r = await d.fetch(`${f.url ?? GITHUB}/repos/${f.repo}`, { headers: toGitHub(token) });
  if (!r.ok) return [401, 403, 404].includes(r.status) ? 'none' : null;
  const p = ((await r.json()) as { permissions?: { push?: boolean; maintain?: boolean; admin?: boolean } }).permissions ?? {};
  return p.admin || p.maintain ? 'maintain' : p.push ? 'write' : 'none';
}

/**
 * The token's role on the repository, or null when the forge can't say right now. A definite answer is remembered under
 * the token's fingerprint, never the token itself: a role for 10 minutes, none for one, so a token the owner has just
 * fixed works again soon.
 */
export async function roleOf(token: string, d: Dependencies): Promise<Role | null> {
  // Tokens are letters, digits, underscores and, on GitLab, dashes and dots (ghp_…, github_pat_…, glpat-…).
  if (!/^[A-Za-z0-9_.-]{20,255}$/.test(token)) return 'none';
  const key = new Request(`https://assistant.tuteur.invalid/token/${await fingerprint(`${d.forge.kind}:${d.forge.repo}:${token}`)}`);
  const cached = await d.cache?.match(key);
  if (cached) {
    const v = await cached.text();
    // What the relay remembered before roles: yes, no.
    return v === 'yes' ? 'write' : v === 'no' ? 'none' : (v as Role);
  }
  const role = await askRole(token, d);
  if (role === null) return null;
  await d.cache?.put(key, new Response(role, { headers: { 'cache-control': `max-age=${role === 'none' ? 60 : 600}` } }));
  return role;
}

/**
 * A job's log, when a check the tab follows fails (src/assistant/publication.svelte.ts). GitHub answers with a redirect to
 * a short-lived signed address that the browser may not read from the CMS (no CORS): the relay follows it, without the
 * token, which that address doesn't need. The log passes through untouched, like a model's reply: the tab keeps what
 * matters (excerpt(), assistant/github.ts).
 */
async function log(id: string, token: string, d: Dependencies, w: Words): Promise<Response> {
  const r = await d.fetch(`${d.forge.url ?? GITHUB}/repos/${d.forge.repo}/actions/jobs/${id}/logs`, {
    headers: toGitHub(token),
    redirect: 'manual',
  });
  const address = r.headers.get('location');
  const j = r.status >= 300 && r.status < 400 && address?.startsWith('https://') ? await d.fetch(address, {}) : r;
  if (!j.ok) return error(j.status === 404 ? 404 : 502, w.log);
  return new Response(j.body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}

/**
 * A request to /api/assistant/…: the providers whose key is set, a model's reply, or the log of a failed check
 * (log/<job id>).
 */
export async function relay(request: Request, env: AssistantEnv, d: Dependencies): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/assistant/, '');
  // In the language the tab names, or else the browser's: what the relay refuses, the owner reads.
  const w = wordsFor(request.headers.get(LANGUAGE_HEADER) ?? request.headers.get('accept-language')).relay;

  // The tab is on this site: a page elsewhere has no business here, even with a token.
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return error(403, w.elsewhere);

  const connections = d.connections ?? CONNECTIONS;
  const c = connections.find((x) => path === `/${x.id}${PATHS[x.format]}`);
  const job = d.forge.kind === 'github' ? path.match(/^\/log\/(\d{1,20})$/)?.[1] : undefined;
  if (path !== '/providers' && !c && !job) return error(404, w.unknown);
  const method = c ? 'POST' : 'GET';
  if (request.method !== method) return error(405, w.method(method));

  // x-github-token: the header's name before GitLab, from a CMS page left open across the update.
  const token = request.headers.get('x-forge-token') || request.headers.get('x-github-token') || '';
  const role = await roleOf(token, d);
  if (role === null) return error(502, w.forgeDown(nameOf(d.forge)));
  if (role === 'none') return error(401, w.cannotWrite(nameOf(d.forge)));

  if (job) return log(job, token, d, w);

  if (!c) {
    const readyOnes = Object.fromEntries(connections.map((x) => [x.id, !!keyOf(env, x)]));
    // With them, the role of the person asking: their level in the Assistant follows from it (site.ts, levels).
    return new Response(JSON.stringify(readyOnes), {
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-forge-role': role },
    });
  }

  const key = keyOf(env, c);
  if (!key) return error(503, w.noKey(c.name));
  // A key travels only encrypted.
  if (!c.url.startsWith('https://')) return error(500, w.notHttps(c.name));

  if (Number(request.headers.get('content-length') ?? 0) > MAX_SIZE) return error(413, w.tooLong);
  const text = await request.text();
  if (text.length > MAX_SIZE) return error(413, w.tooLong);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text);
  } catch {
    return error(400, w.unreadable);
  }
  if (!c.models.some((m) => m.id === body.model)) return error(400, w.model(String(body.model)));
  const refused = refusal(c.format, body, w);
  if (refused) return error(400, refused);

  // Built from scratch: nothing from the browser but what each API needs, and the key added here.
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: request.headers.get('accept') ?? 'application/json' };
  if (c.format === 'anthropic') {
    headers['x-api-key'] = key;
    const version = request.headers.get('anthropic-version') ?? '';
    headers['anthropic-version'] = /^\d{4}-\d{2}-\d{2}$/.test(version) ? version : '2023-06-01';
  } else {
    headers.authorization = `Bearer ${key}`;
  }
  const r = await d.fetch(`${c.url}${PATHS[c.format]}`, { method: 'POST', headers: headers, body: text });
  const renderedOnes = new Headers({ 'cache-control': 'no-store' });
  for (const h of RETURNED_HEADERS) {
    const v = r.headers.get(h);
    if (v !== null) renderedOnes.set(h, v);
  }
  return new Response(r.body, { status: r.status, headers: renderedOnes });
}
