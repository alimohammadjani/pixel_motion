// Pixel operations. Everything here is nearest-neighbour / exact; no antialiasing is ever introduced.
import type { Anim, Frame, Img, Project, RGBA } from './types';

export type P = [number, number];
export const hexToRgba = (h: string): RGBA => {
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, h.length >= 8 ? parseInt(h.slice(6, 8), 16) : 255];
};
export const rgbaToHex = (c: ArrayLike<number>) => '#' + [c[0], c[1], c[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
export const newData = (w: number, h: number) => new Uint8ClampedArray(w * h * 4);
export const newImg = (w: number, h: number): Img => ({ w, h, data: newData(w, h) });
export const getPx = (d: Uint8ClampedArray, w: number, x: number, y: number): RGBA => {
  const i = (y * w + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]];
};
export const setPx = (d: Uint8ClampedArray, w: number, x: number, y: number, c: ArrayLike<number>) => {
  const i = (y * w + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3];
};
export const alphaAt = (d: Uint8ClampedArray, w: number, x: number, y: number) => d[(y * w + x) * 4 + 3];
export const sameRGBA = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];

// ---------- shape point generators ----------
export function linePts(x0: number, y0: number, x1: number, y1: number): P[] {
  const pts: P[] = []; const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx + dy;
  for (;;) {
    pts.push([x0, y0]); if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return pts;
}
export function rectPts(x0: number, y0: number, x1: number, y1: number, fill: boolean): P[] {
  const a = Math.min(x0, x1), b = Math.max(x0, x1), c = Math.min(y0, y1), d = Math.max(y0, y1); const pts: P[] = [];
  for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) if (fill || x === a || x === b || y === c || y === d) pts.push([x, y]);
  return pts;
}
export function ellipsePts(x0: number, y0: number, x1: number, y1: number, fill: boolean): P[] {
  const a = Math.min(x0, x1), b = Math.max(x0, x1), c = Math.min(y0, y1), d = Math.max(y0, y1);
  const w = b - a + 1, h = d - c + 1; const cx = a + w / 2, cy = c + h / 2; const rx = w / 2, ry = h / 2;
  const inside = (x: number, y: number) => ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1.0001;
  const pts: P[] = [];
  for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) {
    if (!inside(x, y)) continue;
    if (fill || !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) pts.push([x, y]);
  }
  return pts;
}
/** Removes "L" corners from a 1px stroke (pixel-perfect drawing). */
export function pixelPerfect(pts: P[]): P[] {
  if (pts.length < 3) return pts; const out: P[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = out[out.length - 1], c = pts[i], n = pts[i + 1];
    const diagPN = Math.abs(p[0] - n[0]) === 1 && Math.abs(p[1] - n[1]) === 1;
    const ortho = (Math.abs(c[0] - p[0]) + Math.abs(c[1] - p[1]) === 1) && (Math.abs(c[0] - n[0]) + Math.abs(c[1] - n[1]) === 1);
    if (diagPN && ortho) continue; out.push(c);
  }
  out.push(pts[pts.length - 1]); return out;
}
export function floodPts(d: Uint8ClampedArray, w: number, h: number, sx: number, sy: number, contiguous: boolean, tol = 0): P[] {
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return [];
  const t = getPx(d, w, sx, sy); const match = (i: number) => {
    const o = i * 4; if (t[3] === 0) return d[o + 3] === 0;
    return Math.abs(d[o] - t[0]) <= tol && Math.abs(d[o + 1] - t[1]) <= tol && Math.abs(d[o + 2] - t[2]) <= tol && Math.abs(d[o + 3] - t[3]) <= tol;
  };
  const pts: P[] = [];
  if (!contiguous) { for (let i = 0; i < w * h; i++) if (match(i)) pts.push([i % w, (i / w) | 0]); return pts; }
  const seen = new Uint8Array(w * h); const stack = [sy * w + sx]; seen[sy * w + sx] = 1;
  while (stack.length) {
    const i = stack.pop()!; const x = i % w, y = (i / w) | 0; pts.push([x, y]);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const j = ny * w + nx;
      if (!seen[j] && match(j)) { seen[j] = 1; stack.push(j); }
    }
  }
  return pts;
}

// ---------- painting ----------
export const DITHERS = ['Solid', 'Checker 50%', 'Bayer 25%', 'Bayer 75%', 'Horizontal lines', 'Vertical lines'] as const;
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
export function ditherOn(kind: number, x: number, y: number) {
  switch (kind) {
    case 1: return (x + y) % 2 === 0;
    case 2: return BAYER[y & 3][x & 3] < 4;
    case 3: return BAYER[y & 3][x & 3] < 12;
    case 4: return y % 2 === 0;
    case 5: return x % 2 === 0;
    default: return true;
  }
}
export interface PaintOpts {
  color: RGBA; erase: boolean; size: number; symX: boolean; symY: boolean; wrap: boolean;
  sel: Uint8Array | null; alphaLock: boolean; dither: number;
}
export const defaultPaint = (color: RGBA): PaintOpts => ({ color, erase: false, size: 1, symX: false, symY: false, wrap: false, sel: null, alphaLock: false, dither: 0 });
/** Applies points to a cel in place. Returns number of changed pixels. */
export function applyPoints(d: Uint8ClampedArray, w: number, h: number, pts: P[], o: PaintOpts): number {
  const done = new Set<number>(); let n = 0; const lo = -Math.floor((o.size - 1) / 2), hi = Math.floor(o.size / 2);
  const put = (x: number, y: number) => {
    if (o.wrap) { x = ((x % w) + w) % w; y = ((y % h) + h) % h; } else if (x < 0 || y < 0 || x >= w || y >= h) return;
    const k = y * w + x; if (done.has(k)) return; done.add(k);
    if (o.sel && !o.sel[k]) return; if (!ditherOn(o.dither, x, y)) return;
    const i = k * 4; if (o.alphaLock && d[i + 3] === 0) return;
    if (o.erase) { if (o.alphaLock) return; if (d[i + 3] !== 0) { d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0; n++; } return; }
    const c = o.color; if (d[i] !== c[0] || d[i + 1] !== c[1] || d[i + 2] !== c[2] || d[i + 3] !== c[3]) { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3]; n++; }
  };
  for (const [px, py] of pts) {
    const xs = [px], ys = [py];
    if (o.symX) xs.push(w - 1 - px); if (o.symY) ys.push(h - 1 - py);
    for (const x of xs) for (const y of ys) for (let by = lo; by <= hi; by++) for (let bx = lo; bx <= hi; bx++) put(x + bx, y + by);
  }
  return n;
}
export function replaceColor(d: Uint8ClampedArray, from: ArrayLike<number>, to: ArrayLike<number>, sel?: Uint8Array | null, tol = 0): number {
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (sel && !sel[i / 4]) continue;
    if (Math.abs(d[i] - from[0]) <= tol && Math.abs(d[i + 1] - from[1]) <= tol && Math.abs(d[i + 2] - from[2]) <= tol && Math.abs(d[i + 3] - from[3]) <= tol) {
      d[i] = to[0]; d[i + 1] = to[1]; d[i + 2] = to[2]; d[i + 3] = to[3]; n++;
    }
  }
  return n;
}

// ---------- masks / selection ----------
export const rectMask = (w: number, h: number, x0: number, y0: number, x1: number, y1: number) => {
  const m = new Uint8Array(w * h);
  for (let y = Math.max(0, Math.min(y0, y1)); y <= Math.min(h - 1, Math.max(y0, y1)); y++)
    for (let x = Math.max(0, Math.min(x0, x1)); x <= Math.min(w - 1, Math.max(x0, x1)); x++) m[y * w + x] = 1;
  return m;
};
export function polyMask(w: number, h: number, pts: P[]): Uint8Array {
  const m = new Uint8Array(w * h); if (pts.length < 3) return m;
  for (let y = 0; y < h; y++) {
    const cy = y + 0.5; const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
      if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) xs.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(w - 1, Math.floor(xs[k + 1] - 0.5)); x++) m[y * w + x] = 1;
  }
  return m;
}
export const maskFromPts = (w: number, h: number, pts: P[]) => { const m = new Uint8Array(w * h); for (const [x, y] of pts) if (x >= 0 && y >= 0 && x < w && y < h) m[y * w + x] = 1; return m; };
export function maskBBox(m: Uint8Array, w: number, h: number) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
export const maskCount = (m: Uint8Array) => { let n = 0; for (let i = 0; i < m.length; i++) if (m[i]) n++; return n; };

// ---------- image transforms ----------
export const cloneImg = (a: Img): Img => ({ w: a.w, h: a.h, data: a.data.slice() });
export function flipH(a: Img): Img { const o = newImg(a.w, a.h); for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) setPx(o.data, a.w, a.w - 1 - x, y, getPx(a.data, a.w, x, y)); return o; }
export function flipV(a: Img): Img { const o = newImg(a.w, a.h); for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) setPx(o.data, a.w, x, a.h - 1 - y, getPx(a.data, a.w, x, y)); return o; }
export function rot90(a: Img, cw = true): Img {
  const o = newImg(a.h, a.w);
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) { const nx = cw ? a.h - 1 - y : y, ny = cw ? x : a.w - 1 - x; setPx(o.data, o.w, nx, ny, getPx(a.data, a.w, x, y)); }
  return o;
}
export function scaleNN(a: Img, f: number): Img {
  f = Math.max(1, Math.round(f)); const o = newImg(a.w * f, a.h * f);
  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) setPx(o.data, o.w, x, y, getPx(a.data, a.w, (x / f) | 0, (y / f) | 0));
  return o;
}
export function resizeNN(a: Img, nw: number, nh: number): Img {
  const o = newImg(nw, nh);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) setPx(o.data, nw, x, y, getPx(a.data, a.w, Math.min(a.w - 1, Math.floor((x * a.w) / nw)), Math.min(a.h - 1, Math.floor((y * a.h) / nh))));
  return o;
}
/** Resizes the canvas (no scaling); content is placed at (ox, oy). */
export function resizeCanvas(a: Img, nw: number, nh: number, ox: number, oy: number): Img {
  const o = newImg(nw, nh); blit(o.data, nw, nh, a.data, a.w, a.h, ox, oy); return o;
}
export function cropImg(a: Img, x: number, y: number, w: number, h: number): Img { return resizeCanvas(a, w, h, -x, -y); }
export function opaqueBBox(d: Uint8ClampedArray, w: number, h: number, minA = 1) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] >= minA) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Source-over compositing (straight alpha). */
export function blit(dd: Uint8ClampedArray, dw: number, dh: number, sd: Uint8ClampedArray, sw: number, sh: number, ox: number, oy: number, opacity = 1) {
  for (let y = 0; y < sh; y++) {
    const ty = y + oy; if (ty < 0 || ty >= dh) continue;
    for (let x = 0; x < sw; x++) {
      const tx = x + ox; if (tx < 0 || tx >= dw) continue;
      const si = (y * sw + x) * 4, di = (ty * dw + tx) * 4; const sa = (sd[si + 3] / 255) * opacity; if (sa <= 0) continue;
      const da = dd[di + 3] / 255;
      if (sa >= 1 || da === 0) { dd[di] = sd[si]; dd[di + 1] = sd[si + 1]; dd[di + 2] = sd[si + 2]; dd[di + 3] = Math.round(sa * 255); continue; }
      const oa = sa + da * (1 - sa);
      dd[di] = Math.round((sd[si] * sa + dd[di] * da * (1 - sa)) / oa); dd[di + 1] = Math.round((sd[si + 1] * sa + dd[di + 1] * da * (1 - sa)) / oa);
      dd[di + 2] = Math.round((sd[si + 2] * sa + dd[di + 2] * da * (1 - sa)) / oa); dd[di + 3] = Math.round(oa * 255);
    }
  }
}
export function tint(d: Uint8ClampedArray, rgb: [number, number, number], alpha: number): Uint8ClampedArray {
  const o = new Uint8ClampedArray(d.length);
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { o[i] = rgb[0]; o[i + 1] = rgb[1]; o[i + 2] = rgb[2]; o[i + 3] = Math.round(d[i + 3] * alpha); }
  return o;
}

// ---------- compositing ----------
export interface CompOpts { includeBackground?: boolean; includeReference?: boolean; onlyLayer?: string; excludeLayer?: string; beforeLayer?: string }
export function layerEffective(p: Project, id: string) {
  const l = p.layers.find((x) => x.id === id); if (!l) return { visible: false, opacity: 0 };
  const g = l.parent ? p.layers.find((x) => x.id === l.parent) : null;
  return { visible: l.visible && (!g || g.visible), opacity: l.opacity * (g ? g.opacity : 1) };
}
export function compositeFrame(p: Project, f: Frame, o: CompOpts = {}): Uint8ClampedArray {
  const out = newData(p.w, p.h);
  for (const l of p.layers) {
    if (o.beforeLayer && l.id === o.beforeLayer) break;
    if (l.kind === 'group') continue;
    if (o.onlyLayer && l.id !== o.onlyLayer) continue;
    if (o.excludeLayer && l.id === o.excludeLayer) continue;
    if (l.kind === 'reference' && !o.includeReference) continue;
    if (l.kind === 'background' && o.includeBackground === false) continue;
    const e = layerEffective(p, l.id); if (!e.visible) continue; const cel = f.cels[l.id]; if (!cel) continue;
    blit(out, p.w, p.h, cel, p.w, p.h, 0, 0, e.opacity);
  }
  return out;
}
/** Composite used by exporters: no references, no onion skin, optional background layers. */
export const exportFrame = (p: Project, f: Frame, includeBackground = false): Img => ({ w: p.w, h: p.h, data: compositeFrame(p, f, { includeBackground, includeReference: false }) });

// ---------- analysis / utilities ----------
export function countColors(d: Uint8ClampedArray): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { const k = rgbaToHex([d[i], d[i + 1], d[i + 2]]) + (d[i + 3] < 255 ? d[i + 3].toString(16).padStart(2, '0') : ''); m.set(k, (m.get(k) || 0) + 1); }
  return m;
}
export function projectColorUsage(p: Project, anim?: Anim): Map<string, number> {
  const tot = new Map<string, number>();
  for (const a of anim ? [anim] : p.anims) for (const f of a.frames) for (const l of p.layers) { const c = f.cels[l.id]; if (!c) continue; for (const [k, v] of countColors(c)) tot.set(k, (tot.get(k) || 0) + v); }
  return tot;
}
export function outline(d: Uint8ClampedArray, w: number, h: number, color: RGBA, diagonal = false): number {
  const src = d.slice(); let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (src[(y * w + x) * 4 + 3]) continue; let hit = false;
    for (let dy = -1; dy <= 1 && !hit; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; if (!diagonal && dx && dy) continue; const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && src[(ny * w + nx) * 4 + 3]) { hit = true; break; }
    }
    if (hit) { setPx(d, w, x, y, color); n++; }
  }
  return n;
}
/** Removes isolated single pixels (outline cleanup). */
export function cleanupOrphans(d: Uint8ClampedArray, w: number, h: number): number {
  const src = d.slice(); let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!src[(y * w + x) * 4 + 3]) continue; let nb = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if ((dx || dy) && x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h && src[((y + dy) * w + x + dx) * 4 + 3]) nb++; }
    if (!nb) { setPx(d, w, x, y, [0, 0, 0, 0]); n++; }
  }
  return n;
}
export function nearestColor(c: ArrayLike<number>, pal: RGBA[]): RGBA {
  let best = pal[0], bd = Infinity;
  for (const p of pal) { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (d < bd) { bd = d; best = p; } }
  return best;
}
export function mapToPalette(d: Uint8ClampedArray, pal: RGBA[]): number {
  if (!pal.length) return 0; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { const c = nearestColor([d[i], d[i + 1], d[i + 2]], pal); if (c[0] !== d[i] || c[1] !== d[i + 1] || c[2] !== d[i + 2]) n++; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; }
  return n;
}
/** Palette reduction: keep the n most used colours and snap the rest to them. */
export function reduceColors(d: Uint8ClampedArray, n: number): string[] {
  const top = [...countColors(d).entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map((e) => e[0].slice(0, 7));
  mapToPalette(d, top.map(hexToRgba)); return top;
}
export function imageDataToImg(id: ImageData): Img { return { w: id.width, h: id.height, data: new Uint8ClampedArray(id.data) }; }
