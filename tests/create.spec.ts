import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { listFiles } from '../src/testing.js';

// `npx tuteur create`: a new site from tuteur's starter, every word filled in. That the site it makes builds and its
// Assistant works is tried on a site made from it, with its own tests (templates/starter/tests/).
const create = (folder: string, ...args: string[]) =>
  execFileSync('node', ['bin/tuteur.mjs', 'create', folder, ...args], { encoding: 'utf8', stdio: 'pipe' });

test('a new site, on GitLab or GitHub, with nothing left to fill in but the Cloudflare account if not given', () => {
  const root = mkdtempSync(join(tmpdir(), 'tuteur-create-'));
  try {
    const lab = join(root, 'pottery');
    create(lab, '--name', 'Pottery Demo', '--url', 'https://www.example.org/', '--owner', 'Camille', '--pronouns', 'she', '--forge', 'gitlab:pottery/site', '--account', 'pottery');
    const files = listFiles(lab);
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/__[A-Z_]+__/);
    expect(existsSync(join(lab, '.gitlab-ci.yml'))).toBe(true);
    expect(existsSync(join(lab, '.github'))).toBe(false);
    expect(existsSync(join(lab, '.gitignore'))).toBe(true);
    // Without --lang, the content is in the default language.
    expect(existsSync(join(lab, 'src/content/pages/fr/home.yaml'))).toBe(true);
    const site = readFileSync(join(lab, 'src/tuteur/site.ts'), 'utf8');
    expect(site).toContain("id: 'pottery',");
    expect(site).toContain("url: 'https://www.example.org',");
    expect(site).toContain('hosts: /^(www\\.)?example\\.org$/,');
    expect(site).toContain("owner: { name: 'Camille', he: 'she', him: 'her', his: 'her', himself: 'herself' },");
    expect(readFileSync(join(lab, 'src/tuteur/forge.ts'), 'utf8')).toContain("{ kind: 'gitlab', repo: 'pottery/site' }");
    expect(readFileSync(join(lab, 'public/admin/config.yml'), 'utf8')).toMatch(/backend:\n {2}name: gitlab\n {2}repo: pottery\/site/);
    expect(JSON.parse(readFileSync(join(lab, 'package.json'), 'utf8')).dependencies.tuteur).toBe(JSON.parse(readFileSync('package.json', 'utf8')).version);

    const hub = join(root, 'gardens');
    const said = create(hub, '--name', "Sam's Gardens", '--url', 'https://gardens.example.org', '--owner', "D'Arcy", '--forge', 'github:gardens/site', '--lang', 'en');
    expect(said).toContain('Fill in the Cloudflare account');
    expect(existsSync(join(hub, '.github/workflows/verifications.yml'))).toBe(true);
    expect(existsSync(join(hub, 'src/content/pages/en/home.yaml'))).toBe(true);
    expect(readFileSync(join(hub, 'src/tuteur/site.ts'), 'utf8')).toContain("himself: 'themselves', plural: true }");
    // Names with an apostrophe still leave every file of code whole.
    for (const f of listFiles(hub).filter((p) => /\.(ts|mjs|js)$/.test(p))) {
      const { diagnostics } = ts.transpileModule(readFileSync(f, 'utf8'), { reportDiagnostics: true, fileName: f });
      expect(diagnostics?.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')) ?? [], f).toEqual([]);
    }
    expect(readFileSync(join(hub, 'src/content/settings/site.yaml'), 'utf8')).toBe('name: "Sam\'s Gardens"\nemail: \'\'\n');

    // Without --owner, the site names nobody: the Assistant and the site's documents speak of « the editor ».
    const plain = join(root, 'plain');
    create(plain, '--name', 'Plain', '--url', 'https://plain.example.org', '--forge', 'github:plain/site');
    const plainSite = readFileSync(join(plain, 'src/tuteur/site.ts'), 'utf8');
    expect(plainSite).not.toMatch(/^\s*owner:/m);
    expect(plainSite).toContain('calls whoever edits « the editor »');
    expect(ts.transpileModule(plainSite, { reportDiagnostics: true }).diagnostics).toEqual([]);
    expect(readFileSync(join(plain, 'src/tuteur/instructions.ts'), 'utf8')).toContain('You talk with the editor, who is not a developer.');
    expect(readFileSync(join(plain, 'PRODUCT.md'), 'utf8')).toContain('Only what the editor has said or written.');
    expect(() => create(join(root, 'y'), '--name', 'Y', '--url', 'https://y.example.org', '--pronouns', 'she', '--forge', 'github:y/z')).toThrow(/goes with --owner/);

    // A folder in use, or a name that would end a string in the files, is refused.
    expect(() => create(hub, '--name', 'X', '--url', 'https://x.example.org', '--owner', 'X', '--forge', 'github:x/y')).toThrow(/isn't empty/);
    expect(() => create(join(root, 'x'), '--name', 'The "Best" shop', '--url', 'https://x.example.org', '--owner', 'X', '--forge', 'github:x/y')).toThrow(/can't hold/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
