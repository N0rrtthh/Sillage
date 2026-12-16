import { PHOTO_MAX_BYTES, type PhotoType } from '../domain/types';
import { applyCutout, cutFromAlpha, cutout, DEFAULT_TOLERANCE, type Cutout, type Pixels } from './cutout';
import { segment } from './segment';

/**
 * Working and stored size of a photo's long side. Big enough to stay sharp at the largest size
 * the app shows a bottle on a 3× phone screen; catalogue photos are smaller and are never enlarged.
 */
const WORK_MAX = 1200;
const OUT_MAX = 1200;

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
    ctx.imageSmoothingQuality = 'high';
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

/**
 * How the background is removed:
 * - backdrop: the backdrop colour is flood-filled from the border (exact on product shots)
 * - smart: the on-device network finds the bottle in any scene (segment.ts)
 * - none: the photo is kept as it is
 */
export type CutMethod = 'backdrop' | 'smart' | 'none';

export interface CutSettings {
  method: CutMethod;
  tolerance: number;
  /** taps: extra areas to remove, in image pixels */
  seeds: readonly (readonly [number, number])[];
  /** taps: areas to bring back (e.g. a cap the remover took for background), in image pixels */
  keeps?: readonly (readonly [number, number])[];
}

export interface Prepared {
  pixels: Pixels;
  cut: Cutout | null;
}

/** A backdrop cut is trusted when the border really was one colour and the result is plausible. */
export function isCleanBackdropCut(cut: Cutout): boolean {
  return cut.borderAgreement >= 0.6 && cut.removed > 0.05 && cut.removed < 0.92;
}

/** A smart cut is trusted when it kept something and removed something. */
export function isPlausibleSmartCut(cut: Cutout): boolean {
  return cut.bbox !== null && cut.removed > 0.03 && cut.removed < 0.97;
}

/** Picks the method for a photo: backdrop fill when it works cleanly, the smart remover otherwise. */
export function chooseMethod(pixels: Pixels): { method: 'backdrop' | 'smart'; trial: Cutout } {
  const trial = cutout(pixels, { tolerance: DEFAULT_TOLERANCE });
  return { method: isCleanBackdropCut(trial) ? 'backdrop' : 'smart', trial };
}

/**
 * Applies the settings. `smartAlpha` is the smart remover's mask, needed for the smart method.
 * Taps remove the region around them in either method.
 */
export function prepare(pixels: Pixels, s: CutSettings, smartAlpha: Uint8ClampedArray | null = null): Prepared {
  if (s.method === 'none') return { pixels, cut: null };
  if (s.method === 'backdrop') return { pixels, cut: restore(pixels, cutout(pixels, { tolerance: s.tolerance, seeds: s.seeds }), s) };
  if (!smartAlpha) return { pixels, cut: null };
  let alpha = smartAlpha;
  if (s.seeds.length) {
    const taps = cutout(pixels, { tolerance: s.tolerance, seeds: s.seeds, fromBorder: false });
    alpha = new Uint8ClampedArray(smartAlpha.length);
    for (let p = 0; p < alpha.length; p++) alpha[p] = Math.min(smartAlpha[p]!, taps.alpha[p]!);
  }
  return { pixels, cut: restore(pixels, cutFromAlpha(pixels, alpha), s) };
}

/** Size of the "bring back" brush: a share of the photo's long side. */
export const KEEP_BRUSH = 0.045;

/** Brings back a soft-edged disc of the photo around each "keep" point (a tap, or a drag). */
function restore(pixels: Pixels, cut: Cutout, s: CutSettings): Cutout {
  if (!s.keeps?.length) return cut;
  const { width: w, height: h } = pixels;
  const r = Math.max(3, Math.max(w, h) * KEEP_BRUSH);
  const alpha = new Uint8ClampedArray(cut.alpha);
  for (const [cx, cy] of s.keeps) {
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > r) continue;
        const p = y * w + x;
        const k = Math.min(1, (r - d) / 2); // 2-pixel feather
        alpha[p] = Math.max(alpha[p]!, Math.round(pixels.data[p * 4 + 3]! * k));
      }
    }
  }
  return cutFromAlpha(pixels, alpha, cut.background);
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

/**
 * Encodes as lossless WebP: every pixel is kept exactly, transparency included, and the file is
 * still far smaller than a PNG. libwebp runs as WebAssembly, so it's the same in every browser.
 * If a photo would still be over the storage limit it is made smaller in size, never lossy.
 */
export async function encode(canvas: HTMLCanvasElement): Promise<{ bytes: ArrayBuffer; type: PhotoType }> {
  const { default: encodeWebp } = await import('@jsquash/webp/encode');
  let source = canvas;
  for (let attempt = 0; attempt < 6; attempt++) {
    const ctx = source.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new PhotoError('This browser can’t process images.');
    const data = ctx.getImageData(0, 0, source.width, source.height);
    let bytes: ArrayBuffer;
    try {
      // exact: 0 lets the encoder simplify the colour of fully transparent pixels (invisible anyway)
      bytes = await encodeWebp(data, { lossless: 1, quality: 100, method: 4, exact: 0 });
    } catch (e) {
      throw new PhotoError(`The photo couldn’t be saved (${e instanceof Error ? e.message : String(e)}).`);
    }
    if (bytes.byteLength <= PHOTO_MAX_BYTES) return { bytes, type: 'image/webp' };
    const smaller = canvas2d(Math.max(1, Math.round(source.width * 0.85)), Math.max(1, Math.round(source.height * 0.85)));
    smaller.imageSmoothingQuality = 'high';
    smaller.drawImage(source, 0, 0, smaller.canvas.width, smaller.canvas.height);
    source = smaller.canvas;
  }
  throw new PhotoError('That photo is too detailed to store.');
}

export interface Processed {
  bytes: ArrayBuffer;
  type: PhotoType;
  method: CutMethod;
  /** why the background was kept, when it was */
  problem: string | null;
}

/**
 * The whole pipeline with automatic settings: decode, remove the background (backdrop fill on
 * plain backdrops, the smart remover on anything else), encode. If the smart remover can't run
 * (never downloaded and offline), the photo is kept whole rather than lost, and `problem` says why.
 */
export async function autoProcess(blob: Blob): Promise<Processed> {
  const pixels = await decode(blob);
  const { method, trial } = chooseMethod(pixels);
  let prepared: Prepared = { pixels, cut: null };
  let used: CutMethod = 'none';
  let problem: string | null = null;
  if (method === 'backdrop') {
    prepared = { pixels, cut: trial };
    used = 'backdrop';
  } else {
    try {
      const cut = cutFromAlpha(pixels, await segment(pixels));
      if (isPlausibleSmartCut(cut)) {
        prepared = { pixels, cut };
        used = 'smart';
      } else problem = 'No clear bottle was found in this photo.';
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e);
    }
  }
  const encoded = await encode(render(prepared));
  return { ...encoded, method: used, problem };
}
