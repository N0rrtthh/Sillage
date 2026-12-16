import { describe, expect, it } from 'vitest';
import type { Pixels } from '../../src/photos/cutout';
import { chooseMethod, isCleanBackdropCut, KEEP_BRUSH, prepare } from '../../src/photos/image';
import { maskToAlpha, MODEL_SIZE, toModelInput } from '../../src/photos/segment';

type RGBA = readonly [number, number, number, number];
function image(w: number, h: number, paint: (x: number, y: number) => RGBA): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data.set(paint(x, y), i);
    }
  return { data, width: w, height: h };
}
const inRect = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1;
const WINE: RGBA = [107, 29, 53, 255];
const WHITE: RGBA = [255, 255, 255, 255];
// a "busy" backdrop: hard-edged tiles of very different colours
const busy = (x: number, y: number): RGBA => [((x >> 3) * 53) % 256, ((y >> 3) * 97) % 256, (((x + y) >> 3) * 31) % 256, 255];

describe('smart remover: network input', () => {
  it('is CHW, scaled by the brightest value and normalised like U²-Net’s training', () => {
    const t = toModelInput(
      image(40, 30, () => WHITE),
      8,
    );
    expect(t).toHaveLength(3 * 8 * 8);
    // white → (1 - mean) / std, per channel plane
    expect(t[0]).toBeCloseTo((1 - 0.485) / 0.229, 4);
    expect(t[64]).toBeCloseTo((1 - 0.456) / 0.224, 4);
    expect(t[128]).toBeCloseTo((1 - 0.406) / 0.225, 4);
  });

  it('puts transparent pixels on white', () => {
    const t = toModelInput(
      image(10, 10, () => [0, 0, 0, 0]),
      4,
    );
    expect(t[0]).toBeCloseTo((1 - 0.485) / 0.229, 4);
  });

  it('resizes with interpolation: a left-black, right-white image stays split', () => {
    const t = toModelInput(
      image(64, 64, (x) => (x < 32 ? [0, 0, 0, 255] : WHITE)),
      16,
    );
    expect(t[0]).toBeLessThan(0); // left: dark
    expect(t[15]).toBeGreaterThan(2); // right: white
  });
});

describe('smart remover: network output → alpha', () => {
  const map = (f: (x: number, y: number) => number, size = 32) => {
    const raw = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) raw[y * size + x] = f(x, y);
    return raw;
  };

  it('stretches the map, scales it up and gives a clean edge', () => {
    // raw values in an arbitrary range, as the network gives them
    const raw = map((x, y) => (inRect(x, y, 8, 4, 24, 28) ? 7.5 : -3));
    const a = maskToAlpha(raw, 32, 64, 64);
    expect(a).toHaveLength(64 * 64);
    expect(a[32 * 64 + 32]).toBe(255); // inside
    expect(a[2 * 64 + 2]).toBe(0); // outside
    const ramp = [...a.slice(32 * 64, 33 * 64)].filter((v) => v > 0 && v < 255);
    expect(ramp.length).toBeLessThanOrEqual(6); // a short ramp, not a blur
  });

  it('drops specks away from the main object but keeps a second bottle', () => {
    const raw = map((x, y) => (inRect(x, y, 4, 4, 14, 28) || inRect(x, y, 18, 4, 26, 26) || inRect(x, y, 29, 29, 30, 30) ? 1 : 0));
    const a = maskToAlpha(raw, 32, 32, 32);
    expect(a[16 * 32 + 8]).toBe(255); // main bottle
    expect(a[16 * 32 + 21]).toBe(255); // second bottle: big enough to stay
    expect(a[29 * 32 + 29]).toBe(0); // one-pixel speck: gone
  });
});

describe('choosing how to remove the background', () => {
  it('uses the exact backdrop fill on a plain shop backdrop', () => {
    const img = image(60, 80, (x, y) => (inRect(x, y, 20, 15, 40, 70) ? WINE : WHITE));
    const { method, trial } = chooseMethod(img);
    expect(method).toBe('backdrop');
    expect(isCleanBackdropCut(trial)).toBe(true);
  });

  it('uses the smart remover on a busy background', () => {
    const img = image(60, 80, (x, y) => (inRect(x, y, 20, 15, 40, 70) ? WINE : busy(x, y)));
    expect(chooseMethod(img).method).toBe('smart');
  });

  it('smart: the network’s mask, minus tapped areas, plus brushed-back areas', () => {
    const img = image(60, 80, (x, y) => (inRect(x, y, 20, 15, 40, 70) ? WINE : busy(x, y)));
    // pretend the network kept the bottle but missed its top (a cap)
    const mask = new Uint8ClampedArray(60 * 80);
    for (let y = 30; y < 70; y++) for (let x = 20; x < 40; x++) mask[y * 60 + x] = 255;
    const none = prepare(img, { method: 'smart', tolerance: 10, seeds: [] }, null);
    expect(none.cut).toBeNull(); // no mask yet: nothing to cut with
    const plain = prepare(img, { method: 'smart', tolerance: 10, seeds: [] }, mask);
    expect(plain.cut!.alpha[20 * 60 + 30]).toBe(0); // the cap is missing
    expect(plain.cut!.background).toBeNull(); // no single backdrop colour to take out of edges
    const r = Math.max(60, 80) * KEEP_BRUSH;
    const kept = prepare(img, { method: 'smart', tolerance: 10, seeds: [], keeps: [[30, 20]] }, mask);
    expect(kept.cut!.alpha[20 * 60 + 30]).toBe(255); // brushed back
    expect(kept.cut!.alpha[20 * 60 + Math.round(30 + r + 2)]).toBe(0); // only within the brush
    expect(kept.cut!.bbox!.y).toBeLessThan(20); // and the crop grows to include it
    const tapped = prepare(img, { method: 'smart', tolerance: 10, seeds: [[30, 50]] }, mask);
    expect(tapped.cut!.alpha[50 * 60 + 30]).toBe(0); // a tap on the (single-colour) bottle removes it
  });

  it('keeping the background cuts nothing', () => {
    const img = image(10, 10, () => WHITE);
    expect(prepare(img, { method: 'none', tolerance: 10, seeds: [] }).cut).toBeNull();
  });
});

it('the network input size is what U²-NetP expects', () => expect(MODEL_SIZE).toBe(320));
