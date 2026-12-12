// GitHub, as the Assistant tab uses it (forge.ts): it reads the site's files on main, saves the drafts to a branch with a
// pull request, follows the GitHub Actions run that checks that branch, and publishing merges the pull request. The
// model's notes for the developer are issues. The token needs, on this repository: Contents (read and write), Pull
// requests (read and write), Actions (read) and Issues (read and write). The checks are read through Actions, not the
// Checks API, which fine-grained tokens can't use. README « L'Assistant ».
import { site } from '../site';
import { words } from './i18n';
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

/**
 * The part of a GitHub Actions log that says what went wrong, for the model: the output of the step that failed, up to
 * GitHub's « Process completed with exit code … » (its last 200 lines at most), after the error lines found earlier;
 * without timestamps or colours, and about 15 000 characters at most.
 */
export function excerpt(log: string): string {
  const lines = log.split(/\r?\n/).map((l) =>
    l
      .replace(/^\uFEFF?\d{4}-\d{2}-\d{2}T[\d:.]+Z ?/, '')
      .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
      .trimEnd(),
  );
  const error = (l: string) => l.startsWith('##[error]');
  let end = lines.findIndex((l) => error(l) && l.includes('Process completed with exit code'));
  if (end < 0) end = lines.findLastIndex(error);
  if (end < 0) end = lines.length - 1;
  // A step's log opens with « ##[group]Run <command> » and the settings it ran with, up to « ##[endgroup] ».
  const step = lines.findLastIndex((l, i) => i < end && l.startsWith('##[group]Run '));
  const header = step < 0 ? -1 : lines.findIndex((l, i) => i > step && i < end && l === '##[endgroup]');
  const start = Math.max(header + 1, step + 1, end - 200);
  const before = lines.filter((l, i) => i < start && error(l)).slice(-20);
  let output = lines.slice(start, end + 1).join('\n');
  if (output.length > 12_000) output = '…\n' + output.slice(-12_000);
  return [...before, output].join('\n').slice(-15_000);
}

export class GitHub implements Forge {
  /** The token is read at each request: signing in to the CMS again is picked up at once. */
  constructor(private token: () => string = forgeToken) {}

  private async request(path: string, init: RequestInit = {}, accept = 'application/vnd.github+json'): Promise<Response> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.token()}`,
      accept,
      'x-github-api-version': '2022-11-28',
    };
    if (init.body) headers['content-type'] = 'application/json';
    const r = await fetch(`${site().forge.url ?? 'https://api.github.com'}/repos/${site().forge.repo}${path}`, { ...init, headers: headers, cache: 'no-store' });
    if (!r.ok) throw await errorOf(r);
    return r;
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    return (await this.request(path, init)).json() as Promise<T>;
  }

  /** The last commit of a branch, and its tree. */
  async head(branch = 'main'): Promise<Head> {
    const ref = await this.json<{ object: { sha: string } }>(`/git/ref/heads/${branch}`);
    const commit = await this.json<{ tree: { sha: string } }>(`/git/commits/${ref.object.sha}`);
    return { commit: ref.object.sha, tree: commit.tree.sha };
  }

  /** Every file of a tree. */
  async tree(sha: string): Promise<TreeEntry[]> {
    const r = await this.json<{ tree: (TreeEntry & { type: string })[]; truncated: boolean }>(`/git/trees/${sha}?recursive=1`);
    return r.tree.filter((e) => e.type === 'blob').map(({ path, sha, size }) => ({ path, sha, size }));
  }

  /** A file's bytes, by its blob. */
  async blob(sha: string): Promise<ArrayBuffer> {
    return (await this.request(`/git/blobs/${sha}`, {}, 'application/vnd.github.raw+json')).arrayBuffer();
  }

  private async createBlob(content: string | Blob): Promise<string> {
    const body =
      typeof content === 'string' ? { content: content, encoding: 'utf-8' } : { content: await toBase64(content), encoding: 'base64' };
    return (await this.json<{ sha: string }>('/git/blobs', { method: 'POST', body: JSON.stringify(body) })).sha;
  }

  /** A tree made of `base` with these files changed; `sha: null` removes one. */
  private async createTree(base: string, files: { path: string; sha: string | null }[]): Promise<string> {
    const tree = files.map((f) => ({ path: f.path, mode: '100644', type: 'blob', sha: f.sha }));
    return (await this.json<{ sha: string }>('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: base, tree }) })).sha;
  }

  private async createCommit(message: string, tree: string, parent: string): Promise<string> {
    const body = { message, tree: tree, parents: [parent] };
    return (await this.json<{ sha: string }>('/git/commits', { method: 'POST', body: JSON.stringify(body) })).sha;
  }

  private async createBranch(branch: string, sha: string): Promise<void> {
    await this.request('/git/refs', { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha }) });
  }

  /** Moves a branch forward only: GitHub refuses if someone else has pushed to it meanwhile. */
  private async advanceBranch(branch: string, sha: string): Promise<void> {
    await this.request(`/git/refs/heads/${branch}`, { method: 'PATCH', body: JSON.stringify({ sha, force: false }) });
  }

  /** Main's tree with the changes over it, as a commit on the branch: a new one from main, or after its last commit. */
  async save(o: { branch: string; isNew: boolean; base: Head; message: string; changes: Change[] }): Promise<{ branch: string; commit: string }> {
    const files = await Promise.all(o.changes.map(async (c) => ({ path: c.path, sha: c.content === null ? null : await this.createBlob(c.content) })));
    const tree = await this.createTree(o.base.tree, files);
    if (o.isNew) {
      const commit = await this.createCommit(o.message, tree, o.base.commit);
      const branch = await underFreeName(
        o.branch,
        async (name) => (await this.createBranch(name, commit), name),
        (e) => e instanceof ForgeError && e.status === 422,
      );
      return { branch, commit };
    }
    const head = await this.head(o.branch);
    const commit = await this.createCommit(o.message, tree, head.commit);
    await this.advanceBranch(o.branch, commit);
    return { branch: o.branch, commit };
  }

  async openPullRequest(title: string, body: string, branch: string): Promise<{ number: number; link: string }> {
    const r = await this.json<{ number: number; html_url: string }>('/pulls', {
      method: 'POST',
      body: JSON.stringify({ title: title, body: body, head: branch, base: 'main' }),
    });
    return { number: r.number, link: r.html_url };
  }

  /** The notes for the developer still open: issues labelled « assistant », newest first. */
  async notes(): Promise<Note[]> {
    const r = await this.json<{ number: number; title: string; html_url: string; pull_request?: unknown }[]>(
      `/issues?labels=${LABEL}&state=open&per_page=50`,
    );
    return r.filter((i) => !i.pull_request).map((i) => ({ number: i.number, title: i.title, link: i.html_url }));
  }

  /** Opens a note for the developer: an issue labelled « assistant », the label made the first time. */
  async note(title: string, body: string): Promise<Note> {
    if (!this.label) {
      try {
        await this.request(`/labels/${LABEL}`);
      } catch (e) {
        if (!(e instanceof ForgeError && e.status === 404)) throw e;
        await this.request('/labels', {
          method: 'POST',
          body: JSON.stringify({ name: LABEL, color: '7b2d26', description: 'Noted by the CMS Assistant for the developer' }),
        });
      }
      this.label = true;
    }
    const r = await this.json<{ number: number; html_url: string }>('/issues', {
      method: 'POST',
      body: JSON.stringify({ title: title, body: body, labels: [LABEL] }),
    });
    return { number: r.number, title, link: r.html_url };
  }
  private label = false;

  /**
   * The Assistant's latest publications, newest first: its pull requests (branches assistant/…, publication.svelte.ts),
   * open, merged into main or closed without being merged.
   */
  async publications(): Promise<PastPublication[]> {
    const r = await this.json<
      { number: number; title: string; state: string; created_at: string; closed_at: string | null; merged_at: string | null; head: { ref: string } }[]
    >('/pulls?state=all&sort=created&direction=desc&per_page=30');
    return r
      .filter((p) => p.head.ref.startsWith('assistant/'))
      .slice(0, 8)
      .map((p) => ({
        number: p.number,
        title: p.title,
        state: p.merged_at ? 'published' : p.state === 'open' ? 'open' : 'closed',
        when: p.merged_at ?? p.closed_at ?? p.created_at,
      }));
  }

  /** A pull request as it is now: still open, merged, and the last commit of its branch. */
  async pullRequest(number: number): Promise<{ isOpen: boolean; merged: boolean; sha: string }> {
    const r = await this.json<{ state: string; merged: boolean; head: { sha: string } }>(`/pulls/${number}`);
    return { isOpen: r.state === 'open', merged: r.merged, sha: r.head.sha };
  }

  /**
   * Squashes the pull request into one commit on main, as long as its branch is still at `sha`. Returns that commit,
   * which the site's build names in /version.txt once it is online.
   */
  async merge(number: number, title: string, sha: string): Promise<string> {
    const r = await this.json<{ sha?: string }>(`/pulls/${number}/merge`, {
      method: 'PUT',
      body: JSON.stringify({ merge_method: 'squash', commit_title: `${title} (#${number})`, sha }),
    });
    return r.sha ?? '';
  }

  /** The workflow runs on a commit, once GitHub has started them. */
  async executions(sha: string): Promise<Execution[]> {
    const r = await this.json<{ workflow_runs: any[] }>(`/actions/runs?head_sha=${sha}&per_page=20`);
    return r.workflow_runs.map((x) => ({
      id: x.id,
      name: x.name ?? '',
      status: x.status === 'completed' ? 'completed' : x.status === 'in_progress' ? 'in_progress' : 'queued',
      conclusion: x.conclusion,
    }));
  }

  async jobList(execution: number): Promise<Job[]> {
    const r = await this.json<{ jobs: any[] }>(`/actions/runs/${execution}/jobs?per_page=20`);
    return r.jobs.map((t) => ({
      id: t.id,
      name: t.name ?? '',
      conclusion: t.conclusion,
      failed: (t.steps ?? []).filter((e: any) => e.conclusion === 'failure').map((e: any) => e.name),
    }));
  }

  /** What a failed job's log says, through the site's relay (relay.ts): GitHub serves it from an address the CMS may not read. */
  async failure(job: number): Promise<string> {
    const r = await fetch(`/api/assistant/log/${job}`, { headers: { 'x-forge-token': this.token() }, cache: 'no-store' });
    if (!r.ok) throw new ForgeError(r.status, words.forge.log);
    return excerpt(await r.text());
  }

  /** Closes a pull request without merging it, and deletes its branch (its Preview goes with it). */
  async cancel(number: number, branch: string): Promise<void> {
    await this.request(`/pulls/${number}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed' }) });
    await this.request(`/git/refs/heads/${branch}`, { method: 'DELETE' });
  }

  /** The comments on a pull request: Cloudflare posts the Preview's address there. */
  async comments(number: number): Promise<string[]> {
    const r = await this.json<{ body: string }[]>(`/issues/${number}/comments?per_page=50`);
    return r.map((c) => c.body ?? '');
  }
}
