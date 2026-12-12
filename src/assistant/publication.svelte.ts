// From drafts to the site, in the owner's two clicks. « Vérifier »: the drafts pass the site's rules in the browser, then go to
// a branch of their own with a pull request, which GitHub Actions checks (types, build, tests) and Cloudflare builds as a
// Preview at a test address. « Publier », once all of that has passed: the pull request is merged into main, which
// Cloudflare puts online. The model never does either: it can only propose (tools.ts).
import type { Workspace } from './workspace.svelte';
import type { Cancellation } from './memory';
import { ForgeError, type Execution, type Forge, type Job } from './forge';
import { problems } from './content';
import { label, type Proposal } from './tools';
import { codeKindOf, structureDrafted } from './rules';
import { cap, owner, site } from '../site';
import { words } from './i18n';

const w = words.publication;

export type Step = 'draft' | 'sending' | 'checking' | 'ready' | 'failed' | 'publishing' | 'published';

/** A publication as the device keeps it (memory.ts). */
export interface PublicationState {
  step: Step;
  message: string;
  proposal: Proposal | null;
  checks: CheckItem[];
  preview: string;
  link: string;
  sent: string;
  branch: string;
  number: number;
  sha: string;
  title: string;
}

/** How often the checks are asked about, and for how long at most. */
const INTERVAL = 10_000;
const MAX_WAIT = 25 * 60_000;
/** After « Publier », how often the live site is asked whether it serves the commit yet, and for how long at most. */
const ONLINE_INTERVAL = 10_000;
const ONLINE_WAIT = 15 * 60_000;

/** The Preview of a branch, as the site's host names it (site.ts, previews). */
const previewFromBranch = (branch: string) => site().previews.address(branch);

/** A check as the owner reads it. */
export interface CheckItem {
  id: string;
  name: string;
  state: 'running' | 'passed' | 'failed' | 'cancelled';
}

const isSuccess = (conclusion: string | null) => ['success', 'neutral', 'skipped'].includes(conclusion ?? '');

function checkItem(x: Execution): CheckItem {
  const state = x.status !== 'completed' ? 'running' : isSuccess(x.conclusion) ? 'passed' : x.conclusion === 'cancelled' ? 'cancelled' : 'failed';
  // The checks of the starter's templates (a workflow « Checks », a job « checks ») go by the owner's name for them.
  return { id: `execution-${x.id}`, name: /^checks$/i.test(x.name) ? w.siteChecks : x.name, state };
}

/**
 * Whether a test address serves this commit yet: each build of the site names its commit in /version.txt
 * (astro.config.mjs), readable from the CMS (public/_headers). Before a branch's first build, the address doesn't answer.
 */
async function serves(address: string, sha: string): Promise<boolean> {
  try {
    const r = await fetch(new URL('/version.txt', address), { cache: 'no-store' });
    return r.ok && (await r.text()).trim() === sha;
  } catch {
    return false;
  }
}

/**
 * assistant/2026-12-08-update-the-home-page-title. Short enough for its Preview's address, « <branch>-<site id> », to
 * fit the 63 characters of a DNS label.
 */
export function branchName(title: string, date = new Date()): string {
  const day = date.toISOString().slice(0, 10);
  const subject = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28)
    .replace(/-$/, '');
  return `assistant/${day}-${subject || 'contenu'}`;
}

export class Publication {
  step = $state<Step>('draft');
  message = $state('');
  proposal = $state<Proposal | null>(null);
  checks = $state<CheckItem[]>([]);
  /** The Preview's address, once it serves the drafts sent. */
  preview = $state('');
  /** The pull request on GitHub. */
  link = $state('');
  /** The drafts as they were sent: a later change needs « Vérifier » again. */
  sent = $state('');
  /** Whether the live site serves what was just published. */
  online = $state(false);

  private branch = '';
  private number = 0;
  private sha = '';
  private title = '';
  private polling = 0;

  constructor(
    private gh: Forge,
    private workspace: Workspace,
    private conversation: { report(text: string, forModel?: string): void; note(text: string): void },
    private model: () => string,
  ) {}

  state(): PublicationState {
    return $state.snapshot({
      step: this.step,
      message: this.message,
      proposal: this.proposal,
      checks: this.checks,
      preview: this.preview,
      link: this.link,
      sent: this.sent,
      branch: this.branch,
      number: this.number,
      sha: this.sha,
      title: this.title,
    });
  }

  /**
   * Takes up a publication kept on the device, as GitHub has it now: merged or closed meanwhile (from GitHub itself), or
   * still open, its checks followed again where they were left.
   */
  async resumeWork(e: PublicationState): Promise<void> {
    this.proposal = e.proposal;
    this.checks = e.checks;
    this.preview = e.preview;
    this.link = e.link;
    this.sent = e.sent;
    this.branch = e.branch;
    this.number = e.number;
    this.sha = e.sha;
    this.title = e.title;
    if (!e.number) {
      this.step = e.step === 'published' ? 'published' : 'draft';
      this.message = e.step === 'published' ? e.message : '';
      return;
    }
    try {
      const d = await this.gh.pullRequest(e.number);
      if (d.merged) {
        this.forget();
        await this.workspace.reset();
        this.step = 'published';
        this.message = w.publishedMeanwhile;
        this.conversation.note('[Publication] The checked changes were published meanwhile: the draft starts again from the live version.');
      } else if (!d.isOpen) {
        this.forget();
        this.step = 'draft';
        this.message = w.cancelledMeanwhile;
      } else if (e.step === 'ready' || e.step === 'failed') {
        this.step = e.step;
        this.message = e.message;
      } else {
        this.step = 'checking';
        this.message = w.following;
        this.follow(Date.now());
      }
    } catch (err) {
      this.step = 'failed';
      this.message = err instanceof Error ? err.message : String(err);
    }
  }

  /** Forgets the pull request: published, or closed. */
  private forget(): void {
    this.branch = '';
    this.number = 0;
    this.sha = '';
    this.proposal = null;
    this.sent = '';
    this.link = '';
    this.preview = '';
    this.checks = [];
  }

  /** The publication under way, for the model (list_changes): null until « Vérifier » has opened its pull request. */
  underWay(): { step: Step; number: number; checks: CheckItem[]; preview: string } | null {
    if (!this.number) return null;
    return { step: this.step, number: this.number, checks: $state.snapshot(this.checks), preview: this.preview };
  }

  /** The drafts, summed up, to tell whether they changed since they were sent. */
  async fingerprint(): Promise<string> {
    const parts: string[] = [];
    for (const [c, b] of [...this.workspace.drafts].sort(([a], [z]) => a.localeCompare(z))) {
      parts.push(`${c}:${b.deleted ? '-' : b.image ? `img${b.image.size}` : b.text}`);
    }
    return parts.join('\n');
  }

  /**
   * « Vérifier »: checks the drafts, then sends them to their branch. Started by the model (run_checks,
   * `byModel`), what stops it before sending is returned for the tool's result rather than told as a message, and
   * `title` names the change when no proposal does.
   */
  async check(o: { byModel?: boolean; title?: string } = {}): Promise<string | null> {
    if (['sending', 'publishing'].includes(this.step)) return 'A check or a publication is already under way.';
    // What stops it before sending: told in the conversation, the owner reading a plain line and the model the details, or,
    // when the model started it, returned for its tool's result.
    const report = (shown: string, model: string) => {
      if (o.byModel) return model;
      this.conversation.report(shown, model);
      return null;
    };
    this.stopPolling();
    this.step = 'sending';
    this.message = w.checking;
    try {
      const changes = await this.workspace.changes();
      if (!changes.length) {
        this.step = 'draft';
        this.message = w.nothing;
        return 'Nothing to publish: the draft is the same as the site.';
      }

      // Every content file, not only the changed ones: a deleted photo may still be named elsewhere.
      const faults: string[] = [];
      const folders = Object.values(site().content.collections).map((x) => x.folder);
      for (const c of new Set(folders.flatMap((d) => this.workspace.listFiles(d)))) {
        if (!/\.(md|ya?ml)$/.test(c)) continue;
        const text = await this.workspace.read(c);
        for (const f of problems(c, text, (p) => this.workspace.exists(p), { schema: !structureDrafted(this.workspace) })) faults.push(`${c}: ${f}`);
      }
      if (faults.length) {
        this.step = 'draft';
        this.message = w.rules;
        return report(w.checksNote(this.message), `[Checks] The draft breaks the site's rules:\n- ${faults.join('\n- ')}`);
      }

      // A file changed on main since the model read it (the owner saving in the CMS meanwhile) is not overwritten: its draft
      // is dropped, and the model redoes its change over the new version.
      const main = await this.gh.head('main');
      const onMain = new Map((await this.gh.tree(main.tree)).map((f) => [f.path, f.sha]));
      const conflicts = changes.filter((c) => (onMain.get(c.path) ?? null) !== (this.workspace.seenShas.get(c.path) ?? null));
      if (conflicts.length) {
        for (const c of conflicts) this.workspace.drafts.delete(c.path);
        await this.workspace.load();
        for (const c of conflicts) this.workspace.seenShas.delete(c.path);
        this.step = 'draft';
        this.message = w.changedMeanwhile;
        return report(
          w.checksNote(this.message),
          `[Checks] These files changed on the site since you read them, probably saved in the CMS meanwhile: ${conflicts.map((c) => c.path).join(', ')}. Your drafts of them were dropped: read them again and redo your changes.`,
        );
      }

      this.message = w.sending;
      const files = changes.map((c) => {
        const b = this.workspace.drafts.get(c.path)!;
        return { path: c.path, content: b.deleted ? null : (b.image ?? b.text ?? '') };
      });
      const p = this.proposal;
      this.title = p?.title?.trim() || o.title?.trim() || 'Update the site content with the CMS Assistant';
      const message = [
        this.title,
        [p?.why?.trim(), `Prepared in the CMS « Assistant » tab with ${this.model()}.`].filter(Boolean).join('\n\n'),
      ].join('\n\n');
      // Always main's files with the drafts over them: the branch holds exactly what publishing will put online.
      if (!this.branch) {
        const { branch, commit } = await this.gh.save({ branch: branchName(this.title), isNew: true, base: main, message, changes: files });
        this.branch = branch;
        const code = changes.filter((c) => codeKindOf(c.path));
        const body = [
          p?.summary?.trim() || w.pullRequest.summary,
          `${w.pullRequest.files}\n${changes.map((c) => w.pullRequest.file(label(c.path), c.kind, c.path)).join('\n')}`,
          ...(code.length
            ? [
                w.pullRequest.code(code.length),
              ]
            : []),
          w.pullRequest.prepared(this.model()),
        ].join('\n\n');
        const d = await this.gh.openPullRequest(this.title, body, this.branch);
        this.number = d.number;
        this.link = d.link;
        this.sha = commit;
      } else {
        const { commit } = await this.gh.save({ branch: this.branch, isNew: false, base: main, message, changes: files });
        this.sha = commit;
      }
      this.sent = await this.fingerprint();
      this.preview = '';
      this.checks = [];
      this.step = 'checking';
      this.message = w.building;
      this.follow(Date.now());
      return null;
    } catch (e) {
      this.step = this.sha ? 'failed' : 'draft';
      this.message = e instanceof Error ? e.message : String(e);
      return `Couldn't send the drafts: ${this.message}`;
    }
  }

  private stopPolling() {
    clearTimeout(this.polling);
  }

  /**
   * Follows the checks until they are all done: GitHub Actions' runs on the commit sent, and the test address, until it
   * serves that commit. The test site shows as soon as it is built, often before the checks end.
   */
  private follow(start: number): void {
    this.stopPolling();
    this.polling = window.setTimeout(async () => {
      const sha = this.sha;
      try {
        const executions = await this.gh.executions(sha);
        const preview = this.preview || (await this.servedPreview(sha));
        if (sha !== this.sha) return;
        this.preview = preview;
        this.checks = [...executions.map(checkItem), { id: 'preview', name: 'Site de test', state: preview ? 'passed' : 'running' }];

        const failed = executions.filter((x) => x.status === 'completed' && !isSuccess(x.conclusion));
        if (failed.length) return this.reportFailure(sha, failed);
        const finished = executions.length > 0 && executions.every((x) => x.status === 'completed');
        if (finished && preview) {
          this.step = 'ready';
          this.message = w.ready;
          this.conversation.note(`[Checks] All the checks passed; the test site is at ${preview}. ${cap(owner().name)} can publish.`);
          return;
        }
        if (preview) this.message = w.previewReady;
        if (Date.now() - start > MAX_WAIT) {
          this.step = 'failed';
          this.message = w.tooLong;
          return;
        }
        this.follow(start);
      } catch (e) {
        // A request that failed is tried again at the next turn, until the time runs out, unless trying again can't help.
        if ((e instanceof ForgeError && e.permanent) || Date.now() - start > MAX_WAIT) {
          this.step = 'failed';
          this.message = e instanceof Error ? e.message : String(e);
        } else this.follow(start);
      }
    }, INTERVAL);
  }

  /**
   * The test address, once it serves this commit. Cloudflare names it after the branch, and posts it in a comment on the
   * pull request; that comment may also give the address of one build: each is tried.
   */
  private async servedPreview(sha: string): Promise<string> {
    const comments = await this.gh.comments(this.number).catch(() => [] as string[]);
    const found = comments.flatMap((c) => c.match(site().previews.pattern) ?? []);
    const addresses = new Set([previewFromBranch(this.branch), ...found].map((a) => `${new URL(a).origin}/`));
    for (const a of addresses) if (await serves(a, sha)) return a;
    return '';
  }

  /** A check failed: the model gets the failed steps and the end of their log, to correct the drafts. */
  private async reportFailure(sha: string, failed: Execution[]): Promise<void> {
    this.step = 'failed';
    this.message = w.problem;
    const details: string[] = [];
    for (const x of failed) {
      const jobList = (await this.gh.jobList(x.id).catch(() => [] as Job[])).filter((t) => t.conclusion && !isSuccess(t.conclusion));
      if (!jobList.length) details.push(`${x.name}: ${x.conclusion}`);
      for (const t of jobList) {
        const steps = t.failed.length ? `, at the step${t.failed.length > 1 ? 's' : ''} ${t.failed.map((n) => `"${n}"`).join(', ')}` : '';
        const log = await this.gh.failure(t.id).catch(() => '');
        details.push(`${t.name}: ${t.conclusion}${steps}.${log ? `\nEnd of the log:\n${log}` : ''}`);
      }
    }
    if (sha !== this.sha) return;
    this.conversation.report(
      w.buildFailed,
      `[Checks] The test build failed.\n\n${details.join('\n\n')}`,
    );
  }

  /** « Publier »: merges the pull request, if the drafts are still what was checked. */
  async publish(): Promise<void> {
    if (this.step !== 'ready') return;
    if ((await this.fingerprint()) !== this.sent) {
      this.step = 'draft';
      this.message = w.changedSince;
      return;
    }
    this.step = 'publishing';
    this.message = w.publishing;
    this.online = false;
    try {
      const mergeSha = await this.gh.merge(this.number, this.title, this.sha);
      const summary = this.proposal?.summary;
      this.forget();
      await this.workspace.reset();
      this.step = 'published';
      this.message = w.published;
      this.conversation.note(
        `[Publication] ${cap(owner().name)} published the changes${summary ? ` (« ${summary} »)` : ''}: they are on the site, and the draft starts again from the live version.`,
      );
      void this.waitUntilOnline(mergeSha);
    } catch (e) {
      this.step = 'ready';
      this.message = e instanceof Error ? e.message : String(e);
    }
  }

  /**
   * After « Publier »: the live site, at this very address (the CMS is part of it), names the commit of its build in
   * /version.txt; once it is the one just merged, what the owner published is online.
   */
  private async waitUntilOnline(sha: string): Promise<void> {
    const end = Date.now() + ONLINE_WAIT;
    while (sha && this.step === 'published' && Date.now() < end) {
      if (await serves(location.origin, sha)) {
        this.online = true;
        this.message = w.online;
        return;
      }
      await new Promise((r) => setTimeout(r, ONLINE_INTERVAL));
    }
  }

  /** The drafts « Annuler les modifications » took away, handed to the session, which keeps them for « Rétablir ». */
  onCancellation: (a: Cancellation) => void = () => {};

  /** « Annuler les modifications »: the drafts go, and their pull request with its branch and Preview, if there is one. */
  async cancel(): Promise<void> {
    if (['sending', 'publishing'].includes(this.step)) return;
    const cancelledOnes = this.workspace.state();
    this.stopPolling();
    try {
      if (this.number) await this.gh.cancel(this.number, this.branch);
    } catch (e) {
      this.message = e instanceof Error ? e.message : String(e);
      return;
    }
    this.forget();
    this.title = '';
    this.workspace.drafts.clear();
    this.workspace.seenShas.clear();
    this.step = 'draft';
    this.message = w.cancelled;
    this.conversation.note(
      `[Draft] ${cap(owner().name)} cancelled all the changes in progress: the draft is back to the live version. ${cap(owner().he)} can bring them back in one click, as they were (« Rétablir les modifications annulées », in « Modifications »), as long as no other change is made.`,
    );
    if (cancelledOnes.drafts.length) this.onCancellation({ ...cancelledOnes, when: new Date().toISOString() });
  }

  /** The drafts changed after « Vérifier »: they need checking again before « Publier ». */
  async watchDrafts(): Promise<void> {
    if (!this.sent || ['sending', 'publishing'].includes(this.step)) return;
    if ((await this.fingerprint()) !== this.sent) {
      this.stopPolling();
      this.step = 'draft';
      this.message = w.changed;
    }
  }
}
