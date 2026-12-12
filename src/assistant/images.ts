// Images the Assistant makes from the site's own, such as a texture cut from a picture for the top of a page. Drawn on
// a canvas in the browser: cropped, turned, mirrored, adjusted, made to repeat without a seam, then written at each width
// asked, without metadata. No library: what a texture needs is there.

export interface Recipe {
  /** The part of the source kept, in % of its width and height. */
  crop: { x: number; y: number; width: number; height: number };
  /** Clockwise, in degrees. */
  rotation: 0 | 90 | 180 | 270;
  mirror: '' | 'horizontal' | 'vertical';
  /** Repeats without a seam, across (horizontal), down (vertical) or both, so that a background repeated that way shows no join. */
  seamless: '' | 'horizontal' | 'vertical' | 'both';
  /**
   * How the part joins itself there: followed by its mirror image (mirror), which suits an abstract ground but makes a
   * kaleidoscope of a drawing; or its last quarter faded over its first (fade), the drawing keeping its direction.
   */
  join: 'mirror' | 'fade';
  /** In %, 100 leaves the image as it is; saturation 0 makes it grey. */
  brightness: number;
  contrast: number;
  saturation: number;
  /** The widths written, in pixels; the height follows. */
  widths: number[];
  format: 'image/webp' | 'image/jpeg' | 'image/png';
}

export interface Made {
  files: { width: number; height: number; image: Blob }[];
  /** The source's size, and the size of the part kept, in its pixels. */
  source: { width: number; height: number; vector: boolean };
  part: { width: number; height: number };
  /** How much the part was enlarged for the widest file: above 1, it shows no more detail than the source has. */
  enlargement: number;
}

/** The widest a file may be, and the most pixels drawn at once: a phone's browser runs out of memory beyond. */
export const MAX_WIDTH = 3000;
const MAX_PIXELS = 40_000_000;

async function open(source: Blob): Promise<{ image: CanvasImageSource; width: number; height: number; vector: boolean; close(): void }> {
  if (source.type !== 'image/svg+xml') {
    const b = await createImageBitmap(source, { imageOrientation: 'from-image' });
    return { image: b, width: b.width, height: b.height, vector: false, close: () => b.close() };
  }
  // A drawing (SVG) is drawn at the size asked: enlarging it loses nothing.
  const url = URL.createObjectURL(source);
  const img = new Image();
  img.src = url;
  await img.decode().finally(() => URL.revokeObjectURL(url));
  return { image: img, width: img.naturalWidth || 300, height: img.naturalHeight || 150, vector: true, close: () => {} };
}

function canvas(width: number, height: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

/** Brightness, then contrast, then saturation, on every pixel. */
function adjust(ctx: CanvasRenderingContext2D, brightness: number, contrast: number, saturation: number) {
  if (brightness === 100 && contrast === 100 && saturation === 100) return;
  const { width, height } = ctx.canvas;
  const d = ctx.getImageData(0, 0, width, height);
  const p = d.data;
  const l = brightness / 100;
  const c = contrast / 100;
  const s = saturation / 100;
  for (let i = 0; i < p.length; i += 4) {
    let r = (p[i] * l - 128) * c + 128;
    let g = (p[i + 1] * l - 128) * c + 128;
    let b = (p[i + 2] * l - 128) * c + 128;
    const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = grey + (r - grey) * s;
    g = grey + (g - grey) * s;
    b = grey + (b - grey) * s;
    // Uint8ClampedArray rounds and clamps.
    p[i] = r;
    p[i + 1] = g;
    p[i + 2] = b;
  }
  ctx.putImageData(d, 0, 0);
}

/** The share of the part that fades over its start (join: fade). */
const OVERLAP = 0.25;

/** The part followed by its mirror image, across (times.l = 2) and down (times.h = 2). */
function mirrored(base: CanvasRenderingContext2D, times: { l: number; h: number }): CanvasRenderingContext2D {
  const { width: bl, height: bh } = base.canvas;
  const pattern = canvas(bl * times.l, bh * times.h);
  for (let i = 0; i < times.l; i++) {
    for (let j = 0; j < times.h; j++) {
      pattern.setTransform(i ? -1 : 1, 0, 0, j ? -1 : 1, i ? 2 * bl : 0, j ? 2 * bh : 0);
      pattern.drawImage(base.canvas, 0, 0);
    }
  }
  pattern.setTransform(1, 0, 0, 1, 0, 0);
  return pattern;
}

/**
 * The part with its last quarter faded over its first, across or down: shorter by that quarter, its end then leads into
 * its start, so that it repeats without a join and the drawing keeps its direction.
 */
function faded(part: CanvasRenderingContext2D, across: boolean): CanvasRenderingContext2D {
  const { width: w, height: h } = part.canvas;
  const o = Math.max(1, Math.round((across ? w : h) * OVERLAP));
  const tile = canvas(across ? w - o : w, across ? h : h - o);
  tile.drawImage(part.canvas, 0, 0);
  // The end, opaque at the tile's start and gone where the overlap ends, drawn over the start.
  const [ew, eh] = across ? [o, h] : [w, o];
  const end = canvas(ew, eh);
  end.drawImage(part.canvas, across ? w - o : 0, across ? 0 : h - o, ew, eh, 0, 0, ew, eh);
  const fade = end.createLinearGradient(0, 0, across ? o : 0, across ? 0 : o);
  fade.addColorStop(0, 'rgba(0, 0, 0, 1)');
  fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
  end.globalCompositeOperation = 'destination-in';
  end.fillStyle = fade;
  end.fillRect(0, 0, ew, eh);
  tile.drawImage(end.canvas, 0, 0);
  return tile;
}

const write = (c: HTMLCanvasElement, format: string): Promise<Blob> =>
  new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error("Couldn't write the image."))), format, 0.85));

/** The files, from the source as Recipe says; an error, in French, when it can't be done. */
export async function make(source: Blob, f: Recipe): Promise<Made> {
  let o: Awaited<ReturnType<typeof open>>;
  try {
    o = await open(source);
  } catch {
    throw new Error("The browser can't read the image.");
  }
  try {
    const { x, y, width, height } = f.crop;
    // The part, in the source's pixels.
    const sx = (x / 100) * o.width;
    const sy = (y / 100) * o.height;
    const sl = (width / 100) * o.width;
    const sh = (height / 100) * o.height;
    if (sl < 8 || sh < 8) throw new Error(`Part too small: ${Math.round(sl)} × ${Math.round(sh)} pixels of the source.`);
    const rotated = f.rotation === 90 || f.rotation === 270;
    // Its size once turned and repeated: the files are made from that.
    const across = f.seamless === 'horizontal' || f.seamless === 'both';
    const down = f.seamless === 'vertical' || f.seamless === 'both';
    const repeated = f.join === 'fade' ? 1 - OVERLAP : 2;
    const times = { l: across ? repeated : 1, h: down ? repeated : 1 };
    const partW = (rotated ? sh : sl) * times.l;
    const partH = (rotated ? sl : sh) * times.h;
    const widest = Math.max(...f.widths);
    // A drawing is drawn at the size the widest file needs; an image at its own.
    const scale = o.vector ? Math.max(1, widest / partW) : 1;
    if (partW * scale * partH * scale > MAX_PIXELS) throw new Error('Image too large to draw: take a smaller part.');

    // The part, turned, then mirrored as it now stands (canvas transforms apply last called first).
    const base = canvas((rotated ? sh : sl) * scale, (rotated ? sl : sh) * scale);
    const { width: bl, height: bh } = base.canvas;
    base.translate(bl / 2, bh / 2);
    if (f.mirror) base.scale(f.mirror === 'horizontal' ? -1 : 1, f.mirror === 'vertical' ? -1 : 1);
    base.rotate((f.rotation * Math.PI) / 180);
    const dl = sl * scale;
    const dh = sh * scale;
    base.drawImage(o.image, sx, sy, sl, sh, -dl / 2, -dh / 2, dl, dh);
    base.setTransform(1, 0, 0, 1, 0, 0);
    adjust(base, f.brightness, f.contrast, f.saturation);

    // Made to repeat without a seam.
    let pattern = base;
    if (f.join === 'mirror') pattern = mirrored(base, times);
    else {
      if (across) pattern = faded(pattern, true);
      if (down) pattern = faded(pattern, false);
    }

    const files: Made['files'] = [];
    for (const l of f.widths) {
      const h = Math.max(1, Math.round((l * pattern.canvas.height) / pattern.canvas.width));
      if (h > MAX_WIDTH) throw new Error(`At ${l} pixels wide, the image would be ${h} pixels high: ${MAX_WIDTH} at most.`);
      const output = canvas(l, h);
      // JPEG has no transparency: white rather than black where the source has none.
      if (f.format === 'image/jpeg') {
        output.fillStyle = '#fff';
        output.fillRect(0, 0, l, h);
      }
      output.drawImage(pattern.canvas, 0, 0, l, h);
      const image = await write(output.canvas, f.format);
      if (image.type !== f.format) {
        throw new Error(`This browser doesn't write ${f.format.slice(6).toUpperCase()}: choose a .jpg or .png destination.`);
      }
      files.push({ width: l, height: h, image });
    }
    return {
      files,
      source: { width: o.width, height: o.height, vector: o.vector },
      part: { width: Math.round(sl), height: Math.round(sh) },
      enlargement: o.vector ? 1 : widest / partW,
    };
  } finally {
    o.close();
  }
}
