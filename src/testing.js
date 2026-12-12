



import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';


/** Every file under a folder, by its path from the repository root. */
export function listFiles(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(join(folder, e.name)) : [join(folder, e.name)],
  );
}

/**
 * Opens the CMS (/admin/, or /admin on a site whose addresses have no trailing slash) on Sveltia's test backend, filled
 * with the files of `folders`: no forge, nothing saved. The browser's locale decides Sveltia's language: the buttons
 * named here are French (`test.use({ locale: 'fr-FR' })`).
 */
export async function openCms(page, folders = ['src/content', 'src/assets']) {
  const files = folders.flatMap((f) => listFiles(f));
  await page.route('**/__depot/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/__depot\//, ''));
    return path === 'manifest.json' ? route.fulfill({ json: { files } }) : route.fulfill({ path });
  });
  await page.route(/\/admin\/config\.yml/, (route) =>
    route.fulfill({
      contentType: 'text/yaml',
      body: readFileSync('public/admin/config.yml', 'utf8').replace(/^backend:\n(?: {2}.*\n)+/m, 'backend:\n  name: test-repo\n'),
    }),
  );
  const address = (await page.request.get('/admin/', { maxRedirects: 0 })).ok() ? '/admin/' : '/admin';
  await page.route(address === '/admin/' ? /\/admin\/$/ : /\/admin$/, async (route) => {
    const answer = await route.fetch();
    const html = (await answer.text()).replace('<head>', '<head><link rel="cms-seed-url" href="/__depot/manifest.json">');
    return route.fulfill({ response: answer, body: html });
  });
  await page.goto(address);
  await page.getByRole('button', { name: 'Lancer la démo' }).click();
  await page.getByRole('button', { name: 'Commencer' }).click();
}

/**
 * The site's forge, answering what the « Assistant » tab reads as it starts (main's files, past publications, notes)
 * from the repository's files on disk. Anything else is a 404 the test sees in the tab. Returns the requests made.
 */
export async function fakeForge(page, forge, files) {
  const listed = files.map((path) => ({ path, sha: createHash('sha1').update(path).digest('hex') }));
  const byHash = (sha) => listed.find((f) => f.sha === sha);
  const calls = [];
  const gitlab = forge.kind === 'gitlab';
  const api = gitlab
    ? `${forge.url ?? 'https://gitlab.com'}/api/v4/projects/${encodeURIComponent(forge.repo)}`
    : `${forge.url ?? 'https://api.github.com'}/repos/${forge.repo}`;
  await page.route(`${api}/**`, (route) => {
    const r = route.request();
    const path = new URL(r.url()).pathname.slice(new URL(api).pathname.length);
    calls.push(`${r.method()} ${path}`);
    const json = (o, status = 200, headers = {}) => route.fulfill({ status, json: o, headers });
    let m;
    if (gitlab) {
      if (path === '/repository/branches/main') return json({ commit: { id: 'c0ffee' } });
      if (path === '/repository/tree') return json(listed.map((f) => ({ path: f.path, id: f.sha, type: 'blob' })), 200, { 'x-next-page': '' });
      if ((m = path.match(/^\/repository\/blobs\/([0-9a-f]{40})\/raw$/)) && byHash(m[1])) return route.fulfill({ body: readFileSync(byHash(m[1]).path) });
      if (path === '/merge_requests' || path === '/issues') return json([]);
    } else {
      if (path === '/git/ref/heads/main') return json({ object: { sha: 'c0ffee' } });
      if (path === '/git/commits/c0ffee') return json({ tree: { sha: 'tree0' } });
      if (path === '/git/trees/tree0') {
        const tree = listed.map((f) => ({ path: f.path, sha: f.sha, type: 'blob', size: readFileSync(f.path).length }));
        return json({ tree, truncated: false });
      }
      if ((m = path.match(/^\/git\/blobs\/([0-9a-f]{40})$/)) && byHash(m[1])) return route.fulfill({ body: readFileSync(byHash(m[1]).path) });
      if (path === '/pulls' || path === '/issues') return json([]);
    }
    return json({ message: `Not in the test: ${r.method()} ${path}` }, 404);
  });
  return calls;
}

/**
 * The relay, replaced by a model whose replies the test gives, one per request, as streams (sseAnthropic), and the role
 * of the person signed in. Returns the requests' bodies.
 */
export async function fakeModel(page, replies, role = 'write') {
  const bodies = [];
  await page.route('**/api/assistant/providers', (route) =>
    route.fulfill({ json: { anthropic: true, openai: false }, headers: { 'x-forge-role': role } }),
  );
  await page.route('**/api/assistant/anthropic/v1/messages', (route) => {
    bodies.push(route.request().postDataJSON());
    const body = replies.shift();
    return body
      ? route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body })
      : route.fulfill({ status: 500, headers: { 'x-should-retry': 'false' }, json: { error: 'No reply left in the test.' } });
  });
  return bodies;
}

/** Signs in to the forge, as far as the « Assistant » tab is concerned, and opens it. */
export async function openAssistant(page, me = { login: 'owner', name: '' }) {
  await page.evaluate((me) => {
    const u = JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}');
    localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...u, ...me, token: 'test-token' }));
  }, me);
  await page.evaluate(() => (location.hash = '#/pages/assistant'));
  await page.getByRole('log', { name: 'Messages' }).waitFor({ timeout: 20_000 });
}

/** Sends a message to the Assistant. */
export async function send(page, text) {
  await page.getByRole('textbox', { name: 'Votre message' }).fill(text);
  await page.getByRole('button', { name: 'Envoyer' }).click();
}

/** The Assistant's preview frame. */
export const assistantPreview = (page) => page.frameLocator('iframe[title="Aperçu de la page avec les modifications"]');

 

/** A model's reply in the Messages API's streaming format: text, or a tool call. */
export function sseAnthropic(blocks) {
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  let s = ev('message_start', {
    message: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } },
  });
  blocks.forEach((b, index) => {
    if ('text' in b) {
      s += ev('content_block_start', { index, content_block: { type: 'text', text: '' } });
      s += ev('content_block_delta', { index, delta: { type: 'text_delta', text: b.text } });
    } else {
      s += ev('content_block_start', { index, content_block: { type: 'tool_use', id: b.id, name: b.tool, input: {} } });
      s += ev('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.entry) } });
    }
    s += ev('content_block_stop', { index });
  });
  const end = blocks.some((b) => 'tool' in b) ? 'tool_use' : 'end_turn';
  s += ev('message_delta', { delta: { stop_reason: end, stop_sequence: null }, usage: { output_tokens: 10 } });
  return s + ev('message_stop', {});
}
