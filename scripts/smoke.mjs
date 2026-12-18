// End-to-end smoke test: node scripts/smoke.mjs  (requires `npm run build` and `npx playwright install chromium`)
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const out = 'smoke-shots'; fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true }); const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message)); page.on('console', (m) => m.type() === 'error' && errors.push('CONSOLE ' + m.text()));
page.on('dialog', (d) => d.accept());
await page.goto(pathToFileURL(path.resolve('dist/index.html')).href); await page.waitForTimeout(500);
const shot = async (n) => page.screenshot({ path: `${out}/${n}.png` });
await shot('01-welcome');
await page.getByText('Open the Knight sample').click(); await page.waitForTimeout(500); await shot('02-pixel-sample');
// draw on the canvas
const cv = page.locator('canvas').first(); const bb = await cv.boundingBox();
await page.keyboard.press('p'); await page.mouse.move(bb.x + 400, bb.y + 300); await page.mouse.down(); await page.mouse.move(bb.x + 480, bb.y + 340, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(200);
await page.keyboard.press('Control+z'); await page.keyboard.press('Control+Shift+z');
await page.keyboard.press('Alt+n'); await page.keyboard.press('Alt+o'); await page.waitForTimeout(200); await shot('03-pixel-frames-onion');
await page.keyboard.press('Enter'); await page.waitForTimeout(600); await page.keyboard.press('Enter');
for (const [name, label] of [['04-character', 'Character Setup'], ['05-rigging', 'Rigging'], ['06-animation', 'Animation Studio'], ['07-effects', 'Effects'], ['08-ref3d', '2.5D / 3D Reference'], ['09-learn', 'Learning Center']]) {
  await page.getByRole('button', { name: label, exact: false }).first().click(); await page.waitForTimeout(700); await shot(name);
}
// animation: add a synchronized clip effect, bake, then apply a raster effect
await page.getByRole('button', { name: 'Animation Studio' }).first().click(); await page.waitForTimeout(400);
await page.getByRole('button', { name: 'Add to clip', exact: true }).click(); await page.waitForTimeout(150);
await page.getByText('Render front', { exact: false }).first().click(); await page.waitForTimeout(500);
await page.getByRole('button', { name: 'Effects', exact: true }).first().click(); await page.waitForTimeout(300);
const target = page.locator('select').first(); await target.selectOption({ index: (await target.locator('option').count()) - 1 }); // newest raster Bake
await page.getByRole('button', { name: 'Magic Burst', exact: true }).first().click();
await page.getByRole('button', { name: 'Apply to whole animation', exact: true }).click(); await page.waitForTimeout(400);
await page.getByRole('button', { name: 'Pixel Editor' }).first().click(); await page.waitForTimeout(500); await shot('10-after-bake');
// export dialog
await page.keyboard.press('Control+e'); await page.waitForTimeout(300); await shot('11-export');
const dl = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export', exact: true }).last().click(); const d = await dl; console.log('download:', d.suggestedFilename());
// learning center lesson
await page.getByRole('button', { name: 'Learning Center' }).first().click(); await page.waitForTimeout(300);
await page.getByText('ساخت و کپی فریم‌ها').first().click(); await page.waitForTimeout(400); await shot('12-lesson-fa');
await page.getByText('Mark').or(page.getByText('علامت‌گذاری')).first().click(); await page.waitForTimeout(200);
await page.reload(); await page.waitForTimeout(600); await page.getByRole('button', { name: 'Learning Center' }).first().click().catch(() => {}); await page.waitForTimeout(300); await shot('13-progress-after-reload');
await browser.close();
if (errors.length) throw new Error('Browser runtime errors:\n' + [...new Set(errors)].join('\n'));
console.log('No runtime errors.');
