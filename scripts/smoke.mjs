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
const appliedBefore = await page.getByText(/Applied pixel layers \(/).innerText();
// Both New draft controls must produce observable, distinct drafts without implicitly applying them.
const draftName = page.locator('label').filter({ hasText: 'Name' }).locator('input').first(); const initialDraft = await draftName.inputValue();
await page.getByText('New draft', { exact: true }).click(); await page.waitForTimeout(100); const firstDraft = await draftName.inputValue();
if (firstDraft === initialDraft || !/\d$/.test(firstDraft)) throw new Error(`New draft did not create a visible numbered name: ${initialDraft} → ${firstDraft}`);
if (!(await page.locator('.fixed.bottom-9').innerText()).includes('New effect draft')) throw new Error('New draft confirmation toast is missing');
await page.getByText('New draft', { exact: true }).click(); await page.waitForTimeout(100); const secondDraft = await draftName.inputValue();
if (secondDraft === firstDraft) throw new Error(`Repeated New draft did not change the name: ${firstDraft}`);
await page.getByTitle('New draft').click(); await page.waitForTimeout(100); const thirdDraft = await draftName.inputValue();
if (thirdDraft === secondDraft) throw new Error(`Header New draft did not change the name: ${secondDraft}`);
const appliedAfter = await page.getByText(/Applied pixel layers \(/).innerText();
if (appliedAfter !== appliedBefore) throw new Error(`New draft implicitly changed project layers: ${appliedBefore} → ${appliedAfter}`);
await page.getByRole('button', { name: 'Magic Burst', exact: true }).first().click();
await page.getByRole('button', { name: 'Apply to whole animation', exact: true }).click(); await page.waitForTimeout(400);
await page.getByRole('button', { name: 'Pixel Editor' }).first().click(); await page.waitForTimeout(500); await shot('10-after-bake');
// export dialog
await page.keyboard.press('Control+e'); await page.waitForTimeout(300); await shot('11-export');
const dl = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export', exact: true }).last().click(); const d = await dl; console.log('download:', d.suggestedFilename());
// Effects lesson: bilingual navigation and automatic events must survive Open in the app.
await page.getByRole('button', { name: 'Learning Center' }).first().click(); await page.waitForTimeout(300);
await page.getByRole('button', { name: 'EN', exact: true }).click();
await page.getByText('Choose a target and preview an effect', { exact: true }).first().click(); await page.waitForTimeout(350);
if (await page.locator('figure canvas').count() !== 6) throw new Error('Effects overview did not render its three rig/effect comparison pairs');
await page.getByRole('button', { name: 'Open in the app' }).click(); await page.locator('select').first().selectOption({ index: 0 });
await page.getByRole('button', { name: 'Magic Burst', exact: true }).first().click(); await page.getByRole('button', { name: 'Play effect preview' }).click(); await page.waitForTimeout(150); await page.getByRole('button', { name: 'Pause effect preview' }).click();
await page.getByRole('button', { name: 'Learning Center' }).first().click(); await page.waitForTimeout(200);
for (const text of ['In Effects, choose a Rig clip or Raster animation', 'Choose a ready-made effect such as Magic Burst', 'Press Play to preview it and move between frames']) {
  if (!(await page.locator('label').filter({ hasText: text }).locator('input[type=checkbox]').isChecked())) throw new Error(`Effects overview did not detect step: ${text}`);
}
await shot('12-effects-overview-auto');
await page.getByText('Create a new effect with New draft', { exact: true }).first().click(); await page.waitForTimeout(150);
await page.getByRole('button', { name: 'Open in the app' }).click(); await page.getByText('New draft', { exact: true }).click(); await page.waitForTimeout(100);
await page.getByRole('button', { name: 'Learning Center' }).first().click(); await page.waitForTimeout(200);
const autoStep = page.locator('label').filter({ hasText: 'Press New draft and look for' }).locator('input[type=checkbox]');
if (!(await autoStep.isChecked())) throw new Error('Effect lesson did not detect effect:new after returning from the app');
await shot('13-effects-draft-auto');
await page.getByRole('button', { name: /Next lesson/ }).click(); await page.waitForTimeout(100);
if (!(await page.getByRole('heading', { name: 'Tune an effect and save a custom preset' }).isVisible())) throw new Error('Effects Next lesson navigation failed');
await page.getByRole('button', { name: /Previous lesson/ }).click(); await page.waitForTimeout(100);
await page.getByRole('button', { name: 'فارسی', exact: true }).click();
if (!(await page.getByRole('heading', { name: 'ساخت افکت جدید با New draft' }).isVisible())) throw new Error('Persian Effects lesson failed to open');
// Existing progress persistence check.
await page.getByText('ساخت و کپی فریم‌ها').first().click(); await page.waitForTimeout(400); await shot('14-lesson-fa');
await page.getByText('Mark').or(page.getByText('علامت‌گذاری')).first().click(); await page.waitForTimeout(200);
await page.reload(); await page.waitForTimeout(600); await page.getByRole('button', { name: 'Learning Center' }).first().click().catch(() => {}); await page.waitForTimeout(300); await shot('15-progress-after-reload');
await browser.close();
if (errors.length) throw new Error('Browser runtime errors:\n' + [...new Set(errors)].join('\n'));
console.log('No runtime errors.');
