import type { PhotoType } from '../domain/types';
import { applyCutout, cutout, DEFAULT_TOLERANCE, type Cutout, type Pixels } from './cutout';

/** Working resolution for cutting out; plenty for a bottle shown at a few hundred CSS pixels. */
const WORK_MAX = 900;
/** Size of the stored photo's long side. */
const OUT_MAX = 800;

export class PhotoError extends Error {
  override name = 'PhotoError';
}

/** Decodes an image file into pixels, scaled down to the working size and upright (EXIF). */
export async function decode(blob: Blob): Promise<Pixels> {
  if (!blob.type.startsWith('image/') && blob.type !== '') throw new PhotoError('That file isn’t an image.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    throw new PhotoError('That image couldn’t be read. Try a JPEG, PNG or WebP.');
  }
  try {
    const scale = Math.min(1, WORK_MAX / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas2d(w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    return { data, width: w, height: h };
  } finally {
    bitmap.close();
  }
}

function canvas2d(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new PhotoError('This browser can’t process images.');
  return ctx;
}

export interface Prepared {
  pixels: Pixels;
  cut: Cutout | null;
}

/** Runs background removal; `null` cut means "keep the photo as it is". */
export function prepare(
  pixels: Pixels,
  removeBackground: boolean,
  tolerance = DEFAULT_TOLERANCE,
  seeds: readonly (readonly [number, number])[] = [],
): Prepared {
  if (!removeBackground) return { pixels, cut: null };
  return { pixels, cut: cutout(pixels, { tolerance, seeds }) };
}

/** Draws the result (transparent where removed) on a canvas, cropped to the bottle with a little margin. */
export function render(p: Prepared, maxSide = OUT_MAX): HTMLCanvasElement {
  const { pixels, cut } = p;
  const rgba = cut ? applyCutout(pixels, cut) : pixels.data;
  const box = cut?.bbox ?? { x: 0, y: 0, w: pixels.width, h: pixels.height };
  const pad = cut ? Math.round(Math.max(box.w, box.h) * 0.04) : 0;
  const x0 = Math.max(0, box.x - pad);
  const y0 = Math.max(0, box.y - pad);
  const x1 = Math.min(pixels.width, box.x + box.w + pad);
  const y1 = Math.min(pixels.height, box.y + box.h + pad);
  const full = canvas2d(pixels.width, pixels.height);
  full.putImageData(new ImageData(new Uint8ClampedArray(rgba), pixels.width, pixels.height), 0, 0);
  const scale = Math.min(1, maxSide / Math.max(x1 - x0, y1 - y0));
  const out = canvas2d(Math.max(1, Math.round((x1 - x0) * scale)), Math.max(1, Math.round((y1 - y0) * scale)));
  out.imageSmoothingQuality = 'high';
  out.drawImage(full.canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, out.canvas.width, out.canvas.height);
  return out.canvas;
}

/** Encodes as WebP (keeps transparency, small); PNG where WebP encoding isn't available. */
export async function encode(canvas: HTMLCanvasElement): Promise<{ bytes: ArrayBuffer; type: PhotoType }> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.86));
  if (!blob) throw new PhotoError('The photo couldn’t be saved.');
  const type: PhotoType = blob.type === 'image/webp' ? 'image/webp' : 'image/png'; // toBlob falls back to PNG
  return { bytes: await blob.arrayBuffer(), type };
}

/** The whole pipeline with automatic settings: decode, cut out if there's a plain backdrop, encode. */
export async function autoProcess(blob: Blob): Promise<{ bytes: ArrayBuffer; type: PhotoType; cutOut: boolean }> {
  const pixels = await decode(blob);
  const trial = prepare(pixels, true);
  // Only trust the automatic cut when the border really was one backdrop and the result is plausible.
  const good = trial.cut !== null && trial.cut.borderAgreement >= 0.6 && trial.cut.removed > 0.05 && trial.cut.removed < 0.92;
  const encoded = await encode(render(good ? trial : { pixels, cut: null }));
  return { ...encoded, cutOut: good };
}
