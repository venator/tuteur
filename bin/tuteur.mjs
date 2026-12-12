#!/usr/bin/env node
// tuteur's command: `npx tuteur create <folder> …` makes a new site from the starter (templates/starter), wired to the
// CMS, its previews and its « Assistant », for its owner to shape by conversation. Plain Node, no dependencies.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const templates = join(here, '..', 'templates');
const own = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8'));

const USAGE = `Usage: npx tuteur create <folder> --name <site name> --url <https://…>
         --forge <github|gitlab>:<owner/repository> [--owner <first name> [--pronouns she|he|they]] [--lang fr]
         [--id <id>] [--account <workers.dev subdomain>] [--tuteur <version or file:…>]

Without --owner, the Assistant calls whoever edits the site « the editor ».`;

const PRONOUNS = {
  she: { he: 'she', him: 'her', his: 'her', himself: 'herself' },
  he: { he: 'he', him: 'him', his: 'his', himself: 'himself' },
  they: { he: 'they', him: 'them', his: 'their', himself: 'themselves', plural: true },
};

function fail(message) {
  console.error(`tuteur: ${message}\n\n${USAGE}`);
  process.exit(1);
}

function create(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      name: { type: 'string' },
      url: { type: 'string' },
      owner: { type: 'string' },
      pronouns: { type: 'string' },
      forge: { type: 'string' },
      lang: { type: 'string', default: 'fr' },
      id: { type: 'string' },
      account: { type: 'string', default: '__ACCOUNT__' },
      tuteur: { type: 'string', default: own.version },
    },
  });
  const folder = positionals[0];
  if (!folder) fail('which folder?');
  for (const k of ['name', 'url', 'forge']) if (!values[k]) fail(`--${k} is missing.`);
  if (values.pronouns && !values.owner) fail('--pronouns goes with --owner.');
  // Written as they are into YAML, HTML and code: nothing that would end a string there.
  for (const k of ['name', 'owner']) if (values[k] && /["`<>\\\n]|\$\{/.test(values[k])) fail(`--${k} can't hold any of these: " < > \\ \` \${`);
  const target = resolve(folder);
  if (existsSync(target) && readdirSync(target).length) fail(`${folder} isn't empty.`);
  const id = values.id ?? basename(target).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) fail(`the id "${id}" must be lowercase letters, digits and dashes (--id).`);
  let url;
  try {
    url = new URL(values.url);
  } catch {
    fail(`--url isn't an address: ${values.url}`);
  }
  const forge = values.forge.match(/^(github|gitlab):([\w.-]+(?:\/[\w.-]+)+)$/);
  if (!forge) fail('--forge is github:<owner>/<repository> or gitlab:<group>/<project>.');
  const pronouns = PRONOUNS[values.pronouns ?? 'they'];
  if (!pronouns) fail('--pronouns is she, he or they.');
  if (!/^[a-z]{2,3}$/.test(values.lang)) fail('--lang is a language code: fr, en…');

  const host = url.hostname.replace(/^www\./, '').replace(/[.]/g, '\\.');
  const owner = values.owner ? { name: values.owner, ...pronouns } : null;
  const words = {
    __ID__: id,
    __NAME__: values.name,
    __URL__: url.origin,
    __HOSTS__: `/^(www\\.)?${host}$/`,
    // Without an owner, the site's documents and the Assistant speak of « the editor » (tuteur's NAMELESS).
    __OWNER_NAME__: values.owner ?? 'the editor',
    __OWNER__: owner
      ? `owner: { ${Object.entries(owner).map(([k, v]) => `${k}: ${typeof v === 'string' ? `'${v.replace(/'/g, "\\'")}'` : v}`).join(', ')} },`
      : "// The Assistant calls whoever edits « the editor »; to give it a name: owner: { name, he, him, his, himself }.",
    __FORGE_KIND__: forge[1],
    __FORGE_NAME__: forge[1] === 'gitlab' ? 'GitLab' : 'GitHub',
    __REPO__: forge[2],
    __LANG__: values.lang,
    __ACCOUNT__: values.account,
    __TUTEUR__: values.tuteur,
  };
  const fill = (s) => s.replace(/__[A-Z_]+__/g, (w) => words[w] ?? w);

  // The starter, its words filled in, in its file names too (src/content/pages/__LANG__/).
  mkdirSync(target, { recursive: true });
  const copy = (from, to) => {
    for (const f of readdirSync(from)) {
      const source = join(from, f);
      const dest = join(to, fill(f));
      if (statSync(source).isDirectory()) {
        mkdirSync(dest, { recursive: true });
        copy(source, dest);
      } else if (/\.(ts|mjs|js|json|jsonc|astro|svelte|css|md|ya?ml|txt)$|^(gitignore|node-version|_headers)$/.test(f)) {
        writeFileSync(dest, fill(readFileSync(source, 'utf8')));
      } else {
        cpSync(source, dest);
      }
    }
  };
  copy(join(templates, 'starter'), target);
  // npm leaves out a package's .gitignore: the starter's has another name.
  renameSync(join(target, 'gitignore'), join(target, '.gitignore'));
  renameSync(join(target, 'node-version'), join(target, '.node-version'));
  // The forge's checks, which the Assistant follows, and Renovate, which brings tuteur's new versions.
  if (forge[1] === 'gitlab') cpSync(join(templates, 'gitlab', '.gitlab-ci.yml'), join(target, '.gitlab-ci.yml'));
  else {
    mkdirSync(join(target, '.github', 'workflows'), { recursive: true });
    cpSync(join(templates, 'github', 'verifications.yml'), join(target, '.github', 'workflows', 'verifications.yml'));
  }
  cpSync(join(templates, 'renovate.json'), join(target, 'renovate.json'));

  console.log(`The site ${values.name} is in ${folder}. Then:

  cd ${folder}
  npm install
  npm run dev        # http://localhost:4321/, the CMS at /admin/

README.md says how it goes online.${values.account === '__ACCOUNT__' ? ' Fill in the Cloudflare account in src/tuteur/site.ts (__ACCOUNT__).' : ''}`);
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'create') create(rest);
else fail(command ? `unknown command: ${command}` : 'which command?');
