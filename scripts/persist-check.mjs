import { chromium } from 'playwright'; import { pathToFileURL } from 'node:url'; import path from 'node:path';
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage(); page.on('dialog', d => d.accept());
const errs=[]; page.on('pageerror', e=>errs.push(e.message));
await page.goto(pathToFileURL(path.resolve('dist/index.html')).href); await page.waitForTimeout(400);
await page.getByRole('button',{name:'Start tutorial'}).click(); await page.waitForTimeout(500);
await page.getByText('علامت‌گذاری به‌عنوان انجام‌شده').click(); await page.waitForTimeout(100);
await page.reload(); await page.waitForTimeout(600);
console.log('completed after reload:', await page.evaluate(()=>JSON.parse(localStorage.getItem('pm.ui')).completed));
// workflow A: draw, save, reopen
await page.getByRole('button',{name:'Pixel Editor'}).click(); await page.waitForTimeout(300);
const cv=page.locator('canvas').first(); const bb=await cv.boundingBox(); await page.keyboard.press('p'); await page.mouse.move(bb.x+300,bb.y+200); await page.mouse.down(); await page.mouse.move(bb.x+360,bb.y+240,{steps:5}); await page.mouse.up();
await page.keyboard.press('Control+s'); await page.waitForTimeout(300);
console.log('saved projects:', await page.evaluate(()=>localStorage.getItem('pm.index')));
await page.reload(); await page.waitForTimeout(500); await page.keyboard.press('Control+o'); await page.waitForTimeout(300); console.log('open dialog lists project:', await page.getByText('Untitled').count()>0);
console.log(errs.length?errs:'no errors'); await b.close();
