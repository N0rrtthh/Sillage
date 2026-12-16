import { describe, expect, it } from 'vitest';
import { applyCutout, borderColor, colorDistance, cutout, DEFAULT_TOLERANCE, type Pixels } from '../../src/photos/cutout';

type RGB = readonly [number, number, number];

/** Paints an image from a function of (x, y). */
function image(w: number, h: number, paint: (x: number, y: number) => RGB): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paint(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  return { data, width: w, height: h };
}

const inRect = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1;
const alphaAt = (img: Pixels, a: Uint8ClampedArray, x: number, y: number) => a[y * img.width + x]!;
/** Share of pixels in a box with the given alpha condition. */
function share(img: Pixels, a: Uint8ClampedArray, box: [number, number, number, number], test: (v: number) => boolean) {
  let ok = 0;
  let all = 0;
  for (let y = box[1]; y < box[3]; y++)
    for (let x = box[0]; x < box[2]; x++) {
      all++;
      if (test(alphaAt(img, a, x, y))) ok++;
    }
  return ok / all;
}

const WHITE: RGB = [255, 255, 255];
const WINE: RGB = [107, 29, 53];
// deterministic JPEG-like noise, ±3
const noise = (x: number, y: number) => (((x * 73856093) ^ (y * 19349663)) % 7) - 3;
const noisy = ([r, g, b]: RGB, x: number, y: number): RGB => [r + noise(x, y), g + noise(y, x), b + noise(x + 1, y)];

describe('background removal', () => {
  it('finds a white backdrop and removes it around a bottle', () => {
    const img = image(80, 100, (x, y) => noisy(inRect(x, y, 25, 20, 55, 90) ? WINE : WHITE, x, y));
    const cut = cutout(img, { tolerance: DEFAULT_TOLERANCE });
    expect(colorDistance(...cut.background!, ...WHITE)).toBeLessThan(2);
    expect(cut.borderAgreement).toBeGreaterThan(0.95);
    expect(share(img, cut.alpha, [0, 0, 80, 18], (v) => v === 0)).toBe(1); // backdrop above
    expect(share(img, cut.alpha, [27, 22, 53, 88], (v) => v === 255)).toBe(1); // inside the bottle
    expect(cut.bbox).toEqual({ x: 25, y: 20, w: 30, h: 70 });
    expect(cut.removed).toBeCloseTo(1 - (30 * 70) / (80 * 100), 2);
  });

  it('follows a soft shadow gradient in the backdrop', () => {
    // backdrop darkens from 250 at the top to 205 at the bottom, like a studio sweep
    const img = image(60, 120, (x, y) => {
      if (inRect(x, y, 20, 30, 40, 100)) return [30, 30, 40];
      const v = 250 - Math.round((45 * y) / 119);
      return noisy([v, v, v], x, y);
    });
    const cut = cutout(img, { tolerance: DEFAULT_TOLERANCE });
    expect(share(img, cut.alpha, [0, 100, 60, 120], (v) => v === 0)).toBe(1); // the dark bottom of the sweep is gone too
    expect(share(img, cut.alpha, [21, 31, 39, 99], (v) => v === 255)).toBe(1);
  });

  it('keeps a pale bottle on white, and a white label inside it', () => {
    const CREAM: RGB = [241, 225, 220];
    const img = image(80, 100, (x, y) => {
      if (inRect(x, y, 32, 50, 48, 62)) return WHITE; // label, enclosed by the bottle
      if (inRect(x, y, 20, 20, 60, 90)) return noisy(CREAM, x, y);
      return noisy(WHITE, x, y);
    });
    const cut = cutout(img, { tolerance: DEFAULT_TOLERANCE });
    expect(share(img, cut.alpha, [22, 22, 58, 88], (v) => v === 255)).toBeGreaterThan(0.98);
    expect(share(img, cut.alpha, [32, 50, 48, 62], (v) => v === 255)).toBe(1); // not connected to the border, so kept
    // a tap on the label removes it
    const tapped = cutout(img, { tolerance: DEFAULT_TOLERANCE, seeds: [[40, 55]] });
    expect(share(img, tapped.alpha, [33, 51, 47, 61], (v) => v === 0)).toBe(1);
    expect(share(img, tapped.alpha, [22, 22, 30, 88], (v) => v === 255)).toBe(1); // the bottle stays
  });

  it('says when there is no plain backdrop to find', () => {
    const img = image(50, 50, (x, y) => [(x * 37 + y * 11) % 256, (x * 13 + y * 71) % 256, (x * 91 + y * 29) % 256]);
    expect(borderColor(img).agreement).toBeLessThan(0.3);
    const cut = cutout(img, { tolerance: DEFAULT_TOLERANCE });
    expect(cut.removed).toBeLessThan(0.2);
  });

  it('a higher tolerance removes more', () => {
    const img = image(60, 60, (x, y) => (inRect(x, y, 20, 20, 40, 40) ? [225, 225, 225] : WHITE)); // faint grey square
    expect(share(img, cutout(img, { tolerance: 4 }).alpha, [22, 22, 38, 38], (v) => v === 255)).toBe(1);
    expect(share(img, cutout(img, { tolerance: 30 }).alpha, [22, 22, 38, 38], (v) => v === 0)).toBe(1);
  });

  it('only taps count when border filling is off', () => {
    const img = image(40, 40, (x, y) => (inRect(x, y, 10, 10, 30, 30) ? WINE : WHITE));
    const none = cutout(img, { tolerance: DEFAULT_TOLERANCE, fromBorder: false });
    expect(none.removed).toBe(0);
    const tap = cutout(img, { tolerance: DEFAULT_TOLERANCE, fromBorder: false, seeds: [[20, 20]] });
    expect(share(img, tap.alpha, [10, 10, 30, 30], (v) => v === 0)).toBe(1);
    expect(alphaAt(img, tap.alpha, 2, 2)).toBe(255);
  });

  it('removes the backdrop colour from soft edges (no white halo)', () => {
    // a 50% blend of wine and white along the bottle's left edge
    const BLEND: RGB = [181, 142, 154];
    const img = image(40, 40, (x, y) => (inRect(x, y, 10, 5, 11, 35) ? BLEND : inRect(x, y, 11, 5, 30, 35) ? WINE : WHITE));
    const cut = cutout(img, { tolerance: DEFAULT_TOLERANCE });
    const a = alphaAt(img, cut.alpha, 10, 20);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(255);
    const out = applyCutout(img, cut);
    const i = (20 * 40 + 10) * 4;
    // un-blended, the edge pixel is darker (closer to the wine) than the raw blend
    expect(out[i]!).toBeLessThan(BLEND[0]);
    expect(out[i + 3]).toBe(a);
    // fully kept and fully removed pixels keep their colour
    expect([...out.slice((20 * 40 + 20) * 4, (20 * 40 + 20) * 4 + 4)]).toEqual([...WINE, 255]);
    expect(out[(2 * 40 + 2) * 4 + 3]).toBe(0);
  });

  it('an already transparent image (a PNG cut-out) stays as it is', () => {
    const img = image(30, 30, (x, y) => (inRect(x, y, 10, 10, 20, 20) ? WINE : [0, 0, 0]));
    for (let p = 0; p < 900; p++) {
      const x = p % 30;
      const y = (p - x) / 30;
      if (!inRect(x, y, 10, 10, 20, 20)) img.data[p * 4 + 3] = 0;
    }
    const cut = cutout(img, { tolerance: DEFAULT_TOLERANCE });
    expect(share(img, cut.alpha, [10, 10, 20, 20], (v) => v === 255)).toBe(1);
    expect(cut.bbox).toEqual({ x: 10, y: 10, w: 10, h: 10 });
  });
});
