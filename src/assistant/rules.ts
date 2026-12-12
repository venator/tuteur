// What can be told of a design or code file without running it. Which files the Assistant may change is the site's to
// say (site.ts, code.kindOf); the content's own rules are in content.ts.
import { level, site, type CodeKind } from '../site';

export type { CodeKind };

/**
 * What the Assistant never changes, whatever a site allows: tuteur and the site's description for it (src/tuteur/, where
 * its editors and their levels are), the dependencies and their updates, the server that holds the keys (worker/,
 * wrangler's settings), the development shell, and the forge's settings and checks.
 */
const LOCKED =
  /^(?:packages|node_modules|src\/tuteur|worker)\/|^\.(?:github|gitlab)\/|^\.gitlab-ci\.yml$|^(?:renovate\.json5?|\.npmrc|wrangler\.(?:jsonc?|toml)|flake\.(?:nix|lock))$|(?:^|\/)(?:package(?:-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/;

/**
 * What a design or code file is, or null when the Assistant may not change it for the person signed in: nothing at the
 * content level, the site's code.kindOf at the design level, and its code.structure besides at the structure level.
 */
export function codeKindOf(path: string): CodeKind | null {
  const l = level();
  if (l === 'content' || LOCKED.test(path)) return null;
  const kind = site().code.kindOf(path);
  if (kind) return kind;
  return l === 'structure' && site().code.structure?.allows(path) ? 'structure' : null;
}

/**
 * Whether the drafts change the site's structure in code (its schemas, how the build reads the content), not only its
 * documents, form or redirects: the content's rules the tab holds, main's, then no longer hold.
 */
export const structureDrafted = (w: { drafts: Map<string, unknown> }): boolean =>
  [...w.drafts.keys()].some((p) => /\.[cm]?[jt]s$/.test(p) && codeKindOf(p) === 'structure');

/** Whether the model may use a tool with the person signed in: at the content level, it makes no images for the design. */
export const offered = (tool: string): boolean => !(level() === 'content' && tool === 'make_image');

/** A source without its comments and strings, for counting braces. */
const bare = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""');

/** An element loading a file: the site loads nothing from elsewhere. Links (<a>) may lead anywhere. */
const LOADING = /<(script|frame|embed|object|img|source|video|audio|link)\b[^>]*\s(?:src|srcset|href|data)\s*=\s*["']?((?:https?:)?\/\/([^/"'\s>]+))/gi;

/**
 * What can be told of a design or code file without running it, in English for the model; the preview compiles and
 * tries the rest (frame/workshop.ts), and the build checks the whole site.
 */
export function codeProblems(path: string, text: string, before = ''): string[] {
  const list: string[] = [];
  if (new TextEncoder().encode(text).length > 150_000) list.push('File too long: split it, like the other components.');
  if (path.endsWith('.css')) {
    const s = bare(text);
    if (s.split('{').length !== s.split('}').length) list.push('Unbalanced braces { }.');
  }
  if (path.endsWith('.astro') && text.startsWith('---') && !/^---\r?\n[\s\S]*?\r?\n---/.test(text)) {
    list.push('The code block at the start must close with a "---" line.');
  }
  // What the file already loaded from elsewhere, or embedded, before this change (`before`), the site's developer put
  // there: it stays. Only what a change adds is refused.
  const hosts = site().hosts;
  const had = new Set([...before.matchAll(LOADING)].map((m) => m[2].toLowerCase()));
  const external = [...text.matchAll(LOADING)].find((m) => !hosts.test(m[3].toLowerCase()) && !had.has(m[2].toLowerCase()));
  if (external) list.push(`File from another site refused (<${external[1]}>): the site loads nothing from elsewhere.`);
  const frames = (s: string) => s.match(/<iframe\b/gi)?.length ?? 0;
  if (frames(text) > frames(before)) {
    list.push('No new frame (<iframe>): the site embeds nothing more from elsewhere. The frames a file has keep their place.');
  }
  return list;
}

/** Tailwind's own palette: a site whose theme leaves it out (site.ts, design.tailwind) has none of these colours. */
const PALETTE = [
  'slate', 'gray', 'zinc', 'neutral', 'stone', 'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal',
  'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose', 'mauve', 'olive', 'mist', 'taupe',
];

/** The utilities that take a colour, before the colour's name: bg-ink, text-ink/80, border-t-paper… */
const COLOURED =
  '(?:bg|text|border(?:-[xytrblse])?|outline|ring(?:-offset)?|inset-ring|shadow|inset-shadow|drop-shadow|text-shadow|fill|stroke|from|via|to|decoration|accent|caret|divide|placeholder)';

/**
 * The colours of a Tailwind theme: the names of its --color-* variables (« --color-ink: #1f1d1b » gives ink), and
 * whether they are its only ones, Tailwind's own palette cleared (« --color-*: initial »).
 */
export function themeColours(css: string): { colours: Set<string>; only: boolean } {
  // Each @theme block whole, the blocks it holds (@keyframes) included.
  const blocks: string[] = [];
  for (const m of css.matchAll(/@theme\b[^{]*\{/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < css.length && depth; i++) depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
    blocks.push(css.slice(m.index + m[0].length, i - 1));
  }
  const theme = blocks.join('\n');
  return {
    colours: new Set([...theme.matchAll(/--color-([a-z0-9-]+)\s*:/gi)].map((m) => m[1].toLowerCase())),
    only: /--color-\*\s*:\s*initial/.test(theme),
  };
}

/**
 * A component's colours against the site's Tailwind theme, in English for the model: a colour written out in a class
 * (bg-[#7a6a12]) is refused, and so is one of Tailwind's own palette (text-red-600) when the theme has cleared it: the
 * site's colours are its theme's (DESIGN.md).
 */
export function tailwindProblems(text: string, { colours: theme, only }: { colours: Set<string>; only: boolean }): string[] {
  const list: string[] = [];
  const written = text.match(new RegExp(`(?<![\\w-])${COLOURED}-\\[(?:color:)?(?:#|rgba?\\(|hsla?\\(|oklch\\(|oklab\\(|lab\\(|lch\\(|color\\()[^\\]]*\\]`, 'g'));
  if (written) list.push(`Colour written out in a class (${[...new Set(written)].slice(0, 3).join(', ')}): use a colour of the theme (${[...theme].join(', ') || 'none yet'}).`);
  if (!only) return list;
  // A theme may name its own shades of these (--color-red-600): those are the site's.
  const named = [...text.matchAll(new RegExp(`(?<![\\w-])${COLOURED}-(${PALETTE.join('|')}|white|black)(?:-(\\d{2,3}))?(?![\\w-])`, 'g'))]
    .filter((m) => !theme.has(m[2] ? `${m[1]}-${m[2]}` : m[1]))
    .map((m) => m[0]);
  if (named.length) {
    list.push(`Colour outside the site's theme (${[...new Set(named)].slice(0, 3).join(', ')}): use one of the theme's (${[...theme].join(', ') || 'none yet'}).`);
  }
  return list;
}
