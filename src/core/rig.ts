// 2D skeletal rig: transforms, rigid-cutout renderer, 2-bone IK, mirroring, auto-rig.
import { uid, type Bone, type ImageBinding, type Img, type Part, type PoseVal, type Rig, type Tracks } from './types';

export type M = [number, number, number, number, number, number];
export const IDM: M = [1, 0, 0, 1, 0, 0];
export const mul = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const trM = (x: number, y: number): M => [1, 0, 0, 1, x, y];
export const rotM = (a: number): M => { const c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, 0, 0]; };
export const scM = (x: number, y: number): M => [x, 0, 0, y, 0, 0];
export const invM = (m: M): M => {
  const det = m[0] * m[3] - m[1] * m[2]; if (!det) return IDM;
  const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det; return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
};
export const apM = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const angleOf = (m: M) => Math.atan2(m[1], m[0]);
export const D2R = Math.PI / 180;
export const ID_POSE: PoseVal = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1 };
export const newPose = (): PoseVal => ({ ...ID_POSE });

export function worldMats(bones: Bone[], pose?: Record<string, PoseVal>): Record<string, M> {
  const byId = new Map(bones.map((b) => [b.id, b])); const out: Record<string, M> = {};
  const get = (b: Bone, depth = 0): M => {
    if (out[b.id]) return out[b.id];
    const p = pose?.[b.id] ?? ID_POSE; const l = mul(mul(trM(b.x + p.dx, b.y + p.dy), rotM(b.rot + p.rot)), scM(p.sx, p.sy));
    const par = b.parent ? byId.get(b.parent) : undefined; return (out[b.id] = par && depth < 64 ? mul(get(par, depth + 1), l) : l);
  };
  bones.forEach((b) => get(b)); return out;
}
export const boneTip = (W: M, b: Bone) => apM(W, b.len, 0);
export const boneJoint = (W: M) => apM(W, 0, 0);
/** Deepest allowed step, as a share of the bone's length (the bone may never collapse completely). */
export const MAX_DEPTH_SHARE = 0.985;
/**
 * Orthographic foreshortening: a bone of length `len` that spends `depth` px of its 3D length towards
 * the camera projects `sqrt(len² - depth²)` long, so its squash factor is `sqrt(1 - (depth/len)²)`.
 * Scaling a bone squashes it and pulls its children in, which is what makes a limb stepping towards
 * the viewer look shorter and higher — the same motion in the side views stays a plain rotation.
 */
export function depthScale(len: number, depth: number): number {
  const L = Math.max(1e-6, Math.abs(len)); const d = Math.min(Math.abs(depth), L * MAX_DEPTH_SHARE);
  return Math.max(Math.sqrt(1 - MAX_DEPTH_SHARE * MAX_DEPTH_SHARE), Math.sqrt(Math.max(0, 1 - (d / L) * (d / L))));
}
/** Inverse of depthScale: how many px of a bone's length a given squash factor hides in depth. */
export function depthOfScale(len: number, k: number): number {
  const L = Math.abs(len); const c = Math.min(1, Math.max(0, Number.isFinite(k) ? k : 1));
  return L * Math.sqrt(Math.max(0, 1 - c * c));
}
/** 0 = limb lies in the picture plane, 1 = limb points straight at the camera. */
export const depthShare = (len: number, depth: number) => {
  const L = Math.max(1e-6, Math.abs(len));
  return Math.min(MAX_DEPTH_SHARE, Math.abs(depth) / L);
};
export function snapPose(pose: Record<string, PoseVal>, stepDeg: number): Record<string, PoseVal> {
  if (!stepDeg) return pose; const s = stepDeg * D2R; const o: Record<string, PoseVal> = {};
  for (const k in pose) o[k] = { ...pose[k], rot: Math.round(pose[k].rot / s) * s }; return o;
}
export function partVisiblePixels(p: Part) { let n = 0; for (let i = 0; i < p.mask.length; i++) if (p.mask[i] && p.px[i * 4 + 3]) n++; return n; }

/** Inverse-maps each labelled image region through its bone. No Part objects or forward-splat holes. */
function renderImageBinding(binding: ImageBinding, img: Img, W0: Record<string, M>, W: Record<string, M>, O: M, out: Uint8ClampedArray, w: number, h: number, opacity: Record<string, number>) {
  if (binding.width !== img.w || binding.height !== img.h || binding.labels.length !== img.w * img.h) return;
  type Box = { x0: number; y0: number; x1: number; y1: number };
  const boxes: (Box | null)[] = binding.bones.map(() => null);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const label = binding.labels[y * img.w + x]; if (!label || label > binding.bones.length) continue;
    const bi = label - 1, box = boxes[bi] ?? (boxes[bi] = { x0: img.w, y0: img.h, x1: -1, y1: -1 });
    box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x); box.y1 = Math.max(box.y1, y);
  }
  for (let bi = 0; bi < binding.bones.length; bi++) {
    const id = binding.bones[bi], box = boxes[bi]; if (!box || !W[id] || !W0[id]) continue;
    const op = opacity[id] ?? 1; if (op <= 0) continue;
    const M = mul(O, mul(W[id], invM(W0[id]))), iM = invM(M);
    const cs = [apM(M, box.x0, box.y0), apM(M, box.x1 + 1, box.y0), apM(M, box.x0, box.y1 + 1), apM(M, box.x1 + 1, box.y1 + 1)];
    const x0 = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[0])))), x1 = Math.min(w - 1, Math.ceil(Math.max(...cs.map((c) => c[0]))));
    const y0 = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[1])))), y1 = Math.min(h - 1, Math.ceil(Math.max(...cs.map((c) => c[1]))));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const [sx, sy] = apM(iM, x + 0.5, y + 0.5), lx = Math.floor(sx), ly = Math.floor(sy);
      if (lx < box.x0 || ly < box.y0 || lx > box.x1 || ly > box.y1 || lx < 0 || ly < 0 || lx >= img.w || ly >= img.h) continue;
      const li = ly * img.w + lx; if (binding.labels[li] !== bi + 1) continue;
      const si = li * 4, a = (img.data[si + 3] / 255) * op; if (a <= 0) continue; const di = (y * w + x) * 4, da = out[di + 3] / 255;
      if (a >= 1 || da === 0) { out[di] = img.data[si]; out[di + 1] = img.data[si + 1]; out[di + 2] = img.data[si + 2]; out[di + 3] = Math.round(a * 255); continue; }
      const oa = a + da * (1 - a);
      for (let c = 0; c < 3; c++) out[di + c] = Math.round((img.data[si + c] * a + out[di + c] * da * (1 - a)) / oa); out[di + 3] = Math.round(oa * 255);
    }
  }
}

/** Rigid cutout and direct-image renderer with nearest-neighbour inverse mapping. At rest pose the output is pixel-exact. */
export function renderRig(rig: Rig, pose: Record<string, PoseVal>, w: number, h: number, o: { ox?: number; oy?: number; snap?: number; opacity?: Record<string, number>; image?: Img | null } = {}): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  const W0 = worldMats(rig.bones), W = worldMats(rig.bones, snapPose(pose, o.snap || 0)); const O = trM(o.ox ?? 0, o.oy ?? 0);
  const imageMode = rig.source === 'image' || (!rig.source && !!rig.imageBinding && !rig.parts.length);
  const binding = rig.imageBinding;
  const boundImage: Img | null | undefined = binding?.pixels ? { w: binding.width, h: binding.height, data: binding.pixels } : o.image;
  if (imageMode && binding && boundImage) renderImageBinding(binding, boundImage, W0, W, O, out, w, h, o.opacity ?? {});
  if (!imageMode) for (const part of [...rig.parts].filter((p) => p.visible).sort((a, b) => a.z - b.z)) {
    let M: M = IDM; if (part.bone && W[part.bone] && W0[part.bone]) M = mul(W[part.bone], invM(W0[part.bone]));
    M = mul(O, M); const iM = invM(M); const op = o.opacity?.[part.id] ?? 1; if (op <= 0) continue;
    const cs = [apM(M, part.x, part.y), apM(M, part.x + part.w, part.y), apM(M, part.x, part.y + part.h), apM(M, part.x + part.w, part.y + part.h)];
    const x0 = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[0])))), x1 = Math.min(w - 1, Math.ceil(Math.max(...cs.map((c) => c[0]))));
    const y0 = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[1])))), y1 = Math.min(h - 1, Math.ceil(Math.max(...cs.map((c) => c[1]))));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const [sx, sy] = apM(iM, x + 0.5, y + 0.5); const lx = Math.floor(sx - part.x), ly = Math.floor(sy - part.y);
      if (lx < 0 || ly < 0 || lx >= part.w || ly >= part.h) continue; const mi = ly * part.w + lx; if (!part.mask[mi]) continue;
      const si = mi * 4, a = (part.px[si + 3] / 255) * op; if (a <= 0) continue; const di = (y * w + x) * 4; const da = out[di + 3] / 255;
      if (a >= 1 || da === 0) { out[di] = part.px[si]; out[di + 1] = part.px[si + 1]; out[di + 2] = part.px[si + 2]; out[di + 3] = Math.round(a * 255); continue; }
      const oa = a + da * (1 - a);
      for (let c = 0; c < 3; c++) out[di + c] = Math.round((part.px[si + c] * a + out[di + c] * da * (1 - a)) / oa); out[di + 3] = Math.round(oa * 255);
    }
  }
  return out;
}

/** Analytic 2-bone IK. Mutates pose[upper], pose[lower]. Returns false if the chain is invalid. */
export function solveIK2(bones: Bone[], pose: Record<string, PoseVal>, upperId: string, lowerId: string, tx: number, ty: number, bend: 1 | -1 = 1): boolean {
  const up = bones.find((b) => b.id === upperId), lo = bones.find((b) => b.id === lowerId);
  if (!up || !lo || lo.parent !== up.id || up.locked || lo.locked) return false;
  const pu = pose[up.id] ?? (pose[up.id] = newPose()), pl = pose[lo.id] ?? (pose[lo.id] = newPose());
  const W = worldMats(bones, { ...pose, [up.id]: { ...pu, rot: 0 } });
  const parentW = up.parent ? worldMats(bones, pose)[up.parent] : IDM; const [jx, jy] = apM(parentW, up.x + pu.dx, up.y + pu.dy); void W;
  const lx = lo.x + pl.dx, ly = lo.y + pl.dy; const l1 = Math.hypot(lx, ly) || 1e-6, phi = Math.atan2(ly, lx), l2 = lo.len;
  const dist = Math.min(Math.max(Math.hypot(tx - jx, ty - jy), Math.abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4);
  const cosA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist); const a = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const toElbow = Math.atan2(ty - jy, tx - jx) + bend * a; const ex = jx + Math.cos(toElbow) * l1, ey = jy + Math.sin(toElbow) * l1;
  const upperWorld = toElbow - phi; const lowerWorld = Math.atan2(ty - ey, tx - ex);
  pu.rot = upperWorld - angleOf(parentW) - up.rot; pl.rot = lowerWorld - upperWorld - lo.rot;
  const norm = (r: number) => Math.atan2(Math.sin(r), Math.cos(r)); pu.rot = norm(pu.rot); pl.rot = norm(pl.rot); return true;
}

// ---------- hierarchy helpers ----------
export function descendants(bones: Bone[], id: string): string[] {
  const out: string[] = []; const walk = (i: string) => bones.filter((b) => b.parent === i).forEach((b) => { out.push(b.id); walk(b.id); }); walk(id); return out;
}
/** Re-parent while preserving the bone's rest world transform. Refuses cycles. */
export function reparent(rig: Rig, id: string, parentId: string | null): boolean {
  const b = rig.bones.find((x) => x.id === id); if (!b) return false;
  if (parentId === id || (parentId && descendants(rig.bones, id).includes(parentId))) return false;
  const W = worldMats(rig.bones); const wm = W[id]; const pm = parentId ? W[parentId] : IDM; const l = mul(invM(pm), wm);
  b.parent = parentId; b.x = l[4]; b.y = l[5]; b.rot = angleOf(l); return true;
}
export function addBoneWorld(rig: Rig, name: string, jx: number, jy: number, tx: number, ty: number, parent: string | null): Bone {
  const W = worldMats(rig.bones); const pm = parent && W[parent] ? W[parent] : IDM; const wAng = Math.atan2(ty - jy, tx - jx);
  const [lx, ly] = apM(invM(pm), jx, jy);
  const b: Bone = { id: uid(), name, parent: parent && W[parent] ? parent : null, x: lx, y: ly, rot: wAng - angleOf(pm), len: Math.max(1, Math.hypot(tx - jx, ty - jy)), locked: false, hidden: false };
  rig.bones.push(b); return b;
}
export function deleteBone(rig: Rig, id: string) {
  const b = rig.bones.find((x) => x.id === id); if (!b) return;
  const kids = rig.bones.filter((k) => k.parent === id).map((k) => k.id);
  for (const k of kids) reparent(rig, k, b.parent);
  rig.bones = rig.bones.filter((x) => x.id !== id); rig.parts.forEach((p) => { if (p.bone === id) p.bone = null; });
  if (rig.imageBinding?.bones.includes(id)) { rig.imageBinding = null; if (rig.source === 'image') rig.source = rig.parts.length ? 'parts' : undefined; }
}
export const swapLR = (s: string) => s.replace(/Left|Right|left|right/g, (m) => ({ Left: 'Right', Right: 'Left', left: 'right', right: 'left' }[m] as string));

/** Mirrors a rig about vertical line x = cx. New ids. Returns the rig and old->new bone id map. */
export function mirrorRig(rig: Rig, cx: number): { rig: Rig; map: Record<string, string> } {
  const W0 = worldMats(rig.bones); const map: Record<string, string> = {}; rig.bones.forEach((b) => (map[b.id] = uid()));
  const Wm: Record<string, M> = {}; const bones: Bone[] = []; const byId = new Map(rig.bones.map((b) => [b.id, b]));
  const build = (b: Bone) => {
    if (Wm[b.id]) return; const par = b.parent ? byId.get(b.parent) : null; if (par) build(par);
    const [jx, jy] = apM(W0[b.id], 0, 0); const th = Math.PI - angleOf(W0[b.id]); const wm = mul(trM(2 * cx - jx, jy), rotM(th)); Wm[b.id] = wm;
    const l = mul(par ? invM(Wm[par.id]) : IDM, wm);
    bones.push({ ...b, id: map[b.id], name: swapLR(b.name), parent: b.parent ? map[b.parent] : null, x: l[4], y: l[5], rot: angleOf(l) });
  };
  rig.bones.forEach(build);
  const parts: Part[] = rig.parts.map((p) => {
    const px = new Uint8ClampedArray(p.px.length), mask = new Uint8Array(p.mask.length);
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const s = y * p.w + x, d = y * p.w + (p.w - 1 - x); mask[d] = p.mask[s]; for (let c = 0; c < 4; c++) px[d * 4 + c] = p.px[s * 4 + c]; }
    return { ...p, id: uid(), name: swapLR(p.name), side: p.side === 'L' ? 'R' : p.side === 'R' ? 'L' : '', x: 2 * cx - p.x - p.w, px, mask, pivot: { x: 2 * cx - p.pivot.x, y: p.pivot.y }, bone: p.bone ? map[p.bone] : null };
  });
  let imageBinding: ImageBinding | null = null;
  if (rig.imageBinding) {
    const old = rig.imageBinding, boundBones: string[] = [], remap = new Uint8Array(old.bones.length + 1);
    old.bones.forEach((id, i) => { const mapped = map[id]; if (mapped) { boundBones.push(mapped); remap[i + 1] = boundBones.length; } });
    const labels = new Uint8Array(old.labels.length); const pixels = old.pixels ? new Uint8ClampedArray(old.pixels.length) : undefined;
    for (let y = 0; y < old.height; y++) for (let x = 0; x < old.width; x++) {
      const si = y * old.width + x, di = y * old.width + (old.width - 1 - x); labels[di] = remap[old.labels[si]];
      if (pixels && old.pixels) for (let c = 0; c < 4; c++) pixels[di * 4 + c] = old.pixels[si * 4 + c];
    }
    imageBinding = { width: old.width, height: old.height, mode: old.mode, bones: boundBones, labels, pixels };
  }
  return { rig: { bones, parts, imageBinding, source: rig.source }, map };
}
/** Copies/mirrors animation tracks between rigs by bone name. */
export function remapTracks(from: Rig, to: Rig, tracks: Tracks, mirror: boolean): Tracks {
  const out: Tracks = {}; const idByName = new Map(to.bones.map((b) => [b.name, b.id])); const partByName = new Map(to.parts.map((p) => [p.name, p.id]));
  const fb = new Map(from.bones.map((b) => [b.id, b.name])); const fp = new Map(from.parts.map((p) => [p.id, p.name]));
  for (const k of Object.keys(tracks)) {
    let nk: string | undefined;
    if (k.startsWith('part:')) { const n = fp.get(k.slice(5)); const t = n && partByName.get(mirror ? swapLR(n) : n); if (t) nk = 'part:' + t; }
    else { const [id, ch] = k.split('.'); const n = fb.get(id); const t = n && idByName.get(mirror ? swapLR(n) : n); if (t) nk = t + '.' + ch; }
    if (!nk) continue; const flip = mirror && (nk.endsWith('.dx') || nk.endsWith('.rot'));
    out[nk] = tracks[k].map((key) => ({ ...key, v: flip ? -key.v : key.v }));
  }
  return out;
}

// ---------- auto rig from extracted parts ----------
const CAT_ORDER: Record<string, number> = { legLower: 0, legUpper: 1, torso: 2, clothing: 3, armLower: 4, armUpper: 5, head: 6, hair: 7, accessory: 8, custom: 9 };
export const defaultZ = (cat: string) => (CAT_ORDER[cat] ?? 5) * 10;
export function defaultPivot(cat: string, x: number, y: number, w: number, h: number) {
  if (cat === 'head' || cat === 'hair' || cat === 'torso') return { x: x + w / 2, y: y + h - 0.5 };
  if (cat === 'armUpper' || cat === 'armLower' || cat === 'legUpper' || cat === 'legLower') return { x: x + w / 2, y: y + 0.5 };
  return { x: x + w / 2, y: y + h / 2 };
}
/** Builds a humanoid hierarchy from parts, using part pivots as joints. Replaces rig.bones. */
export function autoRig(rig: Rig): string[] {
  const log: string[] = []; rig.bones = []; rig.parts.forEach((p) => (p.bone = null)); rig.imageBinding = null; rig.source = 'parts';
  const find = (cat: string, side = '') => rig.parts.find((p) => p.cat === cat && p.side === side);
  const torso = find('torso'); const hipX = torso ? torso.pivot.x : rig.parts[0]?.pivot.x ?? 0, hipY = torso ? torso.pivot.y : rig.parts[0]?.pivot.y ?? 0;
  const root = addBoneWorld(rig, 'Root', hipX, hipY, hipX, hipY - 2, null); const UP = (x: number, y: number, len: number, name: string, parent: string) => addBoneWorld(rig, name, x, y, x, y - len, parent);
  const DOWN = (x: number, y: number, len: number, name: string, parent: string) => addBoneWorld(rig, name, x, y, x, y + len, parent);
  let tb = root;
  if (torso) { tb = UP(torso.pivot.x, torso.pivot.y, Math.max(2, torso.h - 1), 'Torso', root.id); torso.bone = tb.id; }
  const head = find('head'), hair = find('hair'); let hb: Bone | null = null;
  if (head) { hb = UP(head.pivot.x, head.pivot.y, Math.max(2, head.h - 1), 'Head', tb.id); head.bone = hb.id; }
  if (hair) { const hr = UP(hair.pivot.x, hair.pivot.y, Math.max(2, hair.h - 1), 'Hair', (hb ?? tb).id); hair.bone = hr.id; }
  for (const s of ['L', 'R'] as const) {
    const side = s === 'L' ? 'Left' : 'Right';
    const ua = find('armUpper', s), la = find('armLower', s), ul = find('legUpper', s), ll = find('legLower', s);
    if (ua) { const b = DOWN(ua.pivot.x, ua.pivot.y, ua.h, `${side} Upper Arm`, tb.id); ua.bone = b.id; if (la) { const b2 = DOWN(la.pivot.x, la.pivot.y, la.h, `${side} Lower Arm`, b.id); la.bone = b2.id; } }
    else if (la) { const b2 = DOWN(la.pivot.x, la.pivot.y, la.h, `${side} Lower Arm`, tb.id); la.bone = b2.id; }
    if (ul) { const b = DOWN(ul.pivot.x, ul.pivot.y, ul.h, `${side} Thigh`, root.id); ul.bone = b.id; if (ll) { const b2 = DOWN(ll.pivot.x, ll.pivot.y, ll.h, `${side} Shin`, b.id); ll.bone = b2.id; } }
    else if (ll) { const b2 = DOWN(ll.pivot.x, ll.pivot.y, ll.h, `${side} Shin`, root.id); ll.bone = b2.id; }
  }
  for (const p of rig.parts) if (!p.bone) { p.bone = tb.id; log.push(`"${p.name}" attached to ${tb.name}.`); }
  log.push(`Created ${rig.bones.length} bones.`); return log;
}
export function addPart(rig: Rig, p: Part) { rig.parts.push(p); }
