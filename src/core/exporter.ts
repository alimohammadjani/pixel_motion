// Exporters: PNG (lossless, canvas-free), sprite sheets, GIF89a, ZIP, engine metadata.
import type { Anim, Img, Project } from './types';
import { exportFrame, newImg, scaleNN, setPx, hexToRgba, blit } from './pixels';

// ---------- CRC / PNG ----------
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export const crc32 = (b: Uint8Array, c = 0xffffffff) => { for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return c; };
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const concat = (parts: Uint8Array[]) => { const o = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let off = 0; for (const p of parts) { o.set(p, off); off += p.length; } return o; };
function chunk(type: string, data: Uint8Array): Uint8Array {
  const t = new TextEncoder().encode(type); const body = concat([t, data]); const crc = (crc32(body) ^ 0xffffffff) >>> 0;
  return concat([new Uint8Array(u32(data.length)), body, new Uint8Array(u32(crc))]);
}
function adler(b: Uint8Array) { let a = 1, s = 0; for (let i = 0; i < b.length; i++) { a = (a + b[i]) % 65521; s = (s + a) % 65521; } return ((s << 16) | a) >>> 0; }
function zlibStored(raw: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([0x78, 0x01])];
  for (let i = 0; i < raw.length || i === 0; i += 65535) { const n = Math.min(65535, raw.length - i); const last = i + n >= raw.length ? 1 : 0; parts.push(new Uint8Array([last, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255]), raw.subarray(i, i + n)); if (!raw.length) break; }
  parts.push(new Uint8Array(u32(adler(raw)))); return concat(parts);
}
async function zlibDeflate(raw: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') return zlibStored(raw);
  try { const cs = new CompressionStream('deflate'); const w = cs.writable.getWriter(); void w.write(raw as unknown as BufferSource); void w.close(); return new Uint8Array(await new Response(cs.readable).arrayBuffer()); } catch { return zlibStored(raw); }
}
export async function encodePNG(img: Img): Promise<Uint8Array> {
  const raw = new Uint8Array((img.w * 4 + 1) * img.h);
  for (let y = 0; y < img.h; y++) { raw[y * (img.w * 4 + 1)] = 0; raw.set(img.data.subarray(y * img.w * 4, (y + 1) * img.w * 4), y * (img.w * 4 + 1) + 1); }
  const ihdr = new Uint8Array([...u32(img.w), ...u32(img.h), 8, 6, 0, 0, 0]);
  return concat([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', await zlibDeflate(raw)), chunk('IEND', new Uint8Array(0))]);
}
/** Decodes a PNG/other image file via the browser. Straight alpha is restored by the canvas readback. */
export async function decodeImageFile(file: Blob): Promise<Img> {
  const bmp = await createImageBitmap(file); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!; ctx.imageSmoothingEnabled = false; ctx.drawImage(bmp, 0, 0); const id = ctx.getImageData(0, 0, bmp.width, bmp.height);
  return { w: id.width, h: id.height, data: new Uint8ClampedArray(id.data) };
}

// ---------- sprite sheet ----------
export interface SheetOpts { layout: 'horizontal' | 'vertical' | 'grid'; columns: number; padding: number; spacing: number; scale: number; bg: string }
export interface Cell { x: number; y: number; w: number; h: number }
export function layoutCells(n: number, fw: number, fh: number, o: Pick<SheetOpts, 'layout' | 'columns' | 'padding' | 'spacing'>) {
  const cols = o.layout === 'horizontal' ? n : o.layout === 'vertical' ? 1 : Math.max(1, Math.min(n, Math.round(o.columns))); const rows = Math.ceil(n / cols);
  const cells: Cell[] = []; for (let i = 0; i < n; i++) cells.push({ x: o.padding + (i % cols) * (fw + o.spacing), y: o.padding + Math.floor(i / cols) * (fh + o.spacing), w: fw, h: fh });
  return { w: o.padding * 2 + cols * fw + (cols - 1) * o.spacing, h: o.padding * 2 + rows * fh + (rows - 1) * o.spacing, cells };
}
function finishSheet(img: Img, cells: Cell[], o: SheetOpts) {
  let out = img; if (o.bg && o.bg !== 'transparent') { const bg = newImg(img.w, img.h); const c = hexToRgba(o.bg); for (let y = 0; y < bg.h; y++) for (let x = 0; x < bg.w; x++) setPx(bg.data, bg.w, x, y, c); blit(bg.data, bg.w, bg.h, img.data, img.w, img.h, 0, 0); out = bg; }
  const s = Math.max(1, Math.round(o.scale)); if (s > 1) { out = scaleNN(out, s); cells = cells.map((c) => ({ x: c.x * s, y: c.y * s, w: c.w * s, h: c.h * s })); } return { img: out, cells };
}
export function buildSheet(frames: Img[], o: SheetOpts) {
  const fw = frames[0]?.w ?? 1, fh = frames[0]?.h ?? 1; const L = layoutCells(frames.length, fw, fh, o); const sheet = newImg(L.w, L.h);
  frames.forEach((f, i) => blit(sheet.data, sheet.w, sheet.h, f.data, f.w, f.h, L.cells[i].x, L.cells[i].y)); return finishSheet(sheet, L.cells, o);
}
/** One row per animation (all animations in a single sheet). */
export function buildMultiSheet(rows: Img[][], o: SheetOpts) {
  const fw = rows[0]?.[0]?.w ?? 1, fh = rows[0]?.[0]?.h ?? 1; const cols = Math.max(1, ...rows.map((r) => r.length)); const cells: Cell[][] = [];
  const W = o.padding * 2 + cols * fw + (cols - 1) * o.spacing, H = o.padding * 2 + rows.length * fh + (rows.length - 1) * o.spacing; const sheet = newImg(W, H);
  rows.forEach((r, ri) => { cells.push([]); r.forEach((f, ci) => { const c = { x: o.padding + ci * (fw + o.spacing), y: o.padding + ri * (fh + o.spacing), w: fw, h: fh }; cells[ri].push(c); blit(sheet.data, W, H, f.data, f.w, f.h, c.x, c.y); }); });
  const r = finishSheet(sheet, cells.flat(), o); let k = 0; return { img: r.img, cells: cells.map((row) => row.map(() => r.cells[k++])) };
}

// ---------- metadata ----------
interface MetaAnim { anim: Anim; cells: Cell[] }
export function buildMetadata(p: Project, preset: 'generic' | 'godot' | 'unity', imageName: string, sheet: { w: number; h: number }, list: MetaAnim[], scale: number): { name: string; text: string } {
  const base = imageName.replace(/\.png$/, '');
  if (preset === 'godot') {
    let sub = '', idx = 0; const anims: string[] = [];
    for (const m of list) {
      const fr: string[] = [];
      m.anim.frames.forEach((f, i) => { const c = m.cells[i]; if (!c) return; sub += `[sub_resource type="AtlasTexture" id="a${idx}"]\natlas = ExtResource("1")\nregion = Rect2(${c.x}, ${c.y}, ${c.w}, ${c.h})\n\n`; fr.push(`{\n"duration": ${(f.duration * m.anim.fps / 1000).toFixed(3)},\n"texture": SubResource("a${idx}")\n}`); idx++; });
      anims.push(`{\n"frames": [${fr.join(', ')}],\n"loop": ${m.anim.mode !== 'once'},\n"name": &"${m.anim.name}",\n"speed": ${m.anim.fps}.0\n}`);
    }
    return { name: base + '.tres', text: `[gd_resource type="SpriteFrames" load_steps=${idx + 2} format=3]\n\n[ext_resource type="Texture2D" path="res://${imageName}" id="1"]\n\n${sub}[resource]\nanimations = [${anims.join(', ')}]\n` };
  }
  if (preset === 'unity') {
    const sprites: unknown[] = []; const clips = list.map((m) => ({ name: m.anim.name, direction: m.anim.dir, loop: m.anim.mode !== 'once', sampleRate: m.anim.fps, frames: m.anim.frames.map((f, i) => { const n = `${m.anim.name}_${i}`; const c = m.cells[i]; if (c) sprites.push({ name: n, rect: { x: c.x, y: sheet.h - c.y - c.h, width: c.w, height: c.h }, pivot: { x: 0.5, y: 0 }, alignment: 9 }); return { sprite: n, durationMs: f.duration }; }) }));
    return { name: base + '.unity.json', text: JSON.stringify({ texture: imageName, pixelsPerUnit: 16, filterMode: 'Point', compression: 'None', size: { w: sheet.w, h: sheet.h }, sprites, clips }, null, 2) };
  }
  return { name: base + '.json', text: JSON.stringify({ meta: { app: 'PixelMotion Studio', project: p.name, image: imageName, size: sheet, scale, frameSize: { w: p.w * scale, h: p.h * scale } },
    animations: list.map((m) => ({ name: m.anim.name, direction: m.anim.dir, fps: m.anim.fps, loop: m.anim.mode, tags: m.anim.tags, frames: m.anim.frames.map((f, i) => ({ index: i, duration: f.duration, frame: m.cells[i] })) })) }, null, 2) };
}

// ---------- GIF ----------
function lzw(ix: Uint8Array): number[] {
  const out: number[] = []; let buf = 0, bits = 0; let size = 9; const clear = 256, eoi = 257; let next = 258; let dict = new Map<number, number>();
  const emit = (c: number) => { buf |= c << bits; bits += size; while (bits >= 8) { out.push(buf & 255); buf >>>= 8; bits -= 8; } };
  emit(clear); let cur = ix[0];
  for (let i = 1; i < ix.length; i++) {
    const k = ix[i], key = (cur << 8) | k; const hit = dict.get(key);
    if (hit !== undefined) { cur = hit; continue; }
    emit(cur); if (next === 4096) { emit(clear); dict = new Map(); next = 258; size = 9; } else { if (next >= 1 << size) size++; dict.set(key, next++); } cur = k;
  }
  emit(cur); emit(eoi); if (bits > 0) out.push(buf & 255); return out;
}
export function encodeGIF(frames: { data: Uint8ClampedArray; delay: number }[], w: number, h: number, loop = true): Uint8Array {
  const freq = new Map<number, number>();
  for (const f of frames) for (let i = 0; i < f.data.length; i += 4) if (f.data[i + 3] >= 128) { const k = (f.data[i] << 16) | (f.data[i + 1] << 8) | f.data[i + 2]; freq.set(k, (freq.get(k) || 0) + 1); }
  const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 255).map((e) => e[0]); const pal = [0, ...top]; const lookup = new Map<number, number>(top.map((k, i) => [k, i + 1]));
  const nearest = (k: number) => { let b = 1, bd = Infinity; for (let i = 0; i < top.length; i++) { const c = top[i]; const d = (((c >> 16) & 255) - ((k >> 16) & 255)) ** 2 + (((c >> 8) & 255) - ((k >> 8) & 255)) ** 2 + ((c & 255) - (k & 255)) ** 2; if (d < bd) { bd = d; b = i + 1; } } lookup.set(k, b); return b; };
  const o: number[] = [...'GIF89a'].map((c) => c.charCodeAt(0)); o.push(w & 255, w >> 8, h & 255, h >> 8, 0xf7, 0, 0);
  for (let i = 0; i < 256; i++) { const c = pal[i] ?? 0; o.push((c >> 16) & 255, (c >> 8) & 255, c & 255); }
  if (loop) o.push(0x21, 0xff, 0x0b, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0);
  for (const f of frames) {
    const ix = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) { if (f.data[i * 4 + 3] < 128) { ix[i] = 0; continue; } const k = (f.data[i * 4] << 16) | (f.data[i * 4 + 1] << 8) | f.data[i * 4 + 2]; ix[i] = lookup.get(k) ?? nearest(k); }
    const cs = Math.max(2, Math.round(f.delay / 10)); o.push(0x21, 0xf9, 4, (2 << 2) | 1, cs & 255, cs >> 8, 0, 0);
    o.push(0x2c, 0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8, 0, 8); const data = lzw(ix);
    for (let i = 0; i < data.length; i += 255) { const n = Math.min(255, data.length - i); o.push(n); for (let j = 0; j < n; j++) o.push(data[i + j]); } o.push(0);
  }
  o.push(0x3b); return new Uint8Array(o);
}

// ---------- ZIP (store) ----------
export async function makeZip(files: { name: string; data: Uint8Array }[]): Promise<Uint8Array> {
  const enc = new TextEncoder(); const parts: Uint8Array[] = []; const central: Uint8Array[] = []; let off = 0;
  const le = (n: number, b: number) => { const a = []; for (let i = 0; i < b; i++) a.push((n >>> (8 * i)) & 255); return a; };
  for (const f of files) {
    const name = enc.encode(f.name); const crc = (crc32(f.data) ^ 0xffffffff) >>> 0;
    const lh = new Uint8Array([...le(0x04034b50, 4), ...le(20, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0x21, 2), ...le(crc, 4), ...le(f.data.length, 4), ...le(f.data.length, 4), ...le(name.length, 2), ...le(0, 2)]);
    parts.push(lh, name, f.data);
    central.push(new Uint8Array([...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0x21, 2), ...le(crc, 4), ...le(f.data.length, 4), ...le(f.data.length, 4), ...le(name.length, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(off, 4)]), name);
    off += lh.length + name.length + f.data.length;
  }
  const cd = concat(central); const end = new Uint8Array([...le(0x06054b50, 4), ...le(0, 2), ...le(0, 2), ...le(files.length, 2), ...le(files.length, 2), ...le(cd.length, 4), ...le(off, 4), ...le(0, 2)]);
  return concat([...parts, cd, end]);
}

// ---------- orchestration ----------
export interface ExportFile { name: string; data: Uint8Array; mime: string }
export interface ExportRequest { kind: 'png' | 'sequence' | 'sheet' | 'gif'; scope: 'current' | 'selected' | 'anim' | 'all'; animId: string; frameIndex: number; selected: number[] }
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const safe = (s: string) => s.replace(/[^\w.-]+/g, '_');
export async function runExport(p: Project, req: ExportRequest, onProgress: (done: number, total: number, label: string) => void): Promise<ExportFile[]> {
  const s = p.export; const anim = p.anims.find((a) => a.id === req.animId) ?? p.anims[0]; const so: SheetOpts = { layout: s.layout, columns: s.columns, padding: s.padding, spacing: s.spacing, scale: s.scale, bg: s.bg };
  const idxs = req.scope === 'current' ? [req.frameIndex] : req.scope === 'selected' ? [...req.selected].sort((a, b) => a - b) : anim.frames.map((_, i) => i);
  const render = (a: Anim, i: number) => { const f = exportFrame(p, a.frames[i], s.includeBackground); return s.scale > 1 && req.kind !== 'sheet' ? scaleNN(f, s.scale) : f; };
  const png = async (img: Img): Promise<ExportFile['data']> => encodePNG(img); const base = safe(p.name);
  if (req.kind === 'png' || req.kind === 'sequence') {
    const targets: { a: Anim; i: number }[] = req.scope === 'all' ? p.anims.flatMap((a) => a.frames.map((_, i) => ({ a, i }))) : (req.kind === 'png' ? [req.frameIndex] : idxs).map((i) => ({ a: anim, i }));
    const files: ExportFile[] = [];
    for (let k = 0; k < targets.length; k++) { const { a, i } = targets[k]; onProgress(k, targets.length, `Rendering ${a.name} frame ${i + 1}`); await tick(); files.push({ name: `${base}_${safe(a.name)}_${String(i).padStart(3, '0')}.png`, data: await png(render(a, i)), mime: 'image/png' }); }
    onProgress(targets.length, targets.length, 'Done'); return files;
  }
  if (req.kind === 'gif') {
    const fr = []; for (let k = 0; k < idxs.length; k++) { onProgress(k, idxs.length, `Rendering frame ${idxs[k] + 1}`); await tick(); const img = render(anim, idxs[k]); fr.push({ data: img.data, delay: anim.frames[idxs[k]].duration }); }
    onProgress(idxs.length, idxs.length, 'Encoding GIF'); await tick(); const w = fr.length ? p.w * s.scale : p.w; return [{ name: `${base}_${safe(anim.name)}.gif`, data: encodeGIF(fr, w, p.h * s.scale, anim.mode !== 'once'), mime: 'image/gif' }];
  }
  const list = req.scope === 'all' ? p.anims : [anim]; const total = list.reduce((a, x) => a + x.frames.length, 0) || 1; let done = 0; const imgs: Img[][] = [];
  for (const a of list) { const row: Img[] = []; const use = req.scope === 'all' ? a.frames.map((_, i) => i) : idxs; for (const i of use) { onProgress(done++, total, `Rendering ${a.name} frame ${i + 1}`); await tick(); row.push(render(a, i)); } imgs.push(row); }
  onProgress(total, total, 'Packing sheet'); await tick();
  let sheet: Img; let metaList: MetaAnim[];
  if (req.scope === 'all') { const r = buildMultiSheet(imgs, so); sheet = r.img; metaList = list.map((a, i) => ({ anim: a, cells: r.cells[i] })); }
  else { const r = buildSheet(imgs[0], so); sheet = r.img; metaList = [{ anim: { ...anim, frames: idxs.map((i) => anim.frames[i]) }, cells: r.cells }]; }
  const imageName = `${base}${req.scope === 'all' ? '_all' : '_' + safe(anim.name)}.png`; const files: ExportFile[] = [{ name: imageName, data: await png(sheet), mime: 'image/png' }];
  if (s.metadata) { const m = buildMetadata(p, s.preset, imageName, { w: sheet.w, h: sheet.h }, metaList, s.scale); files.push({ name: m.name, data: new TextEncoder().encode(m.text), mime: 'text/plain' }); }
  return files;
}
export async function downloadFiles(files: ExportFile[], zipName: string) {
  let blob: Blob, name: string;
  if (files.length === 1) { blob = new Blob([files[0].data as BlobPart], { type: files[0].mime }); name = files[0].name; }
  else { blob = new Blob([(await makeZip(files)) as BlobPart], { type: 'application/zip' }); name = zipName; }
  downloadBlob(blob, name);
}
export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
