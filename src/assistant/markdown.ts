// The little Markdown the models write in their replies, read into a tree that RichText.svelte draws with Svelte's
// own elements: paragraphs, lists, bold, italic, code. Nothing is ever read as HTML (no {@html}), so whatever a reply
// holds stays text. Links, images, tables and raw HTML are not drawn: they show as written.

/** A run of text and its style. */
export interface Chunk {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
}

/** A block of the reply: a paragraph (its lines), a heading (drawn as a bold line), a list, or a block of code. */
export type Block =
  | { type: 'paragraphe'; lines: Chunk[][] }
  | { type: 'titre'; chunks: Chunk[] }
  | { type: 'liste'; ordered: boolean; start: number; elements: Chunk[][][] }
  | { type: 'code'; text: string };

const TITLE = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s*[-*•+]\s+(.*)$/;
const NUMBER = /^\s*(\d{1,9})[.)]\s+(.*)$/;
const FENCE = /^\s*(```|~~~)/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;

/** The reply's text, as blocks. */
export function readMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let current: Block | null = null;
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(FENCE);
    if (fence) {
      // Code, as written, up to its closing fence (or the end, while the reply is still coming).
      const end = lines.findIndex((l, j) => j > i && l.trim().startsWith(fence[1]));
      blocks.push({ type: 'code', text: lines.slice(i + 1, end < 0 ? undefined : end).join('\n') });
      i = end < 0 ? lines.length : end;
      current = null;
      continue;
    }
    if (!line.trim() || RULE.test(line)) {
      current = null;
      continue;
    }
    const title = line.match(TITLE);
    if (title) {
      blocks.push({ type: 'titre', chunks: online(title[1]) });
      current = null;
      continue;
    }
    const bullet = line.match(BULLET);
    const number = bullet ? null : line.match(NUMBER);
    if (bullet || number) {
      const ordered = !!number;
      if (current?.type !== 'liste' || current.ordered !== ordered) {
        current = { type: 'liste', ordered, start: number ? Number(number[1]) : 1, elements: [] };
        blocks.push(current);
      }
      current.elements.push([online(bullet ? bullet[1] : number![2])]);
      continue;
    }
    // A line under a list item, set in, carries on that item; any other line goes on the paragraph.
    if (current?.type === 'liste' && /^\s+/.test(line)) {
      current.elements[current.elements.length - 1].push(online(line.trim()));
      continue;
    }
    if (current?.type !== 'paragraphe') {
      current = { type: 'paragraphe', lines: [] };
      blocks.push(current);
    }
    current.lines.push(online(line.trim()));
  }
  return blocks;
}

type Style = Omit<Chunk, 'text'>;

// Bold and italic only between marks that hug their text, so that a lone star (« 5 * 3 ») stays a star.
const BOLD = /\*\*(?=\S)([\s\S]*?\S)\*\*/;
const ITALIC = /(?<![*\p{L}\p{N}])\*(?=[^\s*])([\s\S]*?[^\s*])\*(?![*\p{L}\p{N}])/u;

/** A line's runs of text: code first, as written, then bold and italic around the rest. */
export function online(text: string): Chunk[] {
  const chunks = text
    .split(/(`[^`\n]+`)/)
    .flatMap((p) => (/^`[^`]+`$/.test(p) ? [{ text: p.slice(1, -1), code: true }] : emphasis(p, {})));
  // Neighbours of the same style, as one.
  return chunks.reduce<Chunk[]>((acc, m) => {
    const d = acc.at(-1);
    if (d && !d.code && !m.code && !!d.bold === !!m.bold && !!d.italic === !!m.italic) d.text += m.text;
    else if (m.text) acc.push({ ...m });
    return acc;
  }, []);
}

function emphasis(text: string, style: Style): Chunk[] {
  if (!text) return [];
  const g = BOLD.exec(text);
  const i = ITALIC.exec(text);
  const m = g && (!i || g.index <= i.index) ? { r: g, bold: true } : i ? { r: i, bold: false } : null;
  if (!m) return [{ text, ...style }];
  const start = m.r.index;
  const end = start + m.r[0].length;
  return [
    ...emphasis(text.slice(0, start), style),
    ...emphasis(m.r[1], m.bold ? { ...style, bold: true } : { ...style, italic: true }),
    ...emphasis(text.slice(end), style),
  ];
}
