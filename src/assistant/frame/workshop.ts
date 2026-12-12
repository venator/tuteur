// The drafts' code, made ready for the preview frame (inner.svelte.ts), in the browser: no build, no server. The
// frame holds the site's modules as the last build made them; a module the drafts change is compiled here from its
// draft, and so is every module importing it, up to the page's own steps (src/preview/pages.ts), so that each one reaches
// the new code. Components go through Svelte's compiler, TypeScript through sucrase, both loaded only once a draft
// touches code; stylesheets get their @import inlined and their url() pointed at the built files, as Vite does.
import type { Workspace } from '../workspace.svelte';
import { PACKAGES, type Module, type Modules } from './messages';
import { site } from '../../site';
import { codeKindOf } from '../rules';

/**
 * The files the preview runs from the drafts: the components, the page logic, the interface words and the styles; not
 * the pages' frames (.astro) nor the site's structure, which the build alone runs.
 */
export function inPreview(path: string): boolean {
  const kind = codeKindOf(path);
  return kind !== null && kind !== 'template' && kind !== 'structure' && /\.(svelte|ts|css)$/.test(path);
}

export interface Result {
  /** The modules to run in place of the built ones; the same object as long as the drafts' code doesn't change. */
  modules: Modules;
  /** What can't be compiled, file by file, in French: the preview and the tools say so. */
  errors: string[];
  /** The drafted text of the site's Tailwind stylesheet (site.ts, design.tailwind), for the frame's Tailwind; none if unchanged. */
  tailwind?: string;
}

const AS_IS: Result = { modules: {}, errors: [] };
/** The packages a module may import in the frame: tuteur's and the site's. */
const packages = () => new Set<string>([...PACKAGES, ...site().frame.packages]);

const folder = (id: string) => id.slice(0, id.lastIndexOf('/'));

/** A relative path from a folder, as an id from the repository root (« /src/lib/typo.ts »). */
function join(from: string, relativeTo: string): string {
  const parts = from.split('/').filter(Boolean);
  for (const p of relativeTo.split('/')) {
    if (p === '..') parts.pop();
    else if (p && p !== '.') parts.push(p);
  }
  return '/' + parts.join('/');
}

/**
 * The module a specifier names from the module `from`, as Vite would find it: a package of messages.ts, or a file of
 * the site, with or without its extension. A stylesheet keeps its query (?inline). Null when there is none.
 */
export function resolvePath(spec: string, from: string, exists: (id: string) => boolean): string | null {
  if (packages().has(spec)) return spec;
  if (!/^\.{0,2}\//.test(spec)) return null;
  const [path, request] = spec.split('?');
  const base = path.startsWith('/') ? join('', path) : join(folder(from), path);
  for (const c of [base, `${base}.ts`, `${base}.js`, `${base}/index.ts`]) {
    if (exists(c)) return request ? `${c}?${request}` : c;
  }
  return null;
}

/** The id a module has in the frame: a stylesheet is always imported as text. */
const online = (id: string) => (id.endsWith('.css') ? `${id.split('?')[0]}?inline` : id);

const IMPORT_JS = /\b(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s*)?['"]([^'"\n]+)['"]|\bimport\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g;
const SCRIPT = /<script\b[^>]*>([\s\S]*?)<\/script>/g;
const IMPORT_CSS = /@import\s+(?:url\(\s*)?(['"]?)([^'")\s;]+)\1\s*\)?[^;]*;/g;

/** The site's modules a source imports (types left out): what makes it change when they do. */
export function dependencies(id: string, text: string, exists: (id: string) => boolean): string[] {
  const specs: string[] = [];
  if (id.endsWith('.css')) {
    for (const m of text.matchAll(IMPORT_CSS)) specs.push(m[2]);
  } else {
    const code = id.endsWith('.svelte') ? [...text.matchAll(SCRIPT)].map((m) => m[1]).join('\n') : text;
    for (const m of code.matchAll(IMPORT_JS)) if (!m[1]) specs.push(m[2] ?? m[3]);
  }
  const ids = specs.map((s) => resolvePath(s, id, exists)?.split('?')[0]).filter((d): d is string => !!d && d.startsWith('/'));
  return [...new Set(ids)];
}

interface Tools {
  compile: typeof import('svelte/compiler').compile;
  compileModule: typeof import('svelte/compiler').compileModule;
  transform: typeof import('sucrase').transform;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** import.meta, which code run by new Function can't name: what the frame gives in its place (inner.svelte.ts). */
function withoutImportMeta(id: string, code: string): string {
  const s = code.split('import.meta.env').join('__vif.env').split('import.meta.glob').join('__vif.glob');
  if (/\bimport\.meta\b/.test(s)) throw new Error(`${id.slice(1)}: import.meta doesn't work in the preview (only import.meta.env and import.meta.glob).`);
  return s;
}

/**
 * A compiler's error as the model can act on it: the file and the line, the message, and the lines around it when the
 * compiler gives them (Svelte's frame, sucrase's « (line:column) »).
 */
function errorOf(file: string, e: unknown): Error {
  const x = e as { message?: string; start?: { line: number; column: number }; frame?: string; loc?: { line: number; column: number } };
  const where = x.start ?? x.loc;
  const message = String(x.message ?? e).split('\nhttps://svelte.dev/')[0];
  return new Error(`${file}${where ? `:${where.line}:${where.column}` : ''}: ${message}${x.frame ? `\n${x.frame}` : ''}`);
}

/** A module's code for the frame, CommonJS, and the specifiers its require() calls name; or why it can't be compiled. */
function compiler(id: string, text: string, o: Tools): { code: string; specs: string[] } {
  try {
    return transformModule(id, text, o);
  } catch (e) {
    // The refusals of transformModule() already name the file.
    throw e instanceof Error && e.message.startsWith(id.slice(1)) ? e : errorOf(id.slice(1), e);
  }
}

function transformModule(id: string, text: string, o: Tools): { code: string; specs: string[] } {
  const file = id.slice(1);
  let js: string;
  if (id.endsWith('.svelte')) {
    const r = o.compile(text, { filename: file, generate: 'client', css: 'injected' });
    // The same refusal as the build (svelte.config.js).
    const frozen = r.warnings.find((w) => w.code === 'state_referenced_locally');
    if (frozen) throw new Error(`${file}${frozen.start ? `:${frozen.start.line}` : ''}: ${frozen.message} Write the value with $derived(…).`);
    js = r.js.code;
  } else if (id.endsWith('.svelte.ts')) {
    const withoutTypes = o.transform(text, { transforms: ['typescript'], filePath: file }).code;
    js = o.compileModule(withoutTypes, { filename: file, generate: 'client' }).js.code;
  } else {
    js = o.transform(text, { transforms: ['typescript'], filePath: file }).code;
  }
  if (/['"]svelte\/internal\/flags\//.test(js)) {
    throw new Error(`${file}: write the component with runes ($props, $state, $derived), like the site's other components.`);
  }
  const code = o.transform(withoutImportMeta(id, js), { transforms: ['imports'], filePath: file }).code;
  const specs = [...new Set([...code.matchAll(/\brequire\((['"])([^'"]+)\1\)/g)].map((m) => m[2]))];
  return { code, specs };
}

/** In a stylesheet, an image of the drafts: the preview's frame puts its own address for it (frame/inner.svelte.ts). */
export const DRAFT = 'brouillon:';

/**
 * A stylesheet as Vite makes it for ?inline: its @import replaced by the files they name, its url() by the address of the
 * built file, or a mark for an image of the drafts (DRAFT). Another site's file is refused, as the build's checks
 * would.
 */
export function sheet(
  id: string,
  read: (id: string) => string | undefined,
  files: Record<string, string>,
  stack: string[] = [],
  draft: (id: string) => boolean = () => false,
): string {
  if (stack.includes(id)) throw new Error(`@import loop: ${[...stack, id].map((x) => x.slice(1)).join(' → ')}`);
  const text = read(id);
  if (text === undefined) throw new Error(`${stack.at(-1)?.slice(1) ?? ''}: the stylesheet ${id.slice(1)} doesn't exist.`);
  const here = id.slice(1);
  const withImports = text.replace(IMPORT_CSS, (_whole, _q, target: string) => {
    if (/^(https?:)?\/\//.test(target)) throw new Error(`${here}: stylesheet from another site refused (${target}).`);
    // Tailwind itself: the frame's Tailwind makes its CSS from the site's stylesheet as it is (inner.svelte.ts).
    if (target === 'tailwindcss') return '';
    return sheet(join(folder(id), target), read, files, [...stack, id], draft);
  });
  return withImports.replace(/url\(\s*(['"]?)([^'")]*)\1\s*\)/g, (whole, _q, u: string) => {
    if (/^(https?:)?\/\//.test(u)) throw new Error(`${here}: file from another site refused (${u}).`);
    // Already resolved: an address, or the mark of a draft image from an @import'ed sheet.
    if (!u || /^(data:|blob:|brouillon:|#|\/)/.test(u)) return whole;
    const target = join(folder(id), u.split(/[?#]/)[0]);
    if (draft(target)) return `url("${DRAFT}${target}")`;
    const url = files[target];
    if (!url) throw new Error(`${here}: file not found (${u}); give it relative to the stylesheet, like the others.`);
    return `url("${url}")`;
  });
}

export class Workshop {
  private tools: Promise<Tools> | null = null;
  private compiles = new Map<string, { text: string; code: string; specs: string[] }>();
  private last: { key: string; result: Result } | null = null;

  constructor(private workspace: Workspace) {}

  private load(): Promise<Tools> {
    this.tools ??= Promise.all([import('svelte/compiler'), import('sucrase')]).then(([s, x]) => ({
      compile: s.compile,
      compileModule: s.compileModule,
      transform: x.transform,
    }));
    return this.tools;
  }

  /** The modules the drafts change, compiled; the site as built when they change no code. */
  async modules(): Promise<Result> {
    const changes = [...this.workspace.drafts].filter(([c]) => inPreview(c));
    if (!changes.length) return AS_IS;
    // The drafts' images too: a stylesheet naming one gets its mark (feuille), or failed before it was there.
    const images = [...this.workspace.drafts].filter(([, b]) => b.image && !b.deleted).map(([c]) => c);
    const key = [...changes.map(([c, b]) => `${c}\u0000${b.deleted ? '\u0001' : (b.text ?? '')}`), ...images].join('\u0000');
    if (this.last?.key === key) return this.last.result;
    const [{ SOURCES, FILES }, o] = await Promise.all([site().frame.sources(), this.load()]);

    // The site's sources, with the drafts over them.
    const texts = new Map(Object.entries(SOURCES));
    for (const [c, b] of changes) {
      if (b.deleted) texts.delete(`/${c}`);
      else if (b.text !== undefined) texts.set(`/${c}`, b.text);
    }
    const exists = (id: string) => texts.has(id);

    // Who imports whom; then each changed module and, step by step, every module importing one of them.
    const importedBy = new Map<string, string[]>();
    for (const [id, text] of texts) {
      for (const d of dependencies(id, text, exists)) importedBy.set(d, [...(importedBy.get(d) ?? []), id]);
    }
    const touches = new Set(changes.map(([c]) => `/${c}`));
    const queue = [...touches];
    while (queue.length) {
      for (const p of importedBy.get(queue.pop()!) ?? []) {
        if (touches.has(p)) continue;
        touches.add(p);
        queue.push(p);
      }
    }

    const modules: Modules = {};
    const errors: string[] = [];
    for (const id of touches) {
      const text = texts.get(id);
      if (text === undefined) continue;
      try {
        modules[online(id)] = id.endsWith('.css') ? this.sheet(id, texts, FILES) : this.module(id, text, exists, o);
      } catch (e) {
        errors.push(message(e));
      }
    }
    const tailwind = site().design?.tailwind;
    const theme = tailwind === undefined ? undefined : changes.find(([c, b]) => c === tailwind && !b.deleted)?.[1].text;
    const result = { modules, errors, ...(theme === undefined ? {} : { tailwind: theme }) };
    this.last = { key, result };
    return result;
  }

  private sheet(id: string, texts: Map<string, string>, files: Record<string, string>): Module {
    const draft = (x: string) => {
      const b = this.workspace.drafts.get(x.slice(1));
      return !!b?.image && !b.deleted;
    };
    const css = sheet(id, (x) => texts.get(x), files, [], draft);
    return { code: `exports.__esModule = true; exports.default = ${JSON.stringify(css)};`, deps: {} };
  }

  private module(id: string, text: string, exists: (id: string) => boolean, o: Tools): Module {
    let c = this.compiles.get(id);
    if (c?.text !== text) {
      c = { text, ...compiler(id, text, o) };
      this.compiles.set(id, c);
    }
    const deps: Record<string, string> = {};
    for (const s of c.specs) {
      const d = resolvePath(s, id, exists);
      if (!d) {
        const pkg = !/^\.{0,2}\//.test(s);
        throw new Error(
          pkg
            ? `${id.slice(1)}: the package "${s}" isn't available (only these: ${[...packages()].filter((p) => !p.includes('/internal/')).join(', ')}).`
            : `${id.slice(1)}: "${s}" not found.`,
        );
      }
      deps[s] = online(d);
    }
    return { code: c.code, deps };
  }
}
