// Assisted character segmentation: connected components, colour regions, background/edge detection, heuristic humanoid split.
import { uid, type Img, type Part, type PartCat } from './types';
import { defaultPivot, defaultZ } from './rig';
import { maskBBox } from './pixels';

export function opaqueMask(img: Img): Uint8Array { const m = new Uint8Array(img.w * img.h); for (let i = 0; i < m.length; i++) m[i] = img.data[i * 4 + 3] > 0 ? 1 : 0; return m; }

/** Connected-component labelling of a binary mask. labels: 0 = none, 1.. = component. */
export function components(mask: Uint8Array, w: number, h: number, eight = true) {
  const labels = new Int32Array(w * h); const sizes: number[] = [0]; let n = 0;
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || labels[s]) continue; n++; let size = 0; const st = [s]; labels[s] = n;
    while (st.length) {
      const i = st.pop()!; size++; const x = i % w, y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || (!eight && dx && dy)) continue; const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx; if (mask[j] && !labels[j]) { labels[j] = n; st.push(j); }
      }
    }
    sizes.push(size);
  }
  return { labels, count: n, sizes };
}
export function componentMask(img: Img, x: number, y: number, eight = true): Uint8Array {
  const { labels } = components(opaqueMask(img), img.w, img.h, eight); const l = labels[y * img.w + x]; const m = new Uint8Array(img.w * img.h);
  if (l) for (let i = 0; i < m.length; i++) if (labels[i] === l) m[i] = 1; return m;
}
/** Region of identical colour (contiguous or global). */
export function colorRegion(img: Img, x: number, y: number, contiguous = true, tol = 0): Uint8Array {
  const { w, h, data: d } = img; const m = new Uint8Array(w * h); if (x < 0 || y < 0 || x >= w || y >= h) return m;
  const o = (y * w + x) * 4; const eq = (i: number) => Math.abs(d[i] - d[o]) <= tol && Math.abs(d[i + 1] - d[o + 1]) <= tol && Math.abs(d[i + 2] - d[o + 2]) <= tol && d[i + 3] > 0 === d[o + 3] > 0;
  if (!contiguous) { for (let i = 0; i < w * h; i++) if (eq(i * 4)) m[i] = 1; return m; }
  const st = [y * w + x]; m[st[0]] = 1;
  while (st.length) { const i = st.pop()!; const cx = i % w, cy = (i / w) | 0; for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) { if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const j = ny * w + nx; if (!m[j] && eq(j * 4)) { m[j] = 1; st.push(j); } } }
  return m;
}
/** Background = transparent pixels, or the colour of the corners flood-filled from the border. */
export function backgroundMask(img: Img): Uint8Array {
  const { w, h, data: d } = img; const m = new Uint8Array(w * h); const corner = [0, w - 1, (h - 1) * w, h * w - 1].map((i) => i * 4);
  const bg = corner.map((i) => [d[i], d[i + 1], d[i + 2], d[i + 3]]); const ref = bg.filter((c) => c.every((v, k) => v === bg[0][k])).length >= 3 ? bg[0] : null;
  const isBg = (i: number) => d[i + 3] === 0 || (!!ref && ref[3] > 0 && d[i] === ref[0] && d[i + 1] === ref[1] && d[i + 2] === ref[2]);
  const st: number[] = []; const push = (x: number, y: number) => { const j = y * w + x; if (!m[j] && isBg(j * 4)) { m[j] = 1; st.push(j); } };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); } for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (st.length) { const i = st.pop()!; const x = i % w, y = (i / w) | 0; if (x > 0) push(x - 1, y); if (x < w - 1) push(x + 1, y); if (y > 0) push(x, y - 1); if (y < h - 1) push(x, y + 1); }
  return m;
}
/** Pixels whose colour differs from a 4-neighbour (or alpha edge). */
export function edgeMask(img: Img): Uint8Array {
  const { w, h, data: d } = img; const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; if (!d[i + 3]) continue;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) { m[y * w + x] = 1; break; } const j = (ny * w + nx) * 4;
      if (!d[j + 3] || d[j] !== d[i] || d[j + 1] !== d[i + 1] || d[j + 2] !== d[i + 2]) { m[y * w + x] = 1; break; }
    }
  }
  return m;
}
export const andNot = (a: Uint8Array, b: Uint8Array | null) => { const o = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] && !(b && b[i]) ? 1 : 0; return o; };

const NAMES: Record<PartCat, string> = { head: 'Head', hair: 'Hair', torso: 'Torso', armUpper: 'Upper Arm', armLower: 'Lower Arm', legUpper: 'Thigh', legLower: 'Shin', clothing: 'Clothing', accessory: 'Accessory', custom: 'Custom Part' };
export const partName = (cat: PartCat, side: '' | 'L' | 'R') => (side ? (side === 'L' ? 'Left ' : 'Right ') : '') + NAMES[cat];

/** Creates a part by copying the source pixels (source image is never modified). */
export function extractPart(img: Img, mask: Uint8Array, cat: PartCat, side: '' | 'L' | 'R' = '', name?: string, margin = 1): Part | null {
  const bb = maskBBox(mask, img.w, img.h); if (!bb) return null;
  const x = Math.max(0, bb.x - margin), y = Math.max(0, bb.y - margin), x1 = Math.min(img.w, bb.x + bb.w + margin), y1 = Math.min(img.h, bb.y + bb.h + margin); const w = x1 - x, h = y1 - y;
  const px = new Uint8ClampedArray(w * h * 4), pm = new Uint8Array(w * h);
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const si = ((y + yy) * img.w + x + xx); const di = yy * w + xx; for (let c = 0; c < 4; c++) px[di * 4 + c] = img.data[si * 4 + c]; pm[di] = mask[si] && img.data[si * 4 + 3] ? 1 : 0;
  }
  // tighten crop to the selection bbox for pivot defaults
  return { id: uid(), name: name ?? partName(cat, side), cat, side, x, y, w, h, px, mask: pm, pivot: defaultPivot(cat, bb.x, bb.y, bb.w, bb.h), bone: null, z: defaultZ(cat), visible: true };
}

export interface SegOpts { torsoHalf?: number; armHalf?: number; hairMask?: Uint8Array | null; claimed?: Uint8Array | null; side?: 'L' | 'R' }
export interface SegResult { cat: PartCat; side: '' | 'L' | 'R'; mask: Uint8Array }
type MK = Record<string, { x: number; y: number }>;
/** Heuristic humanoid split driven by the artist's markers. Always a suggestion; the result must be reviewed. */
export function autoSegment(img: Img, mk: MK, dir: 'front' | 'back' | 'left' | 'right', centerX: number | null, o: SegOpts = {}): SegResult[] {
  const { w, h } = img; const op = andNot(opaqueMask(img), o.claimed ?? null); const bb = maskBBox(op, w, h); if (!bb) return [];
  const cx = centerX ?? mk.body?.x ?? bb.x + bb.w / 2; const side = dir === 'left' ? 'L' : dir === 'right' ? 'R' : null;
  const sk = side ?? 'L'; const avg = (a?: number, b?: number, d = 0) => (a !== undefined && b !== undefined ? (a + b) / 2 : a ?? b ?? d);
  const shY = side ? mk['shoulder' + sk]?.y ?? bb.y + bb.h * 0.32 : avg(mk.shoulderL?.y, mk.shoulderR?.y, bb.y + bb.h * 0.32);
  const hipY = side ? mk['hip' + sk]?.y ?? bb.y + bb.h * 0.62 : avg(mk.hipL?.y, mk.hipR?.y, bb.y + bb.h * 0.62);
  const footY = side ? mk['foot' + sk]?.y ?? bb.y + bb.h : avg(mk.footL?.y, mk.footR?.y, bb.y + bb.h);
  const handY = side ? mk['hand' + sk]?.y ?? hipY : avg(mk.handL?.y, mk.handR?.y, hipY);
  const shX = side ? mk['shoulder' + sk]?.x ?? cx : 0;
  const torsoHalf = o.torsoHalf ?? (mk.shoulderL && mk.shoulderR ? Math.abs(mk.shoulderL.x - mk.shoulderR.x) / 2 - 1.5 : bb.w * 0.3);
  const armHalf = o.armHalf ?? 2; const elbowY = (shY + handY) / 2, kneeY = (hipY + footY) / 2;
  const R = () => new Uint8Array(w * h); const res: Record<string, Uint8Array> = {};
  const put = (k: string, i: number) => { (res[k] ??= R())[i] = 1; };
  const imgLeftSide = dir === 'front' ? 'R' : 'L'; const imgRightSide = dir === 'front' ? 'L' : 'R';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!op[i]) continue; const dx = x + 0.5 - cx;
    if (o.hairMask?.[i]) { put('hair', i); continue; }
    if (y + 0.5 < shY) { put('head', i); continue; }
    if (side) {
      if (Math.abs(x + 0.5 - shX) <= armHalf && y + 0.5 < handY + 1.5) { put(y + 0.5 >= elbowY ? `armLower${sk}` : `armUpper${sk}`, i); continue; }
      if (y + 0.5 >= hipY) { const front = dir === 'left' ? dx < 0 : dx >= 0; const s = front ? 'L' : 'R'; put(y + 0.5 >= kneeY ? `legLower${s}` : `legUpper${s}`, i); continue; }
      put('torso', i); continue;
    }
    if (Math.abs(dx) > torsoHalf && y + 0.5 < handY + 1.5) { const s = dx < 0 ? imgLeftSide : imgRightSide; put(y + 0.5 >= elbowY ? `armLower${s}` : `armUpper${s}`, i); continue; }
    if (y + 0.5 >= hipY) { const s = dx < 0 ? imgLeftSide : imgRightSide; put(y + 0.5 >= kneeY ? `legLower${s}` : `legUpper${s}`, i); continue; }
    put('torso', i);
  }
  return Object.entries(res).map(([k, mask]) => {
    const m = k.match(/^(head|hair|torso|armUpper|armLower|legUpper|legLower)([LR]?)$/)!; return { cat: m[1] as PartCat, side: m[2] as '' | 'L' | 'R', mask };
  });
}
export function claimedMask(parts: Part[], w: number, h: number): Uint8Array {
  const m = new Uint8Array(w * h);
  for (const p of parts) for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.mask[y * p.w + x]) { const X = p.x + x, Y = p.y + y; if (X >= 0 && Y >= 0 && X < w && Y < h) m[Y * w + X] = 1; }
  return m;
}
