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
type VoxelVec = [number, number, number];

/**
 * Point-sample the voxel volume with a ray per output pixel. Unlike splatting
 * rounded squares, DDA traversal cannot leave overlap holes or z-fighting
 * speckles when the camera moves, and perspective hits use the same ray as the
 * projection. The result remains deterministic, hard-edged pixel art.
 */
export function renderVoxels(m: VoxelModel, cam: Cam, outW: number, outH: number): RenderOut {
  const out = new Uint8ClampedArray(outW * outH * 4), depth = new Float32Array(outW * outH).fill(1e9);
  if (outW <= 0 || outH <= 0 || !m.w || !m.h || !m.d) return { img: { w: outW, h: outH, data: out }, depth };
  const zoom = Number.isFinite(cam.zoom) ? Math.max(0.01, cam.zoom) : 1;
  const scale = Math.min(outW / (Math.max(m.w, m.d) * 1.1), outH / (m.h * 1.1)) * zoom;
  const cx0 = m.w / 2, cy0 = m.h / 2, cz0 = m.d / 2;
  const extent = Math.max(m.w, m.h, m.d, 1), dist = extent * 2.5;
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  // Inverse of xf (a rotation), used to cast view-space rays into model space.
  const toWorld = (v: VoxelVec): VoxelVec => [
    cy * v[0] - sp * sy * v[1] - cp * sy * v[2],
    cp * v[1] - sp * v[2],
    sy * v[0] + sp * cy * v[1] + cp * cy * v[2],
  ];
  const at = (x: number, y: number, z: number) => (x < 0 || y < 0 || z < 0 || x >= m.w || y >= m.h || z >= m.d ? 0 : m.solid[(y * m.d + z) * m.w + x]);
  const sizes: VoxelVec = [m.w, m.h, m.d], maxSteps = m.w + m.h + m.d + 6;

  for (let py = 0; py < outH; py++) for (let px = 0; px < outW; px++) {
    const sx = (px + 0.5 - outW / 2) / scale, sy0 = (outH / 2 - py - 0.5) / scale;
    const viewOrigin: VoxelVec = cam.ortho ? [sx, sy0, -dist] : [0, 0, -dist];
    let viewDir: VoxelVec;
    if (cam.ortho) viewDir = [0, 0, 1];
    else { const len = Math.hypot(sx, sy0, dist) || 1; viewDir = [sx / len, sy0 / len, dist / len]; }
    const r0 = toWorld(viewOrigin), rd = toWorld(viewDir);
    const origin: VoxelVec = [r0[0] + cx0, r0[1] + cy0, r0[2] + cz0];

    // Intersect the ray with the model bounds before walking individual voxels.
    let enter = -Infinity, exit = Infinity, entryAxis = -1, miss = false;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(rd[a]) < 1e-12) { if (origin[a] < 0 || origin[a] > sizes[a]) { miss = true; break; } continue; }
      const t1 = -origin[a] / rd[a], t2 = (sizes[a] - origin[a]) / rd[a];
      const near = Math.min(t1, t2), far = Math.max(t1, t2);
      if (near > enter || (Math.abs(near - enter) < 1e-9 && (entryAxis < 0 || Math.abs(rd[a]) > Math.abs(rd[entryAxis])))) { enter = near; entryAxis = a; }
      exit = Math.min(exit, far); if (enter > exit) { miss = true; break; }
    }
    if (miss || exit < 0 || enter > exit) continue;

    const cellEnterStart = Math.max(0, enter), t = cellEnterStart + 1e-7;
    if (t > exit + 1e-7) continue;
    const pos: VoxelVec = [origin[0] + rd[0] * t, origin[1] + rd[1] * t, origin[2] + rd[2] * t];
    const cell: VoxelVec = [0, 0, 0], step: VoxelVec = [0, 0, 0], delta: VoxelVec = [Infinity, Infinity, Infinity], next: VoxelVec = [Infinity, Infinity, Infinity];
    for (let a = 0; a < 3; a++) {
      cell[a] = Math.max(0, Math.min(sizes[a] - 1, Math.floor(pos[a])));
      step[a] = rd[a] > 0 ? 1 : rd[a] < 0 ? -1 : 0;
      if (step[a]) {
        delta[a] = Math.abs(1 / rd[a]);
        const boundary = step[a] > 0 ? cell[a] + 1 : cell[a];
        next[a] = t + (boundary - pos[a]) / rd[a];
      }
    }
    let cellEnter = cellEnterStart;
    let normal: VoxelVec = [0, 0, 0];
    if (entryAxis >= 0) normal[entryAxis] = rd[entryAxis] > 0 ? -1 : 1;

    // Amanatides & Woo voxel traversal: visit only cells touched by this ray.
    for (let steps = 0; steps < maxSteps; steps++) {
      const [x, y, z] = cell;
      if (x < 0 || y < 0 || z < 0 || x >= m.w || y >= m.h || z >= m.d) break;
      if (at(x, y, z)) {
        if (!normal[0] && !normal[1] && !normal[2]) {
          let axis = 0; for (let a = 1; a < 3; a++) if (Math.abs(rd[a]) > Math.abs(rd[axis])) axis = a;
          normal[axis] = rd[axis] > 0 ? -1 : 1;
        }
        const face: Dir = normal[2] < 0 ? 'front' : normal[2] > 0 ? 'back' : normal[0] < 0 ? 'right' : normal[0] > 0 ? 'left' : 'front';
        const c = face === 'front' ? m.cols.front(x, y, z) : m.cols[face](x, y, z) || m.cols.front(x, y, z);
        if (!c) break;
        const di = py * outW + px, nv = xf(cam, normal[0], normal[1], normal[2]);
        const lit = cam.flat ? 1 : lightAmt([nv[0], nv[1], -nv[2]], cam);
        depth[di] = viewOrigin[2] + viewDir[2] * cellEnter;
        out[di * 4] = ((c >>> 24) & 255) * lit; out[di * 4 + 1] = ((c >>> 16) & 255) * lit; out[di * 4 + 2] = ((c >>> 8) & 255) * lit; out[di * 4 + 3] = 255;
        break;
      }
      const tNext = Math.min(next[0], next[1], next[2]);
      if (!Number.isFinite(tNext) || tNext > exit + 1e-7) break;
      let dominant = -1;
      for (let a = 0; a < 3; a++) if (Math.abs(next[a] - tNext) < 1e-9 && (dominant < 0 || Math.abs(rd[a]) > Math.abs(rd[dominant]))) dominant = a;
      // At an exact edge/corner advance all tied axes together; do not invent
      // hits in cells that the ray merely touches along an edge.
      for (let a = 0; a < 3; a++) if (Math.abs(next[a] - tNext) < 1e-9) { cell[a] += step[a]; next[a] = tNext + delta[a]; }
      normal = [0, 0, 0]; if (dominant >= 0) normal[dominant] = -step[dominant];
      cellEnter = tNext;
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
  const out = new Uint8ClampedArray(outW * outH * 4), depth = new Float32Array(outW * outH).fill(1e9); const p = mesh.pos;
  if (outW <= 0 || outH <= 0 || p.length < 9 || mesh.idx.length < 3) return { img: { w: outW, h: outH, data: out }, depth };
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], p[i + c]); mx[c] = Math.max(mx[c], p[i + c]); }
  const ctr = mn.map((v, i) => (v + mx[i]) / 2), ext = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) || 1;
  const zoom = Number.isFinite(cam.zoom) ? Math.max(0.01, cam.zoom) : 1;
  const scale = (Math.min(outW, outH) / (ext * 1.15)) * zoom, dist = ext * 2.5;
  // The fourth component is 1 / camera-depth for perspective-correct hits.
  type Projected = [number, number, number, number];
  const T = (i: number): Projected => {
    const [x, y, z] = xf(cam, p[i * 3] - ctr[0], p[i * 3 + 1] - ctr[1], p[i * 3 + 2] - ctr[2]);
    const cameraDepth = Math.max(0.01, dist + z), k = cam.ortho ? 1 : dist / cameraDepth;
    return [outW / 2 + x * scale * k, outH / 2 - y * scale * k, z, 1 / cameraDepth];
  };
  const topLeft = (dx: number, dy: number) => dy < 0 || (dy === 0 && dx > 0);
  const inside = (value: number, dx: number, dy: number) => value > 1e-9 || (Math.abs(value) <= 1e-9 && topLeft(dx, dy));

  for (let t = 0; t < mesh.idx.length; t += 3) {
    const i0 = mesh.idx[t] * 3, i1 = mesh.idx[t + 1] * 3, i2 = mesh.idx[t + 2] * 3;
    const e1 = [p[i1] - p[i0], p[i1 + 1] - p[i0 + 1], p[i1 + 2] - p[i0 + 2]], e2 = [p[i2] - p[i0], p[i2 + 1] - p[i0 + 1], p[i2 + 2] - p[i0 + 2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const nl = Math.hypot(n[0], n[1], n[2]); if (!nl) continue; n = n.map((v) => v / nl);
    let nv = xf(cam, n[0], n[1], n[2]);
    // Imported meshes are displayed double-sided. Orient the normal towards
    // the camera so reversed winding cannot produce random dark triangles.
    if (nv[2] > 0) { n = n.map((v) => -v); nv = xf(cam, n[0], n[1], n[2]); }
    const lit = lightAmt([nv[0], nv[1], -nv[2]], cam), shade = 255 * (0.35 + 0.65 * lit);
    const a = T(mesh.idx[t]); let b = T(mesh.idx[t + 1]), c = T(mesh.idx[t + 2]);
    let ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - a[0], vy = c[1] - a[1];
    let area = ux * vy - uy * vx; if (Math.abs(area) < 1e-12) continue;
    // A consistent winding enables a top-left fill rule: shared triangle edges
    // are covered exactly once, without cracks or double-shaded seams.
    if (area < 0) { [b, c] = [c, b]; ux = b[0] - a[0]; uy = b[1] - a[1]; vx = c[0] - a[0]; vy = c[1] - a[1]; area = -area; }
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(outW - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(outH - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    const e0 = [c[0] - b[0], c[1] - b[1]], e1s = [a[0] - c[0], a[1] - c[1]], e2s = [b[0] - a[0], b[1] - a[1]];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - a[0], py = y + 0.5 - a[1];
      const l1 = (px * vy - py * vx) / area, l2 = (ux * py - uy * px) / area, l0 = 1 - l1 - l2;
      if (!inside(l0, e0[0], e0[1]) || !inside(l1, e1s[0], e1s[1]) || !inside(l2, e2s[0], e2s[1])) continue;
      let z: number;
      if (cam.ortho) z = l0 * a[2] + l1 * b[2] + l2 * c[2];
      else { const invDepth = l0 * a[3] + l1 * b[3] + l2 * c[3]; if (invDepth <= 0) continue; z = 1 / invDepth - dist; }
      const di = y * outW + x; if (z >= depth[di]) continue; depth[di] = z;
      const s = cam.flat ? 200 : shade; out[di * 4] = s; out[di * 4 + 1] = s; out[di * 4 + 2] = Math.min(255, s * 1.05); out[di * 4 + 3] = 255;
    }
  }
  return { img: { w: outW, h: outH, data: out }, depth };
}
export function depthToImg(r: RenderOut): Img {
  let mn = 1e9, mx = -1e9; for (const z of r.depth) if (z < 1e8) { mn = Math.min(mn, z); mx = Math.max(mx, z); } const o = new Uint8ClampedArray(r.depth.length * 4);
  r.depth.forEach((z, i) => { if (z < 1e8) { const v = 255 - ((z - mn) / (mx - mn || 1)) * 200; o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = v; o[i * 4 + 3] = 255; } });
  return { w: r.img.w, h: r.img.h, data: o };
}
