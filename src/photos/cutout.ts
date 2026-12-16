/**
 * Background removal for product photos, on the device and offline.
 *
 * Product shots are usually taken against a plain or softly shaded backdrop, so this finds the
 * backdrop's colour from the image border and flood-fills it inward. A pixel joins the background
 * if it's close to the backdrop colour and only a small step away from the background pixel next
 * to it, which follows soft shadows and gradients but stops at the bottle's edge. Taps add more
 * fill seeds for leftovers (the gap between a cap and a shoulder, a second backdrop colour).
 * Edges get a soft alpha ramp and the backdrop colour is subtracted from them, so a bottle cut
 * from white doesn't keep a white halo on a dark page.
 *
 * It works on plain RGBA arrays, not canvases, so it runs (and is tested) anywhere.
 */

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface CutoutOptions {
  /** How different from the backdrop a pixel may be and still count as backdrop, 1–40. */
  tolerance: number;
  /** Extra points (image pixels) to remove the region around, e.g. from taps. */
  seeds?: readonly (readonly [number, number])[];
  /** Whether to fill from the border at all (off when only taps should count). */
  fromBorder?: boolean;
}

export interface Cutout {
  /** 0 = background, 255 = kept, in between on soft edges. */
  alpha: Uint8ClampedArray;
  /** Share of the image removed, 0–1. */
  removed: number;
  /** The backdrop colour, taken back out of soft edges; null when there was no single backdrop. */
  background: readonly [number, number, number] | null;
  /** How much of the border was that colour, 0–1. Low means there was no plain backdrop. */
  borderAgreement: number;
  /** Box around what's kept, or null if nothing is. */
  bbox: { x: number; y: number; w: number; h: number } | null;
}

export const DEFAULT_TOLERANCE = 10;

/** Perceptual colour distance (weighted "redmean"), scaled so 0–100 spans black to white. */
export function colorDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db) / 7.65;
}

/** The commonest border colour (5 bits per channel), averaged over the pixels in that bucket. */
export function borderColor(img: Pixels): { color: [number, number, number]; agreement: number } {
  const { data, width: w, height: h } = img;
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  let total = 0;
  const visit = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    if (data[i + 3]! < 128) return; // already transparent: not evidence of a backdrop colour
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const c = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    c.n++;
    c.r += r;
    c.g += g;
    c.b += b;
    counts.set(key, c);
    total++;
  };
  for (let x = 0; x < w; x++) {
    visit(x, 0);
    if (h > 1) visit(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    visit(0, y);
    if (w > 1) visit(w - 1, y);
  }
  let best: { n: number; r: number; g: number; b: number } | undefined;
  for (const c of counts.values()) if (!best || c.n > best.n) best = c;
  if (!best || total === 0) return { color: [255, 255, 255], agreement: 0 };
  // neighbouring buckets are the same backdrop with a little noise; count them as agreeing
  const ref: [number, number, number] = [best.r / best.n, best.g / best.n, best.b / best.n];
  let agreeing = 0;
  for (const c of counts.values()) {
    if (colorDistance(c.r / c.n, c.g / c.n, c.b / c.n, ref[0], ref[1], ref[2]) <= 6) agreeing += c.n;
  }
  return { color: [Math.round(ref[0]), Math.round(ref[1]), Math.round(ref[2])], agreement: agreeing / total };
}

export function cutout(img: Pixels, opts: CutoutOptions): Cutout {
  const { data, width: w, height: h } = img;
  const n = w * h;
  const tol = Math.min(40, Math.max(1, opts.tolerance));
  const step = Math.max(2, tol * 0.45); // the most one neighbour may differ from the next
  const bg = new Uint8Array(n); // 1 = background
  const queue = new Int32Array(n);
  const refs = new Float32Array(n * 3); // the backdrop colour each fill started from

  const { color, agreement } = borderColor(img);

  let head = 0;
  let tail = 0;
  const seed = (p: number, r: number, g: number, b: number) => {
    if (bg[p]) return;
    bg[p] = 1;
    refs[p * 3] = r;
    refs[p * 3 + 1] = g;
    refs[p * 3 + 2] = b;
    queue[tail++] = p;
  };
  const at = (p: number) => [data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!] as const;

  if (opts.fromBorder !== false) {
    const tryBorder = (p: number) => {
      const [r, g, b] = at(p);
      if (data[p * 4 + 3]! < 128 || colorDistance(r, g, b, color[0], color[1], color[2]) <= tol) seed(p, color[0], color[1], color[2]);
    };
    for (let x = 0; x < w; x++) {
      tryBorder(x);
      tryBorder((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      tryBorder(y * w);
      tryBorder(y * w + w - 1);
    }
  }
  for (const [sx, sy] of opts.seeds ?? []) {
    const x = Math.round(sx);
    const y = Math.round(sy);
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const p = y * w + x;
    const [r, g, b] = at(p);
    seed(p, r, g, b);
  }

  while (head < tail) {
    const p = queue[head++]!;
    const x = p % w;
    const [pr, pg, pb] = at(p);
    const rr = refs[p * 3]!;
    const rg = refs[p * 3 + 1]!;
    const rb = refs[p * 3 + 2]!;
    const consider = (q: number) => {
      if (bg[q]) return;
      const qa = data[q * 4 + 3]!;
      const [qr, qg, qb] = at(q);
      const ok = qa < 128 || (colorDistance(qr, qg, qb, rr, rg, rb) <= tol && colorDistance(qr, qg, qb, pr, pg, pb) <= step);
      if (!ok) return;
      bg[q] = 1;
      refs[q * 3] = rr;
      refs[q * 3 + 1] = rg;
      refs[q * 3 + 2] = rb;
      queue[tail++] = q;
    };
    if (x > 0) consider(p - 1);
    if (x < w - 1) consider(p + 1);
    if (p >= w) consider(p - w);
    if (p < n - w) consider(p + w);
  }

  // alpha: background 0, kept 255, with a ramp on kept pixels that touch the background
  const alpha = new Uint8ClampedArray(n);
  let removedCount = 0;
  for (let p = 0; p < n; p++) {
    if (bg[p]) {
      removedCount++;
      continue;
    }
    alpha[p] = data[p * 4 + 3]!;
  }
  for (let p = 0; p < n; p++) {
    if (bg[p]) continue;
    const x = p % w;
    let edgeRef = -1;
    if (x > 0 && bg[p - 1]) edgeRef = p - 1;
    else if (x < w - 1 && bg[p + 1]) edgeRef = p + 1;
    else if (p >= w && bg[p - w]) edgeRef = p - w;
    else if (p < n - w && bg[p + w]) edgeRef = p + w;
    if (edgeRef < 0) continue;
    // An anti-aliased edge pixel is a blend of backdrop and object: estimate how much of it is
    // object from where it sits between the backdrop and the pixel one step further inside.
    const br = refs[edgeRef * 3]!;
    const bgc = refs[edgeRef * 3 + 1]!;
    const bb = refs[edgeRef * 3 + 2]!;
    const inner = p + (p - edgeRef);
    const innerOk = inner >= 0 && inner < n && !bg[inner] && (Math.abs(edgeRef - p) !== 1 || Math.floor(inner / w) === Math.floor(p / w));
    if (!innerOk) continue;
    const [r, g, b] = at(p);
    const [ir, ig, ib] = at(inner);
    const span = colorDistance(ir, ig, ib, br, bgc, bb);
    if (span <= tol * 2) continue; // object about as pale as the backdrop: no reliable estimate, keep it solid
    const a = Math.min(1, Math.max(0.1, colorDistance(r, g, b, br, bgc, bb) / span));
    alpha[p] = Math.round(alpha[p]! * a);
  }

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let p = 0; p < n; p++) {
    if (alpha[p]! <= 16) continue;
    const x = p % w;
    const y = (p - x) / w;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return {
    alpha,
    removed: removedCount / n,
    background: color,
    borderAgreement: agreement,
    bbox: maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
  };
}

/**
 * The finished RGBA pixels: the cut-out alpha applied and, on soft edges, the backdrop colour
 * taken back out of the pixel (un-blending), so no halo of the old background remains.
 */
export function applyCutout(img: Pixels, cut: Cutout): Uint8ClampedArray {
  const out = new Uint8ClampedArray(img.data);
  for (let p = 0; p < img.width * img.height; p++) out[p * 4 + 3] = Math.min(cut.alpha[p]!, img.data[p * 4 + 3]!);
  if (!cut.background) return out;
  const [br, bgc, bb] = cut.background;
  for (let p = 0; p < img.width * img.height; p++) {
    const a = cut.alpha[p]!;
    const i = p * 4;
    if (a === 0 || a === 255 || a === img.data[i + 3]) continue;
    const f = a / 255;
    out[i] = (img.data[i]! - (1 - f) * br) / f;
    out[i + 1] = (img.data[i + 1]! - (1 - f) * bgc) / f;
    out[i + 2] = (img.data[i + 2]! - (1 - f) * bb) / f;
  }
  return out;
}

/** Wraps a ready-made alpha mask (from the smart remover) as a Cutout. */
export function cutFromAlpha(img: Pixels, alpha: Uint8ClampedArray, background: Cutout['background'] = null): Cutout {
  const { width: w, height: h } = img;
  let removed = 0;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let p = 0; p < w * h; p++) {
    if (alpha[p]! < 128) removed++;
    if (alpha[p]! <= 16) continue;
    const x = p % w;
    const y = (p - x) / w;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return {
    alpha,
    removed: removed / (w * h),
    background,
    borderAgreement: borderColor(img).agreement,
    bbox: maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
  };
}
