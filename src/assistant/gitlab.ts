// GitLab, as the Assistant tab uses it (forge.ts), through its REST API (v4): it reads the site's files on main, saves
// the drafts to a branch with a merge request, follows the pipeline that checks that branch (.gitlab-ci.yml), and
// publishing merges the merge request. The model's notes for the developer are issues. The token needs the « api » scope
// on the project, and the Developer role at least (Maintainer to publish, if main is protected as GitLab does by default).
//
// GitLab writes no git objects one by one: a commit is made in one request, from a list of actions on files. So a
// branch is kept equal to main with the drafts over it by comparing its files with main's, without forcing it.
import { site } from '../site';
import {
  ForgeError,
  LABEL,
  errorOf,
  forgeToken,
  toBase64,
  underFreeName,
  type Change,
  type Execution,
  type Forge,
  type Head,
  type Job,
  type Note,
  type PastPublication,
  type TreeEntry,
} from './forge';

/** A GitLab pipeline's or job's status, as a run's (Execution). */
function statusOf(s: string): Pick<Execution, 'status' | 'conclusion'> {
  if (s === 'success') return { status: 'completed', conclusion: 'success' };
  if (s === 'failed') return { status: 'completed', conclusion: 'failure' };
  if (s === 'canceled' || s === 'canceling') return { status: 'completed', conclusion: 'cancelled' };
  if (s === 'skipped') return { status: 'completed', conclusion: 'skipped' };
  if (s === 'running') return { status: 'in_progress', conclusion: null };
  // created, waiting_for_resource, preparing, pending, scheduled; manual waits for someone: neither runs.
  return { status: 'queued', conclusion: null };
}

/**
 * The part of a GitLab job's log that says what went wrong, for the model: its last 200 lines up to « ERROR: Job
 * failed », without colours or GitLab's section markers, about 15 000 characters at most.
 */
export function gitLabExcerpt(log: string): string {
  const lines = log
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/section_(start|end):\d+:[\w.-]+(\[[^\]]*\])?\r?/g, '')
        .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
        .replace(/\r/g, '')
        .trimEnd(),
    );
  let end = lines.findLastIndex((l) => l.startsWith('ERROR: Job failed'));
  if (end < 0) end = lines.length - 1;
  let output = lines.slice(Math.max(0, end - 200), end + 1).join('\n');
  if (output.length > 15_000) output = '…\n' + output.slice(-15_000);
  return output;
}

type MergeRequest = {
  iid: number;
  title: string;
  state: string;
  web_url: string;
  sha: string;
  source_branch: string;
  created_at: string;
  closed_at: string | null;
  merged_at: string | null;
  merge_commit_sha: string | null;
  squash_commit_sha: string | null;
};

/** Whether the token is no longer the one refused: the CMS renewed it, waited for when it is doing it. */
async function renewed(refused: string, token: () => string): Promise<boolean> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (locks) await locks.request('sveltia-cms.token-refresh', () => undefined);
  const now = token();
  return !!now && now !== refused;
}

export class GitLab implements Forge {
  constructor(private token: () => string = forgeToken) {}

  /** The project's API address: https://gitlab.com/api/v4/projects/group%2Fname, or a GitLab of its own (site.ts). */
  private get base(): string {
    const { url, repo } = site().forge;
    return `${url ?? 'https://gitlab.com'}/api/v4/projects/${encodeURIComponent(repo)}`;
  }

  private async request(path: string, init: RequestInit = {}, again = true): Promise<Response> {
    const token = this.token();
    const headers: Record<string, string> = { authorization: `Bearer ${token}` };
    if (init.body) headers['content-type'] = 'application/json';
    const r = await fetch(`${this.base}${path}`, { ...init, headers, cache: 'no-store' });
    // A GitLab sign-in lasts two hours: the CMS renews it, under this lock, when its own requests are refused. One it
    // renewed since (or is renewing) is taken. tuteur doesn't renew it itself, which would take the CMS's renewal from
    // it: a page loaded again has the CMS renew it (the signed-out message says so).
    if (r.status === 401 && again && (await renewed(token, this.token))) return this.request(path, init, false);
    if (!r.ok) throw await errorOf(r);
    return r;
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    return (await this.request(path, init)).json() as Promise<T>;
  }

  /** Every page of a list, GitLab giving the next one's number in x-next-page. */
  private async all<T>(path: string): Promise<T[]> {
    const out: T[] = [];
    for (let page = '1'; page; ) {
      const r = await this.request(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
      out.push(...((await r.json()) as T[]));
      page = r.headers.get('x-next-page') ?? '';
    }
    return out;
  }

  /** On GitLab, the files are listed from the commit itself. */
  async head(branch = 'main'): Promise<Head> {
    const r = await this.json<{ commit: { id: string } }>(`/repository/branches/${encodeURIComponent(branch)}`);
    return { commit: r.commit.id, tree: r.commit.id };
  }

  async tree(ref: string): Promise<TreeEntry[]> {
    const r = await this.all<{ id: string; path: string; type: string }>(`/repository/tree?recursive=true&ref=${encodeURIComponent(ref)}`);
    return r.filter((e) => e.type === 'blob').map((e) => ({ path: e.path, sha: e.id }));
  }

  async blob(sha: string): Promise<ArrayBuffer> {
    return (await this.request(`/repository/blobs/${sha}/raw`)).arrayBuffer();
  }

  /** A file's content for a commit action, as base64. */
  private async content(c: string | Blob | ArrayBuffer): Promise<{ content: string; encoding: 'base64' }> {
    return { content: await toBase64(typeof c === 'string' ? new TextEncoder().encode(c).buffer as ArrayBuffer : c), encoding: 'base64' };
  }

  async save(o: { branch: string; isNew: boolean; base: Head; message: string; changes: Change[] }): Promise<{ branch: string; commit: string }> {
    const onMain = new Map((await this.tree(o.base.commit)).map((f) => [f.path, f.sha]));
    const changed = new Map(o.changes.map((c) => [c.path, c.content]));
    if (o.isNew) {
      // A new branch from main: the changes, each created, updated or deleted as main has the file.
      const actions = await Promise.all(
        o.changes.map(async (c) =>
          c.content === null
            ? { action: 'delete', file_path: c.path }
            : { action: onMain.has(c.path) ? 'update' : 'create', file_path: c.path, ...(await this.content(c.content)) },
        ),
      );
      return underFreeName(
        o.branch,
        async (name) => {
          const r = await this.json<{ id: string }>('/repository/commits', {
            method: 'POST',
            body: JSON.stringify({ branch: name, start_sha: o.base.commit, commit_message: o.message, actions: actions.filter((a) => a.action !== 'delete' || onMain.has(a.file_path)) }),
          });
          return { branch: name, commit: r.id };
        },
        (e) => e instanceof ForgeError && e.status === 400 && /already exists/i.test(e.message),
      );
    }
    // An existing branch: what differs from main with the changes over it is brought in line, the rest left alone.
    const head = await this.head(o.branch);
    const onBranch = new Map((await this.tree(head.commit)).map((f) => [f.path, f.sha]));
    const actions: Record<string, string>[] = [];
    for (const [path, content] of changed) {
      if (content === null) {
        if (onBranch.has(path)) actions.push({ action: 'delete', file_path: path });
      } else actions.push({ action: onBranch.has(path) ? 'update' : 'create', file_path: path, ...(await this.content(content)) });
    }
    // Files the branch changed before and the drafts no longer do, or that main changed since: as on main.
    for (const path of new Set([...onMain.keys(), ...onBranch.keys()])) {
      if (changed.has(path) || onMain.get(path) === onBranch.get(path)) continue;
      const sha = onMain.get(path);
      if (sha === undefined) actions.push({ action: 'delete', file_path: path });
      else actions.push({ action: onBranch.has(path) ? 'update' : 'create', file_path: path, ...(await this.content(await this.blob(sha))) });
    }
    // GitLab has no check that the branch is still where it was read, as GitHub has: the branch is the Assistant's own.
    const r = await this.json<{ id: string }>('/repository/commits', {
      method: 'POST',
      body: JSON.stringify({ branch: o.branch, commit_message: o.message, actions }),
    });
    return { branch: o.branch, commit: r.id };
  }

  async openPullRequest(title: string, body: string, branch: string): Promise<{ number: number; link: string }> {
    const r = await this.json<MergeRequest>('/merge_requests', {
      method: 'POST',
      body: JSON.stringify({ source_branch: branch, target_branch: 'main', title, description: body, remove_source_branch: true }),
    });
    return { number: r.iid, link: r.web_url };
  }

  async notes(): Promise<Note[]> {
    const r = await this.json<{ iid: number; title: string; web_url: string }[]>(`/issues?labels=${LABEL}&state=opened&per_page=50`);
    return r.map((i) => ({ number: i.iid, title: i.title, link: i.web_url }));
  }

  /** GitLab makes the label the first time an issue names it. */
  async note(title: string, body: string): Promise<Note> {
    const r = await this.json<{ iid: number; web_url: string }>('/issues', {
      method: 'POST',
      body: JSON.stringify({ title, description: body, labels: LABEL }),
    });
    return { number: r.iid, title, link: r.web_url };
  }

  async publications(): Promise<PastPublication[]> {
    const r = await this.json<MergeRequest[]>('/merge_requests?state=all&order_by=created_at&sort=desc&per_page=30');
    return r
      .filter((m) => m.source_branch.startsWith('assistant/'))
      .slice(0, 8)
      .map((m) => ({
        number: m.iid,
        title: m.title,
        state: m.state === 'merged' ? 'published' : m.state === 'opened' ? 'open' : 'closed',
        when: m.merged_at ?? m.closed_at ?? m.created_at,
      }));
  }

  async pullRequest(number: number): Promise<{ isOpen: boolean; merged: boolean; sha: string }> {
    const r = await this.json<MergeRequest>(`/merge_requests/${number}`);
    return { isOpen: r.state === 'opened', merged: r.state === 'merged', sha: r.sha };
  }

  async merge(number: number, title: string, sha: string): Promise<string> {
    const r = await this.json<MergeRequest>(`/merge_requests/${number}/merge`, {
      method: 'PUT',
      body: JSON.stringify({ squash: true, squash_commit_message: `${title} (!${number})`, sha, should_remove_source_branch: true }),
    });
    // With a merge commit, main's head is that commit; with fast-forward, the squashed one.
    return r.merge_commit_sha ?? r.squash_commit_sha ?? '';
  }

  async executions(sha: string): Promise<Execution[]> {
    const r = await this.json<{ id: number; status: string; source?: string }[]>(`/pipelines?sha=${sha}&per_page=20`);
    return r.map((p) => ({ id: p.id, name: `pipeline #${p.id}`, ...statusOf(p.status) }));
  }

  async jobList(execution: number): Promise<Job[]> {
    const r = await this.json<{ id: number; name: string; status: string }[]>(`/pipelines/${execution}/jobs?per_page=50`);
    return r.map((j) => ({ id: j.id, name: j.name, conclusion: statusOf(j.status).conclusion, failed: [] }));
  }

  /** GitLab serves a job's log from its API, which the CMS may read: no relay needed. */
  async failure(job: number): Promise<string> {
    return gitLabExcerpt(await (await this.request(`/jobs/${job}/trace`)).text());
  }

  async cancel(number: number, branch: string): Promise<void> {
    await this.request(`/merge_requests/${number}`, { method: 'PUT', body: JSON.stringify({ state_event: 'close' }) });
    await this.request(`/repository/branches/${encodeURIComponent(branch)}`, { method: 'DELETE' });
  }

  async comments(number: number): Promise<string[]> {
    const r = await this.json<{ body: string }[]>(`/merge_requests/${number}/notes?per_page=50`);
    return r.map((c) => c.body ?? '');
  }
}
