// 2.5D / 3D reference: approximate visual-hull reconstruction from 4 silhouettes, OBJ/GLB import, software orthographic/perspective renderer.
// NOTE: four silhouettes cannot define hidden concavities. The result is an approximate volume intended as a drawing reference only.
import type { Dir, Img, Ref3D } from './types';
import { opaqueBBox } from './pixels';

export interface VoxelModel { w: number; h: number; d: number; solid: Uint8Array; cols: Record<Dir, (x: number, y: number, z: number) => number> /* packed rgba or 0 */ }
const sil = (img: Img | null) => {
  if (!img) return null; const bb = opaqueBBox(img.data, img.w, img.h); if (!bb) return null;
  // coordinates relative to bbox centre-x and bbox bottom; v = rows up from bottom
  return { bb, at: (u: number, v: number) => { const x = Math.floor(bb.x + bb.w / 2 + u), y = bb.y + bb.h - 1 - Math.floor(v); if (x < 0 || y < 0 || x >= img.w || y >= img.h) return 0; const i = (y * img.w + x) * 4; return img.data[i + 3] ? ((img.data[i] << 24) | (img.data[i + 1] << 16) | (img.data[i + 2] << 8) | 255) >>> 0 : 0; } };
};
export function buildVoxels(views: Record<Dir, Img | null>, cfg: Ref3D, bands?: { shoulderY: number; hipY: number }): VoxelModel | null {
  const f = sil(views.front), b = sil(views.back), l = sil(views.left), r = sil(views.right);
  if (!f || !l && !r) return null; const side = l ?? r!; const H = Math.max(f.bb.h, b?.bb.h ?? 0, side.bb.h); const Wd = Math.max(f.bb.w, b?.bb.w ?? 0); const D = Math.max(l?.bb.w ?? 0, r?.bb.w ?? 0);
  const w = Wd + 2, h = H, d = D + 2; const solid = new Uint8Array(w * h * d); const cu = w / 2, cz = d / 2;
  const shV = bands ? H - (bands.shoulderY - f.bb.y) : H * 0.7, hipV = bands ? H - (bands.hipY - f.bb.y) : H * 0.4;
  const id = (x: number, y: number, z: number) => (y * d + z) * w + x;
  for (let v = 0; v < h; v++) {
    const k = v >= shV ? cfg.depthHead : v >= hipV ? cfg.depthTorso : cfg.depthLegs; const rowHalf = (D / 2) * k;
    let minU = 1e9, maxU = -1e9; for (let x = 0; x < w; x++) if (f.at(x + 0.5 - cu, v)) { minU = Math.min(minU, x + 0.5 - cu); maxU = Math.max(maxU, x + 0.5 - cu); }
    const rx = Math.max(1, (maxU - minU + 1) / 2), mid = (maxU + minU) / 2;
    for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
      const u = x + 0.5 - cu, s = z + 0.5 - cz; if (!f.at(u, v)) continue; if (b && !b.at(-u, v)) continue;
      // side silhouettes: left view shows the front at image-left, so depth z (0 = front) increases with image x; right view is mirrored
      if (l && !l.at(s, v)) continue; if (r && !r.at(-s, v)) continue;
      if (Math.abs(s) > Math.max(1, rowHalf) + 0.5) continue;
      if (cfg.round) { const ex = (u - mid) / rx, ez = s / Math.max(1, rowHalf || D / 2); if (ex * ex + ez * ez > 1.15) continue; }
      solid[id(x, v, z)] = 1;
    }
  }
  const colorFor = (view: ReturnType<typeof sil>, u: number, v: number) => view?.at(u, v) ?? 0;
  const cols = {
    front: (x: number, y: number) => colorFor(f, x + 0.5 - cu, y), back: (x: number, y: number) => colorFor(b ?? f, -(x + 0.5 - cu), y),
    left: (_x: number, y: number, z: number) => colorFor(l ?? r, z + 0.5 - cz, y), right: (_x: number, y: number, z: number) => colorFor(r ?? l, -(z + 0.5 - cz), y),
  };
  return { w, h, d, solid, cols };
}
export interface Cam { yaw: number; pitch: number; ortho: boolean; zoom: number; fov: number; light: [number, number]; ambient: number; flat: boolean }
export const defaultCam = (): Cam => ({ yaw: 0, pitch: 0.15, ortho: true, zoom: 1, fov: 40, light: [-0.5, 0.7], ambient: 0.55, flat: false });
export interface RenderOut { img: Img; depth: Float32Array }
function lightAmt(n: [number, number, number], cam: Cam) {
  const lx = Math.cos(cam.light[1]) * Math.sin(cam.light[0]), ly = Math.sin(cam.light[1]), lz = Math.cos(cam.light[1]) * Math.cos(cam.light[0]);
  return Math.min(1, cam.ambient + (1 - cam.ambient) * Math.max(0, n[0] * lx + n[1] * ly + n[2] * lz));
}
/** Camera transform: world (x right, y up, z toward character's back) -> view space. */
function xf(cam: Cam, x: number, y: number, z: number): [number, number, number] {
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const x1 = x * cy + z * sy, z1 = -x * sy + z * cy; return [x1, y * cp + z1 * sp, -y * sp + z1 * cp];
}
export function renderVoxels(m: VoxelModel, cam: Cam, outW: number, outH: number): RenderOut {
  const out = new Uint8ClampedArray(outW * outH * 4), depth = new Float32Array(outW * outH).fill(1e9);
  const scale = (Math.min(outW / (Math.max(m.w, m.d) * 1.1), outH / (m.h * 1.1))) * cam.zoom; const cy0 = m.h / 2, cx0 = m.w / 2, cz0 = m.d / 2; const dist = m.h * 2.2;
  const at = (x: number, y: number, z: number) => (x < 0 || y < 0 || z < 0 || x >= m.w || y >= m.h || z >= m.d ? 0 : m.solid[(y * m.d + z) * m.w + x]);
  const faces: [number, number, number, Dir][] = [[0, 0, -1, 'front'], [0, 0, 1, 'back'], [-1, 0, 0, 'right'], [1, 0, 0, 'left'], [0, 1, 0, 'front'], [0, -1, 0, 'front']];
  const vx = Math.cos(cam.pitch) * Math.sin(cam.yaw), vy = Math.sin(cam.pitch), vz = -Math.cos(cam.pitch) * Math.cos(cam.yaw);
  void vx; void vy; void vz;
  const sz = Math.max(1, Math.ceil(scale * (cam.ortho ? 1 : 1.2)));
  for (let y = 0; y < m.h; y++) for (let z = 0; z < m.d; z++) for (let x = 0; x < m.w; x++) {
    if (!at(x, y, z)) continue;
    let best: [number, number, number, Dir] | null = null, bd = -2;
    for (const fc of faces) { if (at(x + fc[0], y + fc[1], z + fc[2])) continue; const n = xf(cam, fc[0], fc[1], fc[2]); const facing = -n[2]; if (facing > bd) { bd = facing; best = fc; } }
    if (!best || bd < -0.05) continue;
    const [wx, wy, wz] = [x + 0.5 - cx0, y + 0.5 - cy0, z + 0.5 - cz0]; const [px, py, pz] = xf(cam, wx, wy, wz); const k = cam.ortho ? 1 : dist / Math.max(1, dist + pz);
    const sx = Math.round(outW / 2 + px * scale * k - sz / 2), sy = Math.round(outH / 2 - py * scale * k - sz / 2);
    const c = best[3] === 'front' ? m.cols.front(x, y, z) : m.cols[best[3]](x, y, z) || m.cols.front(x, y, z); if (!c) continue;
    const lit = cam.flat ? 1 : lightAmt(xf(cam, best[0], best[1], best[2]).map((v, i) => (i === 2 ? -v : v)) as [number, number, number], cam);
    for (let oy = 0; oy < sz; oy++) for (let ox = 0; ox < sz; ox++) {
      const X = sx + ox, Y = sy + oy; if (X < 0 || Y < 0 || X >= outW || Y >= outH) continue; const di = Y * outW + X; if (pz >= depth[di]) continue; depth[di] = pz;
      out[di * 4] = ((c >>> 24) & 255) * lit; out[di * 4 + 1] = ((c >>> 16) & 255) * lit; out[di * 4 + 2] = ((c >>> 8) & 255) * lit; out[di * 4 + 3] = 255;
    }
  }
  return { img: { w: outW, h: outH, data: out }, depth };
}

// ---------- mesh import ----------
export interface Mesh { pos: Float32Array; idx: Uint32Array; name: string }
export function parseOBJ(text: string, name = 'model.obj'): Mesh {
  const v: number[] = [], idx: number[] = [];
  for (const line of text.split('\n')) { const t = line.trim().split(/\s+/); if (t[0] === 'v') v.push(+t[1], +t[2], +t[3]); else if (t[0] === 'f') { const f = t.slice(1).map((s) => { const n = parseInt(s.split('/')[0]); return n < 0 ? v.length / 3 + n : n - 1; }); for (let i = 1; i + 1 < f.length; i++) idx.push(f[0], f[i], f[i + 1]); } }
  if (!idx.length) throw new Error('OBJ contains no faces.'); return { pos: new Float32Array(v), idx: new Uint32Array(idx), name };
}
export function parseGLB(buf: ArrayBuffer, name = 'model.glb'): Mesh {
  const dv = new DataView(buf); if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB file.');
  let off = 12, json: any = null, bin: ArrayBuffer | null = null;
  while (off < buf.byteLength) { const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true); const data = buf.slice(off + 8, off + 8 + len); if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data)); else if (type === 0x004e4942) bin = data; off += 8 + len; }
  if (!json || !bin) throw new Error('GLB has no JSON/BIN chunk.');
  const acc = (i: number) => { const a = json.accessors[i], bv = json.bufferViews[a.bufferView]; const n = a.count, comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type as string] ?? 1; const o = (bv.byteOffset || 0) + (a.byteOffset || 0); const stride = bv.byteStride || 0;
    const out = new Float64Array(n * comps); const view = new DataView(bin!); const sizes: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
    for (let k = 0; k < n; k++) for (let c = 0; c < comps; c++) { const p = o + k * (stride || comps * sizes[a.componentType]) + c * sizes[a.componentType]; out[k * comps + c] = a.componentType === 5126 ? view.getFloat32(p, true) : a.componentType === 5123 ? view.getUint16(p, true) : a.componentType === 5125 ? view.getUint32(p, true) : a.componentType === 5122 ? view.getInt16(p, true) : a.componentType === 5121 ? view.getUint8(p) : view.getInt8(p); }
    return out; };
  const pos: number[] = [], idx: number[] = [];
  for (const mesh of json.meshes ?? []) for (const pr of mesh.primitives) { if (pr.mode !== undefined && pr.mode !== 4) continue; const base = pos.length / 3; pos.push(...acc(pr.attributes.POSITION)); if (pr.indices !== undefined) idx.push(...[...acc(pr.indices)].map((i) => i + base)); else for (let i = 0; i < (pos.length / 3 - base); i++) idx.push(base + i); }
  if (!idx.length) throw new Error('GLB contains no triangle meshes.'); return { pos: new Float32Array(pos), idx: new Uint32Array(idx), name };
}
export function renderMesh(mesh: Mesh, cam: Cam, outW: number, outH: number): RenderOut {
  const out = new Uint8ClampedArray(outW * outH * 4), depth = new Float32Array(outW * outH).fill(1e9); const p = mesh.pos; let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < p.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], p[i + c]); mx[c] = Math.max(mx[c], p[i + c]); }
  const ctr = mn.map((v, i) => (v + mx[i]) / 2), ext = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) || 1; const scale = (Math.min(outW, outH) / (ext * 1.15)) * cam.zoom; const dist = ext * 2.5;
  const T = (i: number): [number, number, number] => { const [x, y, z] = xf(cam, p[i * 3] - ctr[0], p[i * 3 + 1] - ctr[1], p[i * 3 + 2] - ctr[2]); const k = cam.ortho ? 1 : dist / Math.max(0.01, dist + z); return [outW / 2 + x * scale * k, outH / 2 - y * scale * k, z]; };
  for (let t = 0; t < mesh.idx.length; t += 3) {
    const a = T(mesh.idx[t]), b = T(mesh.idx[t + 1]), c = T(mesh.idx[t + 2]); const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - a[0], vy = c[1] - a[1]; const area = ux * vy - uy * vx; if (!area) continue;
    const i0 = mesh.idx[t] * 3, i1 = mesh.idx[t + 1] * 3, i2 = mesh.idx[t + 2] * 3; const e1 = [p[i1] - p[i0], p[i1 + 1] - p[i0 + 1], p[i1 + 2] - p[i0 + 2]], e2 = [p[i2] - p[i0], p[i2 + 1] - p[i0 + 1], p[i2 + 2] - p[i0 + 2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const nl = Math.hypot(n[0], n[1], n[2]) || 1; n = n.map((v) => v / nl);
    const nv = xf(cam, n[0], n[1], n[2]); const lit = lightAmt([nv[0], nv[1], -nv[2]], cam); const shade = 255 * (0.35 + 0.65 * lit); const facing = Math.abs(nv[2]); void facing;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(outW - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(outH - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - a[0], py = y + 0.5 - a[1]; const l1 = (px * vy - py * vx) / area, l2 = (ux * py - uy * px) / area, l0 = 1 - l1 - l2; if (l0 < 0 || l1 < 0 || l2 < 0) continue;
      const z = l0 * a[2] + l1 * b[2] + l2 * c[2]; const di = y * outW + x; if (z >= depth[di]) continue; depth[di] = z; const s = cam.flat ? 200 : shade; out[di * 4] = s; out[di * 4 + 1] = s; out[di * 4 + 2] = Math.min(255, s * 1.05); out[di * 4 + 3] = 255;
    }
  }
  return { img: { w: outW, h: outH, data: out }, depth };
}
export function depthToImg(r: RenderOut): Img {
  let mn = 1e9, mx = -1e9; for (const z of r.depth) if (z < 1e8) { mn = Math.min(mn, z); mx = Math.max(mx, z); } const o = new Uint8ClampedArray(r.depth.length * 4);
  r.depth.forEach((z, i) => { if (z < 1e8) { const v = 255 - ((z - mn) / (mx - mn || 1)) * 200; o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = v; o[i * 4 + 3] = 255; } });
  return { w: r.img.w, h: r.img.h, data: o };
}
