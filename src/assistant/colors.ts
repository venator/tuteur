// Colours for the Assistant's design work, measured in the tab on a canvas: the main colours of an image (a label or a
// logo, to take a page's colours from it), the colour at points of it, and the contrast between two colours as WCAG 2
// measures it, with axe's formula, as a site's accessibility tests do.

export type Rgb = [number, number, number];

export const WHITE: Rgb = [255, 255, 255];

export const hex = (c: Rgb) => `#${c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;

/** Relative luminance, as WCAG 2 and axe-core compute it. */
export function luminance(c: Rgb): number {
  const [r, g, b] = c.map((x) => {
    const s = x / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast ratio of two opaque colours, from 1 to 21. */
export function reportFailure(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** A ratio as WCAG writes it, rounded down: 4.49 must not read as 4.5. */
export const write = (r: number) => `${(Math.floor(r * 100) / 100).toFixed(2)}:1`;

/** CIE Lab, where a distance is about how different two colours look. */
function lab(c: Rgb): Rgb {
  const [r, g, b] = c.map((x) => {
    const s = x / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const gap = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A colour of an image and the share of its pixels near it. */
export interface Tint {
  rgb: Rgb;
  part: number;
}

/**
 * The main colours of an image's pixels (RGBA, as a canvas gives them; the transparent ones left out): the most
 * frequent colours that look different from one another, each with the pixels nearest it, as their mean colour and
 * share. A small but distinct colour (a label's red title) stays apart from the large grounds.
 */
export function main(data: Uint8ClampedArray, max = 10): Tint[] {
  const cases = new Map<number, { n: number; r: number; g: number; b: number }>();
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    let c = cases.get(k);
    if (!c) cases.set(k, (c = { n: 0, r: 0, g: 0, b: 0 }));
    c.n++;
    c.r += r;
    c.g += g;
    c.b += b;
    total++;
  }
  if (!total) return [];
  const frequent = [...cases.values()]
    .map((c) => ({ rgb: [c.r / c.n, c.g / c.n, c.b / c.n] as Rgb, n: c.n }))
    .sort((a, b) => b.n - a.n)
    .map((c) => ({ ...c, lab: lab(c.rgb) }));
  const chosenOnes: Rgb[] = [];
  for (const c of frequent) {
    if (chosenOnes.length >= max) break;
    if (chosenOnes.every((x) => gap(x, c.lab) > 15)) chosenOnes.push(c.lab);
  }
  const groups = chosenOnes.map(() => ({ n: 0, r: 0, g: 0, b: 0 }));
  for (const c of frequent) {
    let j = 0;
    for (let k = 1; k < chosenOnes.length; k++) if (gap(chosenOnes[k], c.lab) < gap(chosenOnes[j], c.lab)) j = k;
    const g = groups[j];
    g.n += c.n;
    g.r += c.rgb[0] * c.n;
    g.g += c.rgb[1] * c.n;
    g.b += c.rgb[2] * c.n;
  }
  return groups
    .filter((g) => g.n)
    .map((g) => ({ rgb: [g.r / g.n, g.g / g.n, g.b / g.n].map(Math.round) as Rgb, part: g.n / total }))
    .sort((a, b) => b.part - a.part);
}

/** An image of the site, decoded (an SVG too, which createImageBitmap doesn't read). */
async function decoder(image: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(image);
  try {
    const i = new Image();
    i.src = url;
    await i.decode();
    return i;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const canvas = (l: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(l));
  c.height = Math.max(1, Math.round(h));
  return c.getContext('2d', { willReadFrequently: true })!;
};

/** The main colours of an image, read from a copy 200 pixels across at most, and the colour at points of it. */
export async function colorsOf(
  image: Blob,
  points: { x: number; y: number }[],
): Promise<{ width: number; height: number; tints: Tint[]; points: Rgb[] }> {
  const i = await decoder(image);
  const width = i.naturalWidth || i.width;
  const height = i.naturalHeight || i.height;
  const k = Math.min(1, 200 / Math.max(width, height));
  const thumb = canvas(width * k, height * k);
  thumb.drawImage(i, 0, 0, thumb.canvas.width, thumb.canvas.height);
  const tints = main(thumb.getImageData(0, 0, thumb.canvas.width, thumb.canvas.height).data);
  // At a point: the mean of the 5 × 5 pixels around it, at the image's own size.
  const samples = points.map(({ x, y }) => {
    const t = canvas(5, 5);
    const cx = Math.min(width - 3, Math.max(2, (x / 100) * width));
    const cy = Math.min(height - 3, Math.max(2, (y / 100) * height));
    t.drawImage(i, cx - 2.5, cy - 2.5, 5, 5, 0, 0, 5, 5);
    const d = t.getImageData(0, 0, 5, 5).data;
    const sum: Rgb = [0, 0, 0];
    let n = 0;
    for (let j = 0; j < d.length; j += 4) {
      if (d[j + 3] < 128) continue;
      sum[0] += d[j];
      sum[1] += d[j + 1];
      sum[2] += d[j + 2];
      n++;
    }
    return (n ? sum.map((s) => Math.round(s / n)) : [255, 255, 255]) as Rgb;
  });
  return { width, height, tints, points: samples };
}

/**
 * A CSS colour as the screen shows it over another (opaque) one: a translucent colour is mixed with it, as on the page.
 * Null for what isn't a colour, a variable included: its value is in the stylesheet.
 */
export function cssColor(s: string, below: Rgb = WHITE): Rgb | null {
  const text = s.trim();
  if (!text || /var\(/i.test(text) || !CSS.supports('color', text)) return null;
  const t = canvas(1, 1);
  t.fillStyle = hex(below);
  t.fillRect(0, 0, 1, 1);
  t.fillStyle = text;
  t.fillRect(0, 0, 1, 1);
  const [r, g, b] = t.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}
