// The files the Assistant may change, and the checks a draft must pass before it is kept. The content first: how it is
// read, the site's schemas (site.ts, the content's collections), images that exist, and the site's own rules. Then the
// design and code, within the site's limits (site.ts, code.kindOf): what can't be checked here (the types, the whole
// build, the tests) runs on the branch's checks, and the preview tries every page with the change (frame/).
import { parse as readYaml } from 'yaml';
import { z } from 'astro/zod';
import { collectionOf, isContent, site, typeOf } from '../site';
import { fromRoot } from '../paths';
import { codeKindOf } from './rules';

export { typeOf, inLanguage, isContent, pagelessOf } from '../site';

/** Where photos go: the build optimizes them. */
export const photosFolder = () => site().content.photos;

/**
 * A path as the model writes it, checked: from the repository root, no step up out of it. Throws in English, for the
 * model.
 */
export function normalize(path: string): string {
  const c = path.trim().replace(/^\.?\//, '');
  if (!c || c.includes('\\') || c.split('/').some((p) => p === '..' || p === '.' || p === '')) {
    throw new Error(`Path refused: "${path}". Give it from the root of the repository, e.g. ${site().examples.content}.`);
  }
  return c;
}

/**
 * Whether the Assistant may write this file for the person signed in: the site's content, and its design, code and
 * structure as far as their level goes (rules.ts, codeKindOf).
 */
export function editable(path: string): boolean {
  return isContent(path) || codeKindOf(path) !== null;
}

/** A content file's data: the YAML of a .yaml file, the front matter of a .md one. */
export function readData(path: string, text: string): Record<string, unknown> {
  let yaml = text;
  if (path.endsWith('.md')) {
    const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/);
    if (!m) throw new Error('The file must start with a block between two "---" lines, like the other entries.');
    yaml = m[1];
  }
  let data: unknown;
  try {
    data = readYaml(yaml);
  } catch (e) {
    throw new Error(`YAML illisible : ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('The file must hold "name: value" fields.');
  return data as Record<string, unknown>;
}

/** « vintages › 2 › title », from zod's path. */
const field = (path: PropertyKey[]) => path.map((c) => (typeof c === 'number' ? c + 1 : String(c))).join(' › ');

/**
 * What is wrong with a content file, in English for the model; empty when the build would accept it. `exists` says
 * whether a file is in the repository or among the drafts, for the images the file points to.
 */
export function problems(path: string, text: string, exists: (path: string) => boolean, { schema = true } = {}): string[] {
  const m = collectionOf(path);
  if (!m) return [`${path} isn't a content file of the site.`];
  let data: Record<string, unknown>;
  try {
    data = readData(path, text);
  } catch (e) {
    return [e instanceof Error ? e.message : String(e)];
  }
  const missing: string[] = [];
  // Image fields: a path relative to the content file, which must lead to a file.
  const image = () =>
    z.string().transform((p) => {
      if (!exists(fromRoot(p, path).slice(1))) missing.push(p);
      return p;
    });
  // A schema changed in the drafts (the structure level) is the one the build will apply: the site's, bundled from main,
  // would refuse a field renamed or removed. The build checks the content against it, after « Vérifier ».
  const r = schema ? m.collection.schema(image).safeParse(data) : null;
  const list = !r || r.success ? [] : r.error.issues.map((i) => `Field "${field(i.path)}": ${i.message}`);
  const own = m.collection.check?.(data, { path, type: typeOf(path)?.type ?? m.name, exists }) ?? [];
  for (const x of missing) list.push(`Image not found: "${x}" (a path relative to the file, as in the other files).`);
  return [...list, ...own];
}
