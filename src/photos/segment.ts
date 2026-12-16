/**
 * "Smart" background removal: a small neural network (U²-NetP, 4.6 MB, Apache-2.0) finds the
 * main object in a photo, so a bottle can be cut out of any scene: in a hand, on a shelf, on a
 * patterned cloth. It runs on the device with ONNX Runtime (WebAssembly); nothing is uploaded.
 * The runtime and the model are only downloaded the first time a photo needs them, then cached.
 *
 * The pure steps (resizing into the network's input, turning its output into an alpha mask) are
 * exported for tests; `segment()` ties them to the network.
 */
import type { InferenceSession } from 'onnxruntime-web';
import type { Pixels } from './cutout';

export const MODEL_SIZE = 320;
const MEAN = [0.485, 0.456, 0.406] as const;
const STD = [0.229, 0.224, 0.225] as const;
const MODEL_URL = `${import.meta.env.BASE_URL}models/u2netp.onnx`;

export class SegmentError extends Error {
  override name = 'SegmentError';
}

/**
 * The network's input: the photo squeezed to 320×320 (bilinear), transparent parts on white,
 * scaled by its brightest value and normalised the way U²-Net was trained. CHW float32.
 */
export function toModelInput(img: Pixels, size = MODEL_SIZE): Float32Array {
  const { data, width: w, height: h } = img;
  const rgb = new Float32Array(size * size * 3);
  let max = 0;
  for (let y = 0; y < size; y++) {
    const sy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / size - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(h - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < size; x++) {
      const sx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / size - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(w - 1, x0 + 1);
      const fx = sx - x0;
      for (let c = 0; c < 3; c++) {
        const px = (xx: number, yy: number) => {
          const i = (yy * w + xx) * 4;
          const a = data[i + 3]! / 255;
          return data[i + c]! * a + 255 * (1 - a); // transparent → white
        };
        const v = (px(x0, y0) * (1 - fx) + px(x1, y0) * fx) * (1 - fy) + (px(x0, y1) * (1 - fx) + px(x1, y1) * fx) * fy;
        rgb[(y * size + x) * 3 + c] = v;
        if (v > max) max = v;
      }
    }
  }
  const out = new Float32Array(3 * size * size);
  const plane = size * size;
  const scale = max > 0 ? 1 / max : 1;
  for (let p = 0; p < plane; p++) {
    for (let c = 0; c < 3; c++) out[c * plane + p] = (rgb[p * 3 + c]! * scale - MEAN[c]!) / STD[c]!;
  }
  return out;
}

/**
 * The network's 320×320 saliency map → an alpha mask for the photo: stretched to 0–1, scaled up,
 * its soft edge tightened, and specks away from the main object dropped (anything smaller than a
 * tenth of the biggest piece), so only the bottle (or the bottles) remain.
 */
export function maskToAlpha(raw: Float32Array, size: number, w: number, h: number): Uint8ClampedArray {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of raw) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const range = hi - lo > 1e-6 ? hi - lo : 1;
  const n = w * h;
  const alpha = new Uint8ClampedArray(n);
  const at = (x: number, y: number) => (raw[y * size + x]! - lo) / range;
  for (let y = 0; y < h; y++) {
    const sy = Math.min(size - 1, Math.max(0, ((y + 0.5) * size) / h - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(size - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(size - 1, Math.max(0, ((x + 0.5) * size) / w - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(size - 1, x0 + 1);
      const fx = sx - x0;
      const m = (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) + (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy;
      // smoothstep over 0.3–0.7: the upscaled map's blurry edge becomes a short, clean ramp
      const t = Math.min(1, Math.max(0, (m - 0.3) / 0.4));
      alpha[y * w + x] = Math.round(t * t * (3 - 2 * t) * 255);
    }
  }
  dropSpecks(alpha, w, h);
  return alpha;
}

/** Clears pieces of the mask (4-connected, alpha ≥ 128) under 10% of the largest piece. */
function dropSpecks(alpha: Uint8ClampedArray, w: number, h: number): void {
  const n = w * h;
  const label = new Int32Array(n).fill(-1);
  const sizes: number[] = [];
  const queue = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (label[s] !== -1 || alpha[s]! < 128) continue;
    const id = sizes.length;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    label[s] = id;
    while (head < tail) {
      const p = queue[head++]!;
      const x = p % w;
      const visit = (q: number) => {
        if (label[q] === -1 && alpha[q]! >= 128) {
          label[q] = id;
          queue[tail++] = q;
        }
      };
      if (x > 0) visit(p - 1);
      if (x < w - 1) visit(p + 1);
      if (p >= w) visit(p - w);
      if (p < n - w) visit(p + w);
    }
    sizes.push(tail);
  }
  if (sizes.length < 2) return;
  const keep = Math.max(...sizes) * 0.1;
  // pixels of a dropped piece go; so does the soft rim (alpha < 128) that only touches dropped pieces
  const dropped = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (label[p]! >= 0 && sizes[label[p]!]! < keep) dropped[p] = 1;
  for (let p = 0; p < n; p++) if (dropped[p]) alpha[p] = 0;
  for (let p = 0; p < n; p++) {
    if (alpha[p] === 0 || label[p]! >= 0) continue;
    const x = p % w;
    const near = (q: number) => q >= 0 && q < n && label[q]! >= 0;
    const keptNear = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w].some((q) => near(q) && !dropped[q]);
    const droppedNear = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w].some((q) => q >= 0 && q < n && dropped[q]);
    if (droppedNear && !keptNear) alpha[p] = 0;
  }
}

let session: Promise<InferenceSession> | null = null;

function loadSession(): Promise<InferenceSession> {
  session ??= (async () => {
    const ort = await import('onnxruntime-web/wasm');
    // more threads need cross-origin isolation, which GitHub Pages can't turn on
    ort.env.wasm.numThreads = 1;
    return ort.InferenceSession.create(MODEL_URL, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  })().catch((e: unknown) => {
    session = null; // try again next time (e.g. once back online)
    throw new SegmentError(
      navigator.onLine
        ? `The smart background remover couldn’t start (${e instanceof Error ? e.message : String(e)}).`
        : 'The smart background remover is downloaded the first time it’s used. Connect to the internet once, then try again.',
    );
  });
  return session;
}

/** Alpha mask (0–255 per pixel) of the photo's main object. */
export async function segment(img: Pixels): Promise<Uint8ClampedArray> {
  const s = await loadSession();
  const ort = await import('onnxruntime-web/wasm');
  const input = new ort.Tensor('float32', toModelInput(img), [1, 3, MODEL_SIZE, MODEL_SIZE]);
  const out = await s.run({ [s.inputNames[0]!]: input });
  const first = out[s.outputNames[0]!];
  if (!first || first.data.length < MODEL_SIZE * MODEL_SIZE) throw new SegmentError('The background remover gave no result.');
  // the first map is the fused one; copy it before the tensors are freed
  const raw = (first.data as Float32Array).slice(0, MODEL_SIZE * MODEL_SIZE);
  input.dispose();
  for (const t of Object.values(out)) t.dispose();
  return maskToAlpha(raw, MODEL_SIZE, img.width, img.height);
}
