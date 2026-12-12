// Tries this checkout of tuteur as a site gets it from npm: packs it, makes a site from the starter with
// `tuteur create`, installs the package into it, then runs the site's own checks (types, build, and its tests: every
// page with axe, then the CMS « Assistant » offline, through tuteur/testing). The site is made outside this repository,
// so that nothing in it is found in tuteur's own node_modules, and left there to look at.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const work = process.env.TUTEUR_STARTER ?? join(tmpdir(), 'tuteur-starter');
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const run = (cwd, command, ...args) => execFileSync(command, args, { cwd, stdio: 'inherit' });
const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', work], { cwd: root, encoding: 'utf8' }));

const site = join(work, 'site');
run(root, 'node', 'bin/tuteur.mjs', 'create', site, '--name', 'Pottery Demo', '--url', 'https://www.example.org',
  '--owner', 'Lou', '--pronouns', 'he', '--forge', 'github:pottery/site', '--account', 'pottery', '--tuteur', `file:${join(work, filename)}`);
run(site, 'npm', 'install', '--no-audit', '--no-fund');
// On CI, the browser of the site's Playwright; the dev shell has its own (flake.nix).
if (process.env.CI) run(site, 'npx', 'playwright', 'install', '--with-deps', 'chromium');
run(site, 'npm', 'run', 'check');
run(site, 'npm', 'run', 'build');
run(site, 'npm', 'test');
console.log(`\nThe starter, with this tuteur, passes its checks: ${site}`);
