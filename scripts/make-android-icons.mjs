// Renders the Android launcher icons from public/favicon.svg with the locally installed Chrome.
// Run: node scripts/make-android-icons.mjs  (after `npx cap add android`)
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const res = join(root, 'android', 'app', 'src', 'main', 'res');
const svg = readFileSync(join(root, 'public', 'favicon.svg'), 'utf8');
const WINE = '#6b1d35';
const artOnly = svg.replace(/<rect width="64" height="64"[^>]*\/>/, ''); // drop the background tile
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
async function render(file, size, html) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;width:${size}px;height:${size}px">${html}</body></html>`);
  await page.screenshot({ path: file, omitBackground: true });
}
const sized = (s, px) => s.replace('<svg ', `<svg width="${px}" height="${px}" style="display:block" `);

for (const [d, k] of Object.entries(densities)) {
  const dir = join(res, `mipmap-${d}`);
  // adaptive foreground: 108dp canvas, artwork drawn on 72dp so it stays inside the 66dp safe zone
  const fg = Math.round(108 * k);
  const art = Math.round(72 * k);
  await render(
    join(dir, 'ic_launcher_foreground.png'),
    fg,
    `<div style="display:grid;place-items:center;width:${fg}px;height:${fg}px">${sized(artOnly, art)}</div>`,
  );
  // legacy icons (Android 7 and older launchers): 48dp
  const lg = Math.round(48 * k);
  await render(join(dir, 'ic_launcher.png'), lg, sized(svg, lg));
  await render(
    join(dir, 'ic_launcher_round.png'),
    lg,
    `<div style="width:${lg}px;height:${lg}px;border-radius:50%;overflow:hidden">${sized(svg.replace('rx="14"', 'rx="0"'), lg)}</div>`,
  );
  console.log('wrote', d);
}
await browser.close();

writeFileSync(
  join(res, 'values', 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${WINE}</color>\n</resources>\n`,
);
