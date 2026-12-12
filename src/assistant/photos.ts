// Photos the owner drops into the conversation. Before anything else they are redrawn in the browser: that resizes them for
// the site (the build makes the WebP versions) and leaves behind their metadata, GPS position included (AGENTS.md,
// « Images »). The model gets a smaller copy, enough to describe the photo; it looks at the site's own images the same
// way (view_image, tools.ts). A photo can be set before it goes on the site: turned upright, levelled, cropped (frame,
// add_photo).
import { words } from './i18n';

/** An image file opened for drawing, with its size. */
async function open(file: Blob): Promise<{ image: CanvasImageSource; width: number; height: number; close(): void }> {
  try {
    // The camera's orientation is applied, then dropped with the rest of the metadata.
    const b = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { image: b, width: b.width, height: b.height, close: () => b.close() };
  } catch {
    // An SVG drawing (a logo) opens as an <img> only.
    if (file.type !== 'image/svg+xml') throw new Error('illisible');
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode().finally(() => URL.revokeObjectURL(url));
    return { image: img, width: img.naturalWidth || 300, height: img.naturalHeight || 150, close: () => {} };
  }
}

/** Redraws an image file as a JPEG whose longer side is at most `side` pixels, without its metadata. */
export async function redraw(file: Blob, side: number, quality = 0.85): Promise<Blob> {
  let o: Awaited<ReturnType<typeof open>>;
  try {
    o = await open(file);
  } catch {
    // HEIC (iPhone photos) among others: the browser can't open them.
    throw new Error(words.conversation.unreadablePhoto(file instanceof File ? file.name : null));
  }
  const scale = Math.min(1, side / Math.max(o.width, o.height));
  const width = Math.max(1, Math.round(o.width * scale));
  const height = Math.max(1, Math.round(o.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  // JPEG has no transparency: what was transparent (a label cut out, a logo) turns white rather than black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(o.image, 0, 0, width, height);
  o.close();
  return new Promise((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error('Photo illisible.'))), 'image/jpeg', quality));
}

/** The longest side of a photo on the site, in pixels, as the photos already there. */
const SITE_SIDE = 2400;

/** For the site: 2400 pixels at most. */
export const forSite = (f: Blob) => redraw(f, SITE_SIDE);

/** How a photo is set before it goes on the site (add_photo). */
export interface Framing {
  /** Clockwise, in degrees: quarter turns to set it upright, and up to MAX_LEVEL more either way to level it. */
  rotation: number;
  /** The part kept, in % of the photo once turned and levelled. */
  crop: { x: number; y: number; width: number; height: number };
}

/** The most a photo is levelled by, in degrees: beyond, it loses too much of itself. */
export const MAX_LEVEL = 15;

/** A rotation as quarter turns, and the degrees left to level the photo with. */
export function split(rotation: number): { turn: 0 | 90 | 180 | 270; level: number } {
  const q = Math.round(rotation / 90);
  return { turn: ((((q % 4) + 4) % 4) * 90) as 0 | 90 | 180 | 270, level: rotation - q * 90 };
}

/**
 * The share of a photo's width and height kept when it is levelled by `angle` degrees: the largest part of the same
 * proportions, at its centre, that the turned photo covers to its corners.
 */
export function levelled(width: number, height: number, angle: number): number {
  const a = (Math.abs(angle) * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return Math.min(width / (width * c + height * s), height / (width * s + height * c));
}

/** A photo turned, levelled and cropped as `f` says, as a JPEG for the site (2400 pixels at most, without metadata). */
export async function frame(file: Blob, f: Framing): Promise<{ image: Blob; width: number; height: number }> {
  let o: Awaited<ReturnType<typeof open>>;
  try {
    o = await open(file);
  } catch {
    throw new Error("The browser can't read the photo.");
  }
  try {
    const { turn, level } = split(f.rotation);
    const sideways = turn === 90 || turn === 270;
    // The photo upright, then levelled: the crop is in per cent of what is left.
    const [uw, uh] = sideways ? [o.height, o.width] : [o.width, o.height];
    const k = levelled(uw, uh, level);
    const [lw, lh] = [uw * k, uh * k];
    const [cx, cy] = [(f.crop.x / 100) * lw, (f.crop.y / 100) * lh];
    const [cw, ch] = [(f.crop.width / 100) * lw, (f.crop.height / 100) * lh];
    if (cw < 16 || ch < 16) throw new Error(`Part too small: ${Math.round(cw)} × ${Math.round(ch)} pixels of the photo.`);
    const scale = Math.min(1, SITE_SIDE / Math.max(cw, ch));
    const width = Math.max(1, Math.round(cw * scale));
    const height = Math.max(1, Math.round(ch * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    // Read from the last call up: the photo, centred, is turned, put at the centre of the levelled frame, then the part
    // kept is moved to the corner and scaled to its size.
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);
    ctx.translate(lw / 2, lh / 2);
    ctx.rotate(((turn + level) * Math.PI) / 180);
    ctx.drawImage(o.image, -o.width / 2, -o.height / 2, o.width, o.height);
    const image = await new Promise<Blob>((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error("Couldn't write the photo."))), 'image/jpeg', 0.85));
    return { image, width, height };
  } finally {
    o.close();
  }
}

/** For the model: 1568 pixels at most, what both providers look at without shrinking it further. */
export const forModel = (f: Blob) => redraw(f, 1568, 0.8);

/** A Blob as base64, without the « data: » prefix. */
export async function base64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
