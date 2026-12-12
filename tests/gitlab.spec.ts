import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
// The site, given to tuteur first, then the same site on GitLab.
import { workshop } from './site';
import { useSite } from '../src/site';
import { GitLab, gitLabExcerpt } from '../src/assistant/gitlab';
import { ForgeError } from '../src/assistant/forge';

// tuteur's GitLab client (src/assistant/gitlab.ts) against a stand-in for GitLab's API, kept in memory:
// branches, commits as whole lists of files, blobs, merge requests, issues, pipelines. No request leaves the test.

const API = 'https://gitlab.com/api/v4/projects/workshop%2Fsite';

const shaOf = (bytes: Uint8Array) => createHash('sha1').update(bytes).digest('hex');
const text = (s: string) => new TextEncoder().encode(s);

interface MergeRequest {
  iid: number;
  title: string;
  description: string;
  source_branch: string;
  state: 'opened' | 'merged' | 'closed';
  created_at: string;
  merged_at: string | null;
  closed_at: string | null;
  notes: string[];
}

/** GitLab, as far as the client uses it. Lists come two by two, to go through their pages. */
function fakeGitLab() {
  const blobs = new Map<string, Uint8Array>();
  const commits = new Map<string, { files: Map<string, string>; message: string }>();
  const branches = new Map<string, string>();
  const mergeRequests: MergeRequest[] = [];
  const issues: { iid: number; title: string; description: string; labels: string[] }[] = [];
  const pipelines: { id: number; sha: string; status: string; jobs: { id: number; name: string; status: string; trace: string }[] }[] = [];
  const requests: { method: string; path: string; body?: any }[] = [];
  let n = 0;

  const commit = (files: Map<string, string>, message: string) => {
    const id = createHash('sha1').update(`${++n}:${message}`).digest('hex');
    commits.set(id, { files, message });
    return id;
  };
  const put = (bytes: Uint8Array) => {
    const sha = shaOf(bytes);
    blobs.set(sha, bytes);
    return sha;
  };
  const json = (body: unknown, init: ResponseInit = {}) => Response.json(body, init);
  const refused = (status: number, message: string) => json({ message }, { status });

  branches.set(
    'main',
    commit(
      new Map([
        ['src/content/pages/de/home.yaml', put(text('title: Home (de)\n'))],
        ['src/content/pages/en/home.yaml', put(text('title: Home\n'))],
        ['src/styles/base.css', put(text('body { color: #1f1d1b; }\n'))],
      ]),
      'First commit',
    ),
  );

  async function handle(url: string, init: RequestInit = {}): Promise<Response> {
    expect(url.startsWith(`${API}/`)).toBe(true);
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer glpat-jeton');
    const u = new URL(url);
    const path = u.pathname.slice(new URL(API).pathname.length);
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ method, path: path + u.search, body });
    let m: RegExpMatchArray | null;

    if ((m = path.match(/^\/repository\/branches\/(.+)$/))) {
      const name = decodeURIComponent(m[1]);
      if (!branches.has(name)) return refused(404, '404 Branch Not Found');
      if (method === 'DELETE') return branches.delete(name), new Response(null, { status: 204 });
      return json({ name, commit: { id: branches.get(name) } });
    }
    if (path === '/repository/tree') {
      const files = [...commits.get(u.searchParams.get('ref')!)!.files].map(([p, id]) => ({ id, path: p, name: p.split('/').at(-1), type: 'blob' }));
      const all = [{ id: 'arbre', path: 'src', name: 'src', type: 'tree' }, ...files];
      const page = Number(u.searchParams.get('page') ?? 1);
      const next = page * 2 < all.length ? String(page + 1) : '';
      return json(all.slice((page - 1) * 2, page * 2), { headers: { 'x-next-page': next } });
    }
    if ((m = path.match(/^\/repository\/blobs\/(\w+)\/raw$/))) return new Response(blobs.get(m[1]) as BodyInit);
    if (path === '/repository/commits' && method === 'POST') {
      const exists = branches.has(body.branch);
      if (body.start_sha && exists) return refused(400, `A branch called '${body.branch}' already exists.`);
      if (!body.start_sha && !exists) return refused(400, `You can only create or edit files when you are on a branch`);
      const files = new Map(commits.get(body.start_sha ?? branches.get(body.branch))!.files);
      for (const a of body.actions) {
        const there = files.has(a.file_path);
        if ((a.action === 'create' && there) || (a.action !== 'create' && !there)) return refused(400, `A file ${a.file_path}: ${a.action} refused`);
        if (a.action === 'delete') files.delete(a.file_path);
        else files.set(a.file_path, put(Uint8Array.from(atob(a.content), (c) => c.charCodeAt(0))));
      }
      const id = commit(files, body.commit_message);
      branches.set(body.branch, id);
      return json({ id }, { status: 201 });
    }
    if (path === '/merge_requests' && method === 'POST') {
      const r: MergeRequest = {
        iid: mergeRequests.length + 1,
        title: body.title,
        description: body.description,
        source_branch: body.source_branch,
        state: 'opened',
        created_at: '2026-12-12T03:00:00Z',
        merged_at: null,
        closed_at: null,
        notes: [],
      };
      mergeRequests.push(r);
      return json({ ...r, web_url: `https://gitlab.com/workshop/site/-/merge_requests/${r.iid}`, sha: branches.get(r.source_branch) }, { status: 201 });
    }
    if (path === '/merge_requests') return json(mergeRequests.toReversed());
    if ((m = path.match(/^\/merge_requests\/(\d+)(\/merge|\/notes)?$/))) {
      const r = mergeRequests[Number(m[1]) - 1];
      if (m[2] === '/notes') return json(r.notes.map((b) => ({ body: b })));
      if (m[2] === '/merge') {
        if (body.sha !== branches.get(r.source_branch)) return refused(409, 'SHA does not match HEAD of source branch');
        const id = commit(new Map(commits.get(branches.get(r.source_branch)!)!.files), body.squash_commit_message);
        branches.set('main', id);
        if (body.should_remove_source_branch) branches.delete(r.source_branch);
        Object.assign(r, { state: 'merged', merged_at: '2026-12-12T04:00:00Z' });
        return json({ ...r, merge_commit_sha: null, squash_commit_sha: id });
      }
      if (method === 'PUT' && body.state_event === 'close') Object.assign(r, { state: 'closed', closed_at: '2026-12-12T05:00:00Z' });
      return json({ ...r, sha: branches.get(r.source_branch) ?? '' });
    }
    if (path === '/issues' && method === 'POST') {
      const i = { iid: issues.length + 1, title: body.title, description: body.description, labels: String(body.labels).split(',') };
      issues.push(i);
      return json({ ...i, web_url: `https://gitlab.com/workshop/site/-/issues/${i.iid}` }, { status: 201 });
    }
    if (path === '/issues') {
      const label = u.searchParams.get('labels')!;
      return json(issues.filter((i) => i.labels.includes(label)).map((i) => ({ ...i, web_url: `https://gitlab.com/workshop/site/-/issues/${i.iid}` })));
    }
    if (path === '/pipelines') return json(pipelines.filter((p) => p.sha === u.searchParams.get('sha')).map(({ id, sha, status }) => ({ id, sha, status })));
    if ((m = path.match(/^\/pipelines\/(\d+)\/jobs$/))) return json(pipelines.find((p) => p.id === Number(m![1]))!.jobs);
    if ((m = path.match(/^\/jobs\/(\d+)\/trace$/))) {
      return new Response(pipelines.flatMap((p) => p.jobs).find((j) => j.id === Number(m![1]))!.trace);
    }
    return refused(404, `404 Not Found: ${method} ${path}`);
  }

  const files = (ref: string) => {
    const c = commits.get(branches.get(ref) ?? ref)!;
    return Object.fromEntries([...c.files].map(([p, sha]) => [p, new TextDecoder().decode(blobs.get(sha))]));
  };
  return { handle, branches, commits, mergeRequests, issues, pipelines, requests, files, put, commit };
}

let gitlab: ReturnType<typeof fakeGitLab>;
const realFetch = globalThis.fetch;

test.beforeEach(() => {
  useSite({ ...workshop, forge: { kind: 'gitlab', repo: 'workshop/site' } });
  gitlab = fakeGitLab();
  globalThis.fetch = ((url: string, init?: RequestInit) => gitlab.handle(String(url), init)) as typeof fetch;
});
test.afterEach(() => {
  globalThis.fetch = realFetch;
  useSite(workshop);
});

const client = () => new GitLab(() => 'glpat-jeton');

test('reads main: its commit, every file through the pages of the list, a file’s bytes', async () => {
  const g = client();
  const head = await g.head();
  expect(head.commit).toBe(gitlab.branches.get('main'));
  expect(head.tree).toBe(head.commit);
  const tree = await g.tree(head.tree);
  expect(tree.map((f) => f.path).sort()).toEqual(['src/content/pages/de/home.yaml', 'src/content/pages/en/home.yaml', 'src/styles/base.css']);
  const home = tree.find((f) => f.path === 'src/content/pages/de/home.yaml')!;
  expect(new TextDecoder().decode(await g.blob(home.sha))).toBe('title: Home (de)\n');
  expect(gitlab.requests.filter((r) => r.path.startsWith('/repository/tree')).length).toBe(2);
});

test('saves the drafts to a new branch, under another name if it is taken, then keeps it equal to main with the drafts', async () => {
  const g = client();
  const main = await g.head();
  gitlab.branches.set('assistant/titre', main.commit);
  const first = await g.save({
    branch: 'assistant/titre',
    isNew: true,
    base: main,
    message: 'Change the title',
    changes: [
      { path: 'src/content/pages/de/home.yaml', content: 'title: Welcome (de)\n' },
      { path: 'src/assets/photos/cave.jpg', content: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x80])]) },
      { path: 'src/styles/base.css', content: null },
    ],
  });
  expect(first.branch).toBe('assistant/titre-2');
  expect(first.commit).toBe(gitlab.branches.get('assistant/titre-2'));
  const saved = gitlab.files('assistant/titre-2');
  expect(saved['src/content/pages/de/home.yaml']).toBe('title: Welcome (de)\n');
  expect(saved['src/styles/base.css']).toBeUndefined();
  const photo = gitlab.commits.get(first.commit)!.files.get('src/assets/photos/cave.jpg')!;
  expect(photo).toBe(shaOf(new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x80])));

  // Meanwhile main changes; the next save leaves out the photo and the stylesheet, and changes the English title.
  const files = new Map(gitlab.commits.get(main.commit)!.files);
  files.set('src/content/pages/en/home.yaml', gitlab.put(text('title: Home!\n')));
  files.set('src/content/pages/de/contact.yaml', gitlab.put(text('title: Contact\n')));
  gitlab.branches.set('main', gitlab.commit(files, 'Saved in the CMS'));
  const later = await g.save({
    branch: 'assistant/titre-2',
    isNew: false,
    base: await g.head(),
    message: 'Change the title, in English too',
    changes: [
      { path: 'src/content/pages/de/home.yaml', content: 'title: Welcome (de)\n' },
      { path: 'src/content/pages/en/home.yaml', content: 'title: Welcome\n' },
    ],
  });
  expect(later.branch).toBe('assistant/titre-2');
  expect(gitlab.files('assistant/titre-2')).toEqual({
    'src/content/pages/de/home.yaml': 'title: Welcome (de)\n',
    'src/content/pages/en/home.yaml': 'title: Welcome\n',
    'src/content/pages/de/contact.yaml': 'title: Contact\n',
    'src/styles/base.css': 'body { color: #1f1d1b; }\n',
  });
  // Without force: the branch moved on from its own last commit.
  const last = gitlab.requests.filter((r) => r.path === '/repository/commits').at(-1)!;
  expect(last.body.start_sha).toBeUndefined();
  expect(last.body.force).toBeUndefined();
});

test('a merge request: opened, followed, merged as one commit on main; or closed with its branch', async () => {
  const g = client();
  const main = await g.head();
  const { branch, commit } = await g.save({ branch: 'assistant/a', isNew: true, base: main, message: 'A', changes: [{ path: 'a.txt', content: 'a' }] });
  const mr = await g.openPullRequest('Add a', 'For Lou', branch);
  expect(mr).toEqual({ number: 1, link: 'https://gitlab.com/workshop/site/-/merge_requests/1' });
  expect(await g.pullRequest(1)).toEqual({ isOpen: true, merged: false, sha: commit });

  gitlab.mergeRequests[0].notes.push('Preview: https://assistant-a-workshop.example.workers.dev');
  expect(await g.comments(1)).toEqual(['Preview: https://assistant-a-workshop.example.workers.dev']);

  await expect(g.merge(1, 'Add a', 'autre')).rejects.toBeInstanceOf(ForgeError);
  const onMain = await g.merge(1, 'Add a', commit);
  expect(onMain).toBe(gitlab.branches.get('main'));
  expect(gitlab.commits.get(onMain)!.message).toBe('Add a (!1)');
  expect(gitlab.branches.has(branch)).toBe(false);
  expect(await g.pullRequest(1)).toMatchObject({ isOpen: false, merged: true });

  const second = await g.save({ branch: 'assistant/b', isNew: true, base: await g.head(), message: 'B', changes: [{ path: 'b.txt', content: 'b' }] });
  await g.openPullRequest('Add b', '', second.branch);
  await g.cancel(2, second.branch);
  expect(gitlab.branches.has(second.branch)).toBe(false);
  expect(await g.publications()).toEqual([
    { number: 2, title: 'Add b', state: 'closed', when: '2026-12-12T05:00:00Z' },
    { number: 1, title: 'Add a', state: 'published', when: '2026-12-12T04:00:00Z' },
  ]);
});

test('the pipeline of a commit as checks, and what a failed job’s log says', async () => {
  const g = client();
  const trace = [
    '\x1b[0Ksection_start:1765000000:step_script\r\x1b[0K\x1b[0K\x1b[36;1mExecuting "step_script" stage\x1b[0;m',
    '$ npm run build',
    '\x1b[31mError: a page lost the health warning\x1b[0m',
    'section_end:1765000060:step_script\r\x1b[0K',
    '\x1b[31;1mERROR: Job failed: exit code 1\x1b[0;m',
    '',
  ].join('\n');
  gitlab.pipelines.push(
    { id: 7, sha: 'abc', status: 'running', jobs: [{ id: 70, name: 'build', status: 'running', trace: '' }] },
    { id: 8, sha: 'def', status: 'failed', jobs: [{ id: 80, name: 'build', status: 'failed', trace }, { id: 81, name: 'test', status: 'skipped', trace: '' }] },
  );
  expect(await g.executions('abc')).toEqual([{ id: 7, name: 'pipeline #7', status: 'in_progress', conclusion: null }]);
  expect(await g.executions('def')).toEqual([{ id: 8, name: 'pipeline #8', status: 'completed', conclusion: 'failure' }]);
  expect(await g.jobList(8)).toEqual([
    { id: 80, name: 'build', conclusion: 'failure', failed: [] },
    { id: 81, name: 'test', conclusion: 'skipped', failed: [] },
  ]);
  const said = await g.failure(80);
  expect(said).toContain('$ npm run build\nError: a page lost the health warning');
  expect(said).toMatch(/ERROR: Job failed: exit code 1$/);
  expect(said).not.toMatch(/\x1b|section_/);
  expect(gitLabExcerpt('a\nb')).toBe('a\nb');
});

test('notes for the developer: issues labelled assistant', async () => {
  const g = client();
  expect(await g.notes()).toEqual([]);
  const n = await g.note('Add a field', 'Lou asked for it.');
  expect(n).toEqual({ number: 1, title: 'Add a field', link: 'https://gitlab.com/workshop/site/-/issues/1' });
  expect(gitlab.issues[0].labels).toEqual(['assistant']);
  expect(await g.notes()).toEqual([n]);
});

test('GitLab’s refusals, as the owner reads them', async () => {
  const g = new GitLab(() => 'glpat-jeton');
  globalThis.fetch = (async () => Response.json({ message: '401 Unauthorized' }, { status: 401 })) as typeof fetch;
  const e = await g.head().catch((x) => x);
  expect(e).toBeInstanceOf(ForgeError);
  expect(e.permanent).toBe(true);
  expect(e.message).toContain('GitLab');
});

test('a sign-in the CMS renewed since a request was refused: the request is made again with it, once', async () => {
  let token = 'glpat-ancien';
  const g = new GitLab(() => token);
  const seen: string[] = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    const auth = (init?.headers as Record<string, string>).authorization;
    seen.push(auth);
    // The CMS renews the sign-in while the first request is on its way.
    if (auth === 'Bearer glpat-ancien') {
      token = 'glpat-nouveau';
      return Response.json({ message: '401 Unauthorized' }, { status: 401 });
    }
    return Response.json({ commit: { id: 'abc' } });
  }) as typeof fetch;
  await g.head();
  expect(seen).toEqual(['Bearer glpat-ancien', 'Bearer glpat-nouveau']);

  // Not renewed: refused, without asking again.
  seen.length = 0;
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    seen.push((init?.headers as Record<string, string>).authorization);
    return Response.json({ message: '401 Unauthorized' }, { status: 401 });
  }) as typeof fetch;
  expect(await g.head().catch((x) => x)).toBeInstanceOf(ForgeError);
  expect(seen).toEqual(['Bearer glpat-nouveau']);
});
