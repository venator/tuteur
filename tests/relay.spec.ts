import { test, expect } from '@playwright/test';
import { relay, roleOf, MAX_SIZE, type Dependencies } from '../src/relay';
import { CONNECTIONS, MAX_OUTPUT, DEFAULT_MODEL, choice, type Connection } from '../src/assistant/models';

// The relay that holds the API keys (tuteur's relay, in worker/index.ts), without a browser: GitHub and the providers are stand-ins
// that record what reaches them.

const SITE = 'https://www.example.org';
const TOKEN = 'github_pat_' + 'a'.repeat(40);
const KEYS = { ANTHROPIC_API_KEY: 'sk-ant-secret', OPENAI_API_KEY: 'sk-openai-secret' };

interface Call {
  url: string;
  init: RequestInit;
}

const key = (r: RequestInfo | URL) => (typeof r === 'string' ? r : r instanceof URL ? r.href : r.url);

/** A failed job's log, as GitHub stores it. */
const LOG = '2026-12-08T10:00:00.0000000Z ##[error]Process completed with exit code 1.\n';

/**
 * Stand-ins for GitHub (`access`: can the token's owner write?), its storage of job logs, and the providers, plus a
 * cache.
 */
function stubs(access: 'yes' | 'no' | 'down' = 'yes', connections?: Connection[]) {
  const calls: Call[] = [];
  const memory = new Map<string, Response>();
  const d: Dependencies = {
    forge: { kind: 'github', repo: 'workshop/site' },
    connections,
    async fetch(url, init) {
      calls.push({ url, init });
      if (url.startsWith('https://api.github.com/repos/workshop/site/actions/jobs/')) {
        return new Response(null, { status: 302, headers: { location: 'https://logs.example/70?signature=s' } });
      }
      if (url.startsWith('https://logs.example/')) return new Response(LOG);
      if (url.startsWith('https://api.github.com/')) {
        if (access === 'down') return new Response('', { status: 503 });
        return Response.json({ permissions: { push: access === 'yes', pull: true } });
      }
      return new Response('event: message_start\ndata: {}\n\n', {
        headers: { 'content-type': 'text/event-stream', 'request-id': 'req_1', 'set-cookie': 'ne=pas-transmettre' },
      });
    },
    cache: {
      async match(r) {
        return memory.get(key(r))?.clone();
      },
      async put(r, rep) {
        memory.set(key(r), rep);
      },
    },
  };
  return { d, calls, memory };
}

const claude = (body: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  new Request(`${SITE}/api/assistant/anthropic/v1/messages`, {
    method: 'POST',
    headers: { 'x-forge-token': TOKEN, origin: SITE, 'anthropic-version': '2023-06-01', 'x-api-key': 'fake', ...headers },
    body: JSON.stringify({ model: 'claude-sonnet-5-5', max_tokens: 16000, messages: [], ...body }),
  });

const gpt = (body: Record<string, unknown> = {}) =>
  new Request(`${SITE}/api/assistant/openai/responses`, {
    method: 'POST',
    headers: { 'x-forge-token': TOKEN, origin: SITE, authorization: 'Bearer fake' },
    body: JSON.stringify({ model: 'gpt-6.2-sol', max_output_tokens: 16000, store: false, input: [], ...body }),
  });

const message = async (r: Response) => ((await r.json()) as { error: string }).error;

test('passes a request to Anthropic with the key, with nothing from the browser', async () => {
  const { d, calls } = stubs();
  const request = claude();
  const text = await request.clone().text();
  const r = await relay(request, KEYS, d);
  expect(r.status).toBe(200);
  expect(r.headers.get('content-type')).toBe('text/event-stream');
  expect(r.headers.get('request-id')).toBe('req_1');
  expect(r.headers.get('set-cookie')).toBeNull();
  expect(await r.text()).toContain('message_start');

  const upstream = calls.find((a) => a.url === 'https://api.anthropic.com/v1/messages')!;
  const headers = upstream.init.headers as Record<string, string>;
  expect(headers['x-api-key']).toBe('sk-ant-secret');
  expect(headers['anthropic-version']).toBe('2023-06-01');
  expect(Object.values(headers).join(' ')).not.toContain(TOKEN);
  expect(Object.keys(headers).sort()).toEqual(['accept', 'anthropic-version', 'content-type', 'x-api-key']);
  // The request text goes through untouched.
  expect(upstream.init.body).toBe(text);
});

test('passes a request to OpenAI with the key', async () => {
  const { d, calls } = stubs();
  const r = await relay(gpt(), KEYS, d);
  expect(r.status).toBe(200);
  const upstream = calls.find((a) => a.url === 'https://api.openai.com/v1/responses')!;
  const headers = upstream.init.headers as Record<string, string>;
  expect(headers.authorization).toBe('Bearer sk-openai-secret');
  expect(Object.keys(headers).sort()).toEqual(['accept', 'authorization', 'content-type']);
});

test('refuses without write access to the repository, or without a token', async () => {
  const withoutAccess = stubs('no');
  const r = await relay(claude(), KEYS, withoutAccess.d);
  expect(r.status).toBe(401);
  expect(withoutAccess.calls.map((a) => a.url)).toEqual(['https://api.github.com/repos/workshop/site']);

  const withoutToken = stubs();
  const r2 = await relay(claude({}, { 'x-forge-token': '' }), KEYS, withoutToken.d);
  expect(r2.status).toBe(401);
  // A malformed token isn't even sent to GitHub.
  expect(withoutToken.calls).toEqual([]);
});

test('asks GitHub once per token, without keeping the token itself', async () => {
  const { d, calls, memory } = stubs();
  await relay(claude(), KEYS, d);
  await relay(claude(), KEYS, d);
  expect(calls.filter((a) => a.url.startsWith('https://api.github.com/'))).toHaveLength(1);
  expect([...memory.keys()].join(' ')).not.toContain(TOKEN);
});

test("doesn't remember a GitHub outage", async () => {
  const { d, memory } = stubs('down');
  const r = await relay(claude(), KEYS, d);
  expect(r.status).toBe(502);
  expect(memory.size).toBe(0);
});

test('refuses another origin, another address, another method', async () => {
  const { d } = stubs();
  expect((await relay(claude({}, { origin: 'https://elsewhere.example' }), KEYS, d)).status).toBe(403);
  expect((await relay(new Request(`${SITE}/api/assistant/anthropic/v1/complete`, { method: 'POST' }), KEYS, d)).status).toBe(404);
  expect((await relay(new Request(`${SITE}/api/assistant/anthropic/v1/messages`), KEYS, d)).status).toBe(405);
});

test("answers in the tab's language, or else the browser's, or else in English", async () => {
  const { d } = stubs();
  const said = (headers: Record<string, string>) => relay(claude({ model: 'none' }, headers), KEYS, d).then(message);
  expect(await said({ 'x-tuteur-language': 'fr-FR' })).toBe('Modèle non proposé : none.');
  expect(await said({ 'accept-language': 'fr,en;q=0.8' })).toBe('Modèle non proposé : none.');
  expect(await said({ 'x-tuteur-language': 'en-GB', 'accept-language': 'fr' })).toBe('Model not offered: none.');
  expect(await said({ 'accept-language': 'de-DE,de;q=0.9' })).toBe('Model not offered: none.');
  expect(await said({})).toBe('Model not offered: none.');
});

test('refuses a model not offered, an output too long, a conversation kept by OpenAI', async () => {
  const { d, calls } = stubs();
  expect(await message(await relay(claude({ model: 'claude-fable-5-2' }), KEYS, d))).toContain('Model not offered');
  expect(await message(await relay(claude({ model: 'gpt-6.2-sol' }), KEYS, d))).toContain('Model not offered');
  expect((await relay(claude({ max_tokens: MAX_OUTPUT + 1 }), KEYS, d)).status).toBe(400);
  expect((await relay(claude({ max_tokens: undefined }), KEYS, d)).status).toBe(400);
  expect((await relay(gpt({ store: true }), KEYS, d)).status).toBe(400);
  expect((await relay(gpt({ store: undefined }), KEYS, d)).status).toBe(400);
  expect(calls.filter((a) => !a.url.startsWith('https://api.github.com/'))).toEqual([]);
});

test('refuses a request too large or unreadable', async () => {
  const { d } = stubs();
  const huge = claude({ messages: [{ role: 'user', content: 'x'.repeat(MAX_SIZE) }] });
  expect((await relay(huge, KEYS, d)).status).toBe(413);
  const unreadable = new Request(`${SITE}/api/assistant/anthropic/v1/messages`, {
    method: 'POST',
    headers: { 'x-forge-token': TOKEN },
    body: '{pas du json',
  });
  expect((await relay(unreadable, KEYS, d)).status).toBe(400);
});

test('says which providers have a key', async () => {
  const { d } = stubs();
  const state = new Request(`${SITE}/api/assistant/providers`, { headers: { 'x-forge-token': TOKEN } });
  const said = await relay(state, KEYS, d);
  expect(await said.json()).toEqual({ anthropic: true, openai: true });
  // With the role of the person asking, for their level in the Assistant.
  expect(said.headers.get('x-forge-role')).toBe('write');
  expect(await (await relay(state.clone(), { ANTHROPIC_API_KEY: 'k' }, d)).json()).toEqual({ anthropic: true, openai: false });
  // A provider without a key says so plainly.
  const r = await relay(gpt(), { ANTHROPIC_API_KEY: 'k' }, d);
  expect(r.status).toBe(503);
  expect(await message(r)).toContain('No OpenAI key');
});

/** Two compatible providers, as they would be added to src/assistant/models.ts. */
const COMPATIBLE: Connection[] = [
  {
    id: 'mistral',
    name: 'Mistral',
    format: 'openai-chat',
    url: 'https://api.mistral.ai/v1',
    key: 'MISTRAL_API_KEY',
    models: [{ id: 'mistral-large-latest', name: 'Mistral Large', detail: '' }],
  },
  {
    id: 'compatible-anthropic',
    name: 'Compatible',
    format: 'anthropic',
    url: 'https://api.example.test/anthropic',
    key: 'COMPATIBLE_API_KEY',
    models: [{ id: 'house-model', name: 'House model', detail: '' }],
  },
  { id: 'plain-http', name: 'Plain HTTP', format: 'openai-chat', url: 'http://api.example.test/v1', key: 'MISTRAL_API_KEY', models: [{ id: 'm', name: 'M', detail: '' }] },
];
const COMPATIBLE_KEYS = { MISTRAL_API_KEY: 'mistral-secret', COMPATIBLE_API_KEY: 'compatible-secret' };

const chatRequest = (body: Record<string, unknown> = {}, provider = 'mistral') =>
  new Request(`${SITE}/api/assistant/${provider}/chat/completions`, {
    method: 'POST',
    headers: { 'x-forge-token': TOKEN, origin: SITE, authorization: 'Bearer fake' },
    body: JSON.stringify({ model: 'mistral-large-latest', max_tokens: 16000, messages: [], ...body }),
  });

test("reads a failed check's log, for whoever can write, without giving the token to the storage", async () => {
  const { d, calls } = stubs();
  const log = (path: string, init: RequestInit = {}) =>
    new Request(`${SITE}/api/assistant/log/${path}`, { ...init, headers: { 'x-forge-token': TOKEN, origin: SITE, ...init.headers } });
  const r = await relay(log('70'), KEYS, d);
  expect(r.status).toBe(200);
  expect(r.headers.get('content-type')).toBe('text/plain; charset=utf-8');
  expect(await r.text()).toBe(LOG);
  const github = calls.find((a) => a.url === 'https://api.github.com/repos/workshop/site/actions/jobs/70/logs')!;
  expect(github.init.redirect).toBe('manual');
  expect((github.init.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`);
  const storage = calls.find((a) => a.url.startsWith('https://logs.example/'))!;
  expect(JSON.stringify(storage.init)).not.toContain(TOKEN);

  expect((await relay(log('70', { headers: { 'x-forge-token': '' } }), KEYS, d)).status).toBe(401);
  expect((await relay(log('70', { method: 'POST', body: '{}' }), KEYS, d)).status).toBe(405);
  expect((await relay(log('../../repos'), KEYS, d)).status).toBe(404);
  expect((await relay(log('70', { headers: { origin: 'https://elsewhere.example' } }), KEYS, stubs('no').d)).status).toBe(403);
  expect((await relay(log('70'), KEYS, stubs('no').d)).status).toBe(401);
});

test('passes to a compatible provider, at its address, with its key', async () => {
  const { d, calls } = stubs('yes', COMPATIBLE);
  expect((await relay(chatRequest(), COMPATIBLE_KEYS, d)).status).toBe(200);
  const upstream = calls.find((a) => a.url === 'https://api.mistral.ai/v1/chat/completions')!;
  expect((upstream.init.headers as Record<string, string>).authorization).toBe('Bearer mistral-secret');

  const anthropicRequest = new Request(`${SITE}/api/assistant/compatible-anthropic/v1/messages`, {
    method: 'POST',
    headers: { 'x-forge-token': TOKEN, origin: SITE },
    body: JSON.stringify({ model: 'house-model', max_tokens: 4000, messages: [] }),
  });
  expect((await relay(anthropicRequest, COMPATIBLE_KEYS, d)).status).toBe(200);
  const upstream2 = calls.find((a) => a.url === 'https://api.example.test/anthropic/v1/messages')!;
  expect((upstream2.init.headers as Record<string, string>)['x-api-key']).toBe('compatible-secret');

  const state = new Request(`${SITE}/api/assistant/providers`, { headers: { 'x-forge-token': TOKEN } });
  expect(await (await relay(state, COMPATIBLE_KEYS, d)).json()).toEqual({ mistral: true, 'compatible-anthropic': true, 'plain-http': true });
});

test('refuses, in Chat Completions, an output without a cap, a kept copy, several replies, an address in the clear', async () => {
  const { d, calls } = stubs('yes', COMPATIBLE);
  const status = async (r: Request) => (await relay(r, COMPATIBLE_KEYS, d)).status;
  expect(await status(chatRequest({ max_tokens: undefined }))).toBe(400);
  expect(await status(chatRequest({ max_tokens: MAX_OUTPUT + 1 }))).toBe(400);
  expect(await status(chatRequest({ max_completion_tokens: MAX_OUTPUT + 1 }))).toBe(400);
  expect(await status(chatRequest({ store: true }))).toBe(400);
  expect(await status(chatRequest({ n: 2 }))).toBe(400);
  expect(await status(chatRequest({ model: 'claude-sonnet-5-5' }))).toBe(400);
  // A key is never sent over plain HTTP.
  expect(await status(chatRequest({ model: 'm' }, 'plain-http'))).toBe(500);
  expect(calls.filter((a) => !a.url.startsWith('https://api.github.com/'))).toEqual([]);
  // max_completion_tokens alone, as OpenAI's own Chat Completions takes it, and store: false are fine.
  expect(await status(chatRequest({ max_tokens: undefined, max_completion_tokens: 8000, store: false }))).toBe(200);
});

test('the list of providers in src/assistant/models.ts is consistent', () => {
  const ids = CONNECTIONS.map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const c of CONNECTIONS) {
    expect(c.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(c.id).not.toBe('providers');
    expect(c.url).toMatch(/^https:\/\/[^/]+(\/.*[^/])?$/);
    expect(c.key).toMatch(/^[A-Z][A-Z0-9_]*$/);
    expect(c.models.length).toBeGreaterThan(0);
  }
  const keys = choice().map((x) => x.key);
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys).toContain(DEFAULT_MODEL);
});

test('still takes the token under its former header, from a CMS page left open across the update', async () => {
  const { d } = stubs();
  const r = await relay(claude({}, { 'x-forge-token': '', 'x-github-token': TOKEN }), KEYS, d);
  expect(r.status).toBe(200);
});

test('on GitLab: asks the project for the token’s role, Developer at least, and has no log to fetch', async () => {
  const GITLAB_TOKEN = 'glpat-' + 'b'.repeat(26);
  const levels: Record<string, number> = {};
  const calls: string[] = [];
  const d: Dependencies = {
    forge: { kind: 'gitlab', repo: 'workshop/site' },
    async fetch(url, init) {
      calls.push(url);
      // Neither is a member through a group the project is shared with.
      if (url === 'https://gitlab.com/api/v4/user') return Response.json({ id: 1 });
      if (url.includes('/members/all/')) return Response.json({ message: '404 Not found' }, { status: 404 });
      if (url.startsWith('https://gitlab.com/api/v4/projects/')) {
        const level = levels[String((init.headers as Record<string, string>).authorization)];
        if (level === undefined) return new Response('{"message":"404 Project Not Found"}', { status: 404 });
        return Response.json({ permissions: { project_access: null, group_access: { access_level: level } } });
      }
      return new Response('event: message_start\ndata: {}\n\n', { headers: { 'content-type': 'text/event-stream' } });
    },
  };
  const ask = (token: string) => relay(claude({}, { 'x-forge-token': token }), KEYS, d);

  levels[`Bearer ${GITLAB_TOKEN}`] = 30;
  expect((await ask(GITLAB_TOKEN)).status).toBe(200);
  expect(calls[0]).toBe('https://gitlab.com/api/v4/projects/workshop%2Fsite');

  const reporter = 'glpat-' + 'c'.repeat(26);
  levels[`Bearer ${reporter}`] = 20;
  const refused = await ask(reporter);
  expect(refused.status).toBe(401);
  expect(((await refused.json()) as { error: string }).error).toContain('GitLab');

  expect((await ask('glpat-' + 'd'.repeat(26))).status).toBe(401);
  const log = await relay(new Request(`${SITE}/api/assistant/log/70`, { headers: { 'x-forge-token': GITLAB_TOKEN } }), KEYS, d);
  expect(log.status).toBe(404);
});

test('a role, from GitHub’s permissions or GitLab’s access levels', async () => {
  const github = (permissions: Record<string, boolean>): Dependencies => ({
    forge: { kind: 'github', repo: 'o/r' },
    fetch: async () => Response.json({ permissions }),
  });
  // shared: the level through a group the project is shared with, which only the list of every member gives.
  const gitlab = (level: number, shared?: number): Dependencies => ({
    forge: { kind: 'gitlab', repo: 'g/r', url: 'https://forge.example' },
    fetch: async (url) => {
      if (url === 'https://forge.example/api/v4/user') return Response.json({ id: 7 });
      if (url === 'https://forge.example/api/v4/projects/g%2Fr/members/all/7') {
        return shared === undefined ? Response.json({ message: '404 Not found' }, { status: 404 }) : Response.json({ access_level: shared });
      }
      expect(url).toBe('https://forge.example/api/v4/projects/g%2Fr');
      return Response.json({ permissions: { project_access: { access_level: level }, group_access: null } });
    },
  });
  expect(await roleOf(TOKEN, github({ pull: true }))).toBe('none');
  expect(await roleOf(TOKEN, github({ push: true }))).toBe('write');
  expect(await roleOf(TOKEN, github({ push: true, maintain: true }))).toBe('maintain');
  expect(await roleOf(TOKEN, github({ push: true, admin: true }))).toBe('maintain');
  expect(await roleOf(TOKEN, gitlab(20))).toBe('none');
  expect(await roleOf(TOKEN, gitlab(30))).toBe('write');
  expect(await roleOf(TOKEN, gitlab(40))).toBe('maintain');
  expect(await roleOf(TOKEN, gitlab(50))).toBe('maintain');
  expect(await roleOf(TOKEN, gitlab(0, 30))).toBe('write');
  expect(await roleOf(TOKEN, gitlab(10, 40))).toBe('maintain');
  expect(await roleOf(TOKEN, gitlab(0))).toBe('none');
});
