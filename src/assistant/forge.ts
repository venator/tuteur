// Where the site's repository lives, as the Assistant tab uses it: GitHub or GitLab (site.ts, forge), with the owner's
// own sign-in to the CMS (Sveltia keeps it in localStorage). The tab reads the site's files on main, saves the drafts to a
// branch with a pull request (a merge request on GitLab), follows the checks run on that branch, and publishing merges
// it. The model's notes for the developer are issues. Each forge has its file, github.ts and gitlab.ts; forges.ts
// gives the site's.
import { site } from '../site';
import { words } from './i18n';

export class ForgeError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Trying again won't help: the sign-in or the token's permissions need fixing. */
    public permanent = false,
  ) {
    super(message);
  }
}

/** The owner's token, as Sveltia stores it while they are signed in (« sveltia-cms.user »), with GitHub as with GitLab. */
export function forgeToken(): string {
  try {
    return JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}')?.token ?? '';
  } catch {
    return '';
  }
}

/** Who is signed in, as Sveltia keeps it from the forge: their login and their name (or none, read before signing in). */
export function signedIn(): { login: string; name: string } {
  try {
    const u = JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}') as { login?: string; name?: string };
    return { login: u?.login ?? '', name: u?.name ?? '' };
  } catch {
    return { login: '', name: '' };
  }
}

/** The forge's name, as people read it: GitHub, GitLab. */
export const forgeName = (): string => (site().forge.kind === 'gitlab' ? 'GitLab' : 'GitHub');

/** A note of the Assistant's for the developer: an issue. */
export interface Note {
  number: number;
  title: string;
  link: string;
}

/** The label of those issues. */
export const LABEL = 'assistant';

/** A file of the repository at a commit; `size` when the forge gives it (GitHub does, GitLab doesn't). */
export interface TreeEntry {
  path: string;
  sha: string;
  size?: number;
}

/** A run of the site's checks on a commit: a GitHub Actions workflow run, a GitLab pipeline. */
export interface Execution {
  id: number;
  name: string;
  /** queued, in_progress… then completed. */
  status: 'queued' | 'in_progress' | 'completed';
  /** Once completed: success, failure, cancelled, skipped… */
  conclusion: string | null;
}

/** A job of a run, with the names of its steps that failed (GitLab's jobs have no steps). */
export interface Job {
  id: number;
  name: string;
  conclusion: string | null;
  failed: string[];
}

/** A publication of the Assistant's, as the forge has it. */
export interface PastPublication {
  number: number;
  title: string;
  /** Still open, merged into main (published), or closed without being merged. */
  state: 'open' | 'published' | 'closed';
  /** When it was published or closed, or opened if it is still open: an ISO date. */
  when: string;
}

/** A change to save: a file's new content, or null to delete it. */
export interface Change {
  path: string;
  content: string | Blob | null;
}

/** Main as it was read: its last commit, and what the forge lists its files from (a tree on GitHub, the commit on GitLab). */
export interface Head {
  commit: string;
  tree: string;
}

export interface Forge {
  /** The last commit of a branch. */
  head(branch?: string): Promise<Head>;
  /** Every file at a commit, from head()'s `tree`. */
  tree(tree: string): Promise<TreeEntry[]>;
  /** A file's bytes, by its sha. */
  blob(sha: string): Promise<ArrayBuffer>;
  /**
   * Saves main's files with `changes` over them, so that the branch holds exactly what publishing would put online. A
   * new branch starts from main (`base`), under `branch` or, if that name is taken, `branch-2`…; an existing one moves
   * forward, refused if someone else has written to it meanwhile. Returns the branch and the commit.
   */
  save(o: { branch: string; isNew: boolean; base: Head; message: string; changes: Change[] }): Promise<{ branch: string; commit: string }>;
  /** Opens the pull request (merge request) of a branch, into main. */
  openPullRequest(title: string, body: string, branch: string): Promise<{ number: number; link: string }>;
  /** The notes for the developer still open, newest first. */
  notes(): Promise<Note[]>;
  /** Opens a note for the developer. */
  note(title: string, body: string): Promise<Note>;
  /** The Assistant's latest publications (branches assistant/…), newest first. */
  publications(): Promise<PastPublication[]>;
  /** A pull request as it is now: still open, merged, and the last commit of its branch. */
  pullRequest(number: number): Promise<{ isOpen: boolean; merged: boolean; sha: string }>;
  /**
   * Squashes the pull request into one commit on main, as long as its branch is still at `sha`. Returns the commit now
   * at the head of main, which the site's build names in /version.txt once it is online.
   */
  merge(number: number, title: string, sha: string): Promise<string>;
  /** The runs of the checks on a commit, once the forge has started them. */
  executions(sha: string): Promise<Execution[]>;
  /** A run's jobs. */
  jobList(execution: number): Promise<Job[]>;
  /** What a failed job's log says went wrong, for the model: its end, without colours. */
  failure(job: number): Promise<string>;
  /** Closes a pull request without merging it, and deletes its branch (its Preview goes with it). */
  cancel(number: number, branch: string): Promise<void>;
  /** The comments on a pull request: the host may post the Preview's address there. */
  comments(number: number): Promise<string[]>;
}

/** The error the owner reads when the forge says no. */
export async function errorOf(r: Response): Promise<ForgeError> {
  let detail = '';
  try {
    const b = (await r.json()) as { message?: unknown; error?: unknown };
    const m = b.message ?? b.error ?? '';
    detail = typeof m === 'string' ? m : JSON.stringify(m);
  } catch {}
  const w = words.forge;
  if (r.status === 401) return new ForgeError(401, w.signedOut(forgeName()), true);
  if (r.status === 403 && /not accessible by personal access token|resource not accessible|insufficient_scope|403 forbidden/i.test(detail)) {
    return new ForgeError(403, w.permissions(forgeName()), true);
  }
  if (r.status === 403 || r.status === 429) return new ForgeError(r.status, w.limited(forgeName()));
  return new ForgeError(r.status, w.refused(forgeName(), r.status, detail));
}

/** A Blob as base64, for the forges' APIs, in the browser as in the tests. */
export async function toBase64(b: Blob | ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(b instanceof Blob ? await b.arrayBuffer() : b);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Tries `name`, then `name-2`… up to 9, while `taken` says the error is a name already taken. */
export async function underFreeName<T>(name: string, attempt: (name: string) => Promise<T>, taken: (e: unknown) => boolean): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await attempt(i === 1 ? name : `${name}-${i}`);
    } catch (e) {
      if (!taken(e) || i >= 9) throw e;
    }
  }
}
