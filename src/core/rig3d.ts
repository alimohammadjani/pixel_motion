// 3D motion bridge: a small, approximate 3D skeleton built from the four direction rigs.
//
// Why: a 2D rig can only rotate parts in its own view plane, so animating the same
// action four times is the slowest part of the workflow. This module reads the rest
// positions of every direction (front/back give width + height, a side view gives
// depth), lifts a 2D pose from one direction into 3D by rotating each bone about that
// view's depth axis, and projects the posed 3D skeleton into another direction.
//
// It is deliberately approximate: four silhouettes / four rigs cannot describe hidden
// geometry, so results are a starting point (and a visible guide), not ground truth.
// All maths is pure and deterministic; no UI imports.
import { DIRS, type Bone, type Dir, type PoseVal, type Project, type RigClip, type Tracks } from './types';
import { evalPose, roleOf, setKey, trackKey } from './anim';
import { IDM, angleOf, apM, invM, newPose, worldMats, type M } from './rig';

export type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const hyp = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => { const l = hyp(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** World axes: x = right, y = up, z = towards the character's back (the front camera looks along +z). */
export interface ViewBasis { r: V3; d: V3; n: V3 }
/** Screen axes (right, down) of each reference view expressed in world space, plus the view normal. */
export const VIEW_BASIS = (() => {
  const raw: Record<Dir, [V3, V3]> = {
    front: [[1, 0, 0], [0, -1, 0]],
    back: [[-1, 0, 0], [0, -1, 0]],
    left: [[0, 0, 1], [0, -1, 0]],
    right: [[0, 0, -1], [0, -1, 0]],
  };
  const out = {} as Record<Dir, ViewBasis>;
  for (const d of DIRS) { const [r, dd] = raw[d]; out[d] = { r, d: dd, n: norm(cross(r, dd)) }; }
  return out;
})();

/**
 * Rotates a world vector inside a view's screen plane (positive = clockwise on screen,
 * matching the 2D rig's local rotation) while keeping its depth component.
 */
export function liftVector(b: ViewBasis, v: V3, ang: number): V3 {
  if (!ang) return v;
  const c = Math.cos(ang), s = Math.sin(ang);
  const a = dot(v, b.r), d = dot(v, b.d), n = dot(v, b.n);
  const a2 = a * c - d * s, d2 = a * s + d * c;
  return [a2 * b.r[0] + d2 * b.d[0] + n * b.n[0], a2 * b.r[1] + d2 * b.d[1] + n * b.n[1], a2 * b.r[2] + d2 * b.d[2] + n * b.n[2]];
}
const screenOf = (b: ViewBasis, v: V3): [number, number] => [dot(v, b.r), dot(v, b.d)];

// ---------- bridge construction ----------
export interface BridgeBone {
  /** Canonical role key shared by the four rigs (from the bone name). */
  key: string;
  name: string;
  parent: string | null;
  /** Rest joint in world space. */
  joint: V3;
  /** Unit rest direction. */
  restDir: V3;
  /** Rest world angle of the bone in each direction's screen space (radians). */
  restAng: Partial<Record<Dir, number>>;
  /** Rest bone length in each direction (pixels). */
  restLen: Partial<Record<Dir, number>>;
  ids: Partial<Record<Dir, string>>;
  /** True when the depth of this joint comes from a side rig instead of the parent. */
  hasDepth: boolean;
}
export interface Bridge {
  ok: boolean;
  bones: BridgeBone[];
  order: string[];
  byKey: Record<string, BridgeBone>;
  /** View that supplies width and height. */
  refDir: Dir | null;
  /** View that supplies depth. */
  depthDir: Dir | null;
  warnings: string[];
}

function frameOf(p: Project, d: Dir) {
  const v = p.character.views[d];
  return { cx: v.centerX ?? (v.img ? v.img.w / 2 : p.w / 2), gy: v.groundY ?? (v.img ? v.img.h : p.h) };
}

/** Builds the approximate 3D rest skeleton from the four rigs. Deterministic and side-effect free. */
export function buildBridge(p: Project): Bridge {
  const rigs = p.character.rigs;
  const has = (d: Dir) => rigs[d].bones.length > 0;
  const warnings: string[] = [];
  const refDir: Dir | null = has('front') ? 'front' : has('back') ? 'back' : null;
  const depthDir: Dir | null = has('left') ? 'left' : has('right') ? 'right' : null;
  if (!refDir) warnings.push('Rig the front (or back) direction first: the bridge needs one facing rig for width and height.');
  if (!depthDir) warnings.push('Rig a side view (left or right): the bridge learns depth from it. Copy or mirror your rig into that direction.');
  const ok = !!refDir && !!depthDir;
  const mats: Partial<Record<Dir, Record<string, M>>> = {};
  const restM = (d: Dir) => (mats[d] ??= worldMats(rigs[d].bones));
  const keyFor = (b: Bone) => roleOf(b.name) ?? 'name:' + b.name.trim().toLowerCase();
  const ids: Record<string, Partial<Record<Dir, string>>> = {};
  const names: Record<string, string> = {};
  const parents: Record<string, string | null> = {};
  const orderDirs: Dir[] = [...new Set<Dir>([...(refDir ? [refDir] : []), ...(depthDir ? [depthDir] : []), ...DIRS])];
  for (const d of orderDirs) for (const b of rigs[d].bones) {
    const k = keyFor(b);
    (ids[k] ??= {});
    if (ids[k][d]) { if (!warnings.includes(`Duplicate bone role in ${d}.`)) warnings.push(`Duplicate bone role in ${d}.`); continue; }
    ids[k][d] = b.id;
    if (!(k in names)) names[k] = b.name;
    if (!(k in parents)) {
      const par = b.parent ? rigs[d].bones.find((x) => x.id === b.parent) : null;
      parents[k] = par ? keyFor(par) : null;
    }
  }
  const keys = Object.keys(ids);
  const order: string[] = []; const seen = new Set<string>();
  const visit = (k: string, depth = 0) => {
    if (seen.has(k) || depth > 64) return;
    const par = parents[k]; if (par && par !== k && par in ids) visit(par, depth + 1);
    if (!seen.has(k)) { seen.add(k); order.push(k); }
  };
  keys.forEach((k) => visit(k));

  const joint2 = (d: Dir, k: string): [number, number] | null => {
    const id = ids[k][d]; if (!id) return null; const m = restM(d)[id]; return m ? apM(m, 0, 0) : null;
  };
  const joints: Record<string, V3> = {};
  const hasDepth: Record<string, boolean> = {};
  for (const k of order) {
    const par = parents[k] && parents[k] !== k && joints[parents[k]!] ? parents[k]! : null;
    const fr = refDir ? frameOf(p, refDir) : null;
    const p2 = refDir ? joint2(refDir, k) : null;
    let x = par ? joints[par][0] : 0, y = par ? joints[par][1] : 0;
    if (p2 && fr && refDir) { x = (refDir === 'back' ? -1 : 1) * (p2[0] - fr.cx); y = fr.gy - p2[1]; }
    let z = par ? joints[par][2] : 0; let depth = false;
    if (depthDir) {
      const pz = joint2(depthDir, k);
      if (pz) {
        const fz = frameOf(p, depthDir); const u = pz[0] - fz.cx;
        z = depthDir === 'left' ? u : -u; depth = true;
        if (!p2) y = fz.gy - pz[1];
      }
    }
    joints[k] = [x, y, z]; hasDepth[k] = depth;
  }

  const children: Record<string, string[]> = {};
  for (const k of order) { const par = parents[k]; if (par && par !== k && par in joints) (children[par] ??= []).push(k); }
  /** Combines the facing rig's rest direction with the side rig's rest direction into one 3D direction. */
  const dirFromAngles = (k: string): V3 | null => {
    const ang = (d: Dir | null): number | null => (d && ids[k][d] ? angleOf(restM(d)[ids[k][d]!]) : null);
    const aF = ang(refDir), aS = ang(depthDir);
    if (aF === null && aS === null) return null;
    let x = 0, y = 0, z = 0;
    if (aF !== null && refDir) { const v = add(mul(VIEW_BASIS[refDir].r, Math.cos(aF)), mul(VIEW_BASIS[refDir].d, Math.sin(aF))); x = v[0]; y = v[1]; }
    if (aS !== null && depthDir) { const v = add(mul(VIEW_BASIS[depthDir].r, Math.cos(aS)), mul(VIEW_BASIS[depthDir].d, Math.sin(aS))); z = v[2]; if (aF === null) y = v[1]; }
    if (Math.hypot(x, y, z) < 1e-6) return null;
    return norm([x, y, z]);
  };
  const byKey: Record<string, BridgeBone> = {};
  for (const k of order) {
    let v: V3 | null = dirFromAngles(k);
    if (!v) { for (const c of children[k] ?? []) { const d = sub(joints[c], joints[k]); if (hyp(d) > hyp(v ?? [0, 0, 0])) v = d; } }
    if (!v) v = [0, -1, 0];
    const restAng: Partial<Record<Dir, number>> = {}; const restLen: Partial<Record<Dir, number>> = {};
    for (const d of DIRS) {
      const id = ids[k][d]; if (!id) continue;
      const m = restM(d)[id]; if (m) restAng[d] = angleOf(m);
      const bone = rigs[d].bones.find((b) => b.id === id); if (bone) restLen[d] = bone.len;
    }
    byKey[k] = { key: k, name: names[k] ?? k, parent: parents[k] && parents[k] !== k ? parents[k] : null, joint: joints[k], restDir: norm(v), restAng, restLen, ids: ids[k], hasDepth: hasDepth[k] };  }
  return { ok, bones: order.map((k) => byKey[k]), order, byKey, refDir, depthDir, warnings };
}

/** The rest direction as the given view understands it (fitted so its projection equals that rig's rest angle). */
function fittedRest(bridge: Bridge, key: string, d: Dir): V3 {
  const b = bridge.byKey[key]; if (!b) return [0, -1, 0];
  const ang = b.restAng[d]; if (ang === undefined) return b.restDir;
  const basis = VIEW_BASIS[d]; const proj = screenOf(basis, b.restDir);
  if (Math.hypot(proj[0], proj[1]) < 0.15) return b.restDir;
  return liftVector(basis, b.restDir, wrap(ang - Math.atan2(proj[1], proj[0])));
}

// ---------- pose lift / projection ----------
export interface Skeleton3D {
  /** Posed 3D joint positions. */
  joint: Record<string, V3>;
  /** Posed 3D bone directions (unit). */
  dir: Record<string, V3>;
  /** The rest direction as the source view understands it. */
  rest: Record<string, V3>;
  /** Accumulated screen-space rotation per bone. */
  theta: Record<string, number>;
}
/**
 * Lifts a 2D pose of one direction into the 3D skeleton. Every local rotation is a
 * rotation about that view's depth axis, so accumulated rotations stay commutative.
 * Local translations are applied in the parent's frame, exactly like the 2D rig.
 */
export function posedSkeleton(bridge: Bridge, from: Dir, pose: Record<string, PoseVal>): Skeleton3D {
  const basis = VIEW_BASIS[from];
  const joint: Record<string, V3> = {}; const dir: Record<string, V3> = {}; const rest: Record<string, V3> = {}; const theta: Record<string, number> = {};
  for (const key of bridge.order) {
    const b = bridge.byKey[key];
    const id = b.ids[from]; const pv = (id && pose[id]) || newPose();
    const par = b.parent && bridge.byKey[b.parent] ? b.parent : null;
    theta[key] = (par ? theta[par] : 0) + pv.rot;
    const parentTheta = par ? theta[par] : 0;
    const off: V3 = par ? sub(b.joint, bridge.byKey[par].joint) : [b.joint[0], b.joint[1], b.joint[2]];
    const local = add(off, add(mul(basis.r, pv.dx), mul(basis.d, pv.dy)));
    const base: V3 = par ? joint[par] : [0, 0, 0];
    joint[key] = add(base, liftVector(basis, local, parentTheta));
    rest[key] = fittedRest(bridge, key, from);
    dir[key] = liftVector(basis, rest[key], theta[key]);
  }
  return { joint, dir, rest, theta };
}

export interface SolveOptions {
  /** Match the projected 3D joints with small translations (limb lift / body bob). Default true. */
  lift?: boolean;
  /** Maximum local translation per bone in pixels; keeps rigid parts connected. Default 1.5. */
  maxShift?: number;
  /**
   * What the small translations aim at. `tip` (default) moves a bone so its far end
   * lands on the projected 3D tip — that is how a limb lifts in a facing view when it
   * swings towards the camera. `joint` keeps every joint planted (safer, less motion).
   */
  match?: 'tip' | 'joint';
}
/**
 * Projects a pose of `from` into the rig of `to`. Rotations come from the projected
 * 3D bone directions. A bone's rest length is preserved (rigid cutout), so forward/back
 * swings are only visible as a lifted limb: the optional small translations express
 * that, and the 3D guide shows the true projection for the artist to redraw against.
 */
export function solvePoseToDir(p: Project, bridge: Bridge, from: Dir, pose: Record<string, PoseVal>, to: Dir, o: SolveOptions = {}): Record<string, PoseVal> {
  const rig = p.character.rigs[to];
  if (!bridge.ok || !rig.bones.length) return {};
  const sk = posedSkeleton(bridge, from, pose);
  const basisTo = VIEW_BASIS[to];
  const fr = frameOf(p, to);
  const W0 = worldMats(rig.bones);
  const toScreen = (v: V3): [number, number] => [fr.cx + dot(v, basisTo.r), fr.gy + dot(v, basisTo.d)];
  const dw: Record<string, number> = {};
  for (const key of bridge.order) {
    const b = bridge.byKey[key];
    const pd = screenOf(basisTo, sk.dir[key]); const rd = screenOf(basisTo, sk.rest[key]);
    const par = b.parent && bridge.byKey[b.parent] ? b.parent : null;
    if (Math.hypot(pd[0], pd[1]) < 0.2 || Math.hypot(rd[0], rd[1]) < 0.2) { dw[key] = par ? dw[par] : 0; continue; }
    dw[key] = wrap(Math.atan2(pd[1], pd[0]) - Math.atan2(rd[1], rd[0]));
  }
  const keyOfId: Record<string, string> = {};
  for (const key of bridge.order) { const id = bridge.byKey[key].ids[to]; if (id) keyOfId[id] = key; }
  const byId = new Map(rig.bones.map((b) => [b.id, b]));
  const out: Record<string, PoseVal> = {}; const done = new Set<string>();
  const solve = (b: Bone, depth = 0) => {
    if (done.has(b.id) || depth > 64) return;
    if (b.parent && byId.has(b.parent)) solve(byId.get(b.parent)!, depth + 1);
    done.add(b.id);
    const key = keyOfId[b.id]; if (!key) return;
    const bb = bridge.byKey[key];
    const pv = newPose();
    let anc = 0; let par = b.parent;
    while (par) { const k = keyOfId[par]; if (k !== undefined) anc += dw[k] ?? 0; par = byId.get(par)?.parent ?? null; }
    pv.rot = wrap((dw[key] ?? 0) - anc);
    out[b.id] = pv;
    if (o.lift === false) return;
    const len3 = bridgeLen(bb, from);
    const restTip3 = add(bb.joint, mul(bb.restDir, len3));
    const posedTip3 = add(sk.joint[key], mul(sk.dir[key], len3));
    // Motion delta only: any systematic offset between the 3D rest skeleton and this
    // rig's rest position cancels out, so a rest pose always maps to a rest pose.
    let want: [number, number];
    if ((o.match ?? 'tip') === 'joint') {
      const a = toScreen(bb.joint), c = toScreen(sk.joint[key]);
      const base = apM(W0[b.id], 0, 0);
      want = [base[0] + c[0] - a[0], base[1] + c[1] - a[1]];
    } else {
      const a = toScreen(restTip3), c = toScreen(posedTip3);
      const base = apM(W0[b.id], b.len, 0);
      want = [base[0] + c[0] - a[0], base[1] + c[1] - a[1]];
    }
    const W = worldMats(rig.bones, out);
    const parentW = b.parent && W[b.parent] ? W[b.parent] : IDM;
    const local = apM(invM(parentW), want[0], want[1]);
    const Rb = { c: Math.cos(b.rot + pv.rot), s: Math.sin(b.rot + pv.rot) };
    const own = (o.match ?? 'tip') === 'joint' ? ([0, 0] as [number, number]) : ([Rb.c * b.len, Rb.s * b.len] as [number, number]);
    let dx = local[0] - own[0] - b.x, dy = local[1] - own[1] - b.y;
    const maxS = o.maxShift ?? 1.5; const m = Math.hypot(dx, dy);
    if (m > maxS) { dx *= maxS / m; dy *= maxS / m; }
    if (Math.abs(dx) < 0.03) dx = 0; if (Math.abs(dy) < 0.03) dy = 0;
    pv.dx = dx; pv.dy = dy;
  };
  rig.bones.forEach((b) => solve(b));
  return out;
}

const q = (v: number, d: number) => { const s = 10 ** d; return Math.round(v * s) / s; };
/** Samples the whole clip in `from` and returns editable tracks for `to`. Rotations and lifts only. */
export function solveTracks(p: Project, bridge: Bridge, clip: RigClip, from: Dir, to: Dir, o: SolveOptions = {}): Tracks {
  const src = p.character.rigs[from]; const tr: Tracks = {};
  if (!bridge.ok || from === to || !src.bones.length) return tr;
  for (let t = 0; t < clip.length; t++) {
    const { pose } = evalPose(src, clip.tracks[from] ?? {}, t, clip.loop, clip.length);
    const solved = solvePoseToDir(p, bridge, from, pose, to, o);
    for (const [id, pv] of Object.entries(solved)) {
      setKey(tr, trackKey(id, 'rot'), t, q(pv.rot, 4), clip.settings.ease);
      setKey(tr, trackKey(id, 'dx'), t, q(pv.dx, 2), clip.settings.ease);
      setKey(tr, trackKey(id, 'dy'), t, q(pv.dy, 2), clip.settings.ease);
    }
  }
  return tr;
}

/** Directions that have a rig and at least one bridge bone. */
export function bridgeDirs(p: Project, bridge: Bridge): Dir[] {
  return DIRS.filter((d) => p.character.rigs[d].bones.length > 0 && bridge.order.some((k) => !!bridge.byKey[k].ids[d]));
}

// ---------- overlays ----------
export interface GuideSegment { key: string; name: string; a: [number, number]; b: [number, number]; depth: number; matched: boolean }
/** The posed 3D skeleton projected into one view, in that view's image coordinates. */
export function guideSkeleton(p: Project, bridge: Bridge, from: Dir, pose: Record<string, PoseVal>, to: Dir = from): GuideSegment[] {
  if (!bridge.order.length) return [];
  const sk = posedSkeleton(bridge, from, pose);
  const basis = VIEW_BASIS[to]; const fr = frameOf(p, to);
  const toScreen = (v: V3): [number, number] => [fr.cx + dot(v, basis.r), fr.gy + dot(v, basis.d)];
  const out: GuideSegment[] = [];
  for (const key of bridge.order) {
    const b = bridge.byKey[key]; const a = toScreen(sk.joint[key]);
    const d2 = screenOf(basis, sk.dir[key]);
    // True projection: a limb swinging towards the camera gets shorter instead of longer.
    const len = bridgeLen(b, to) || bridgeLen(b, from);
    const tip: [number, number] = [a[0] + d2[0] * len, a[1] + d2[1] * len];
    out.push({ key, name: b.name, a, b: tip, depth: sk.joint[key][2], matched: !!b.ids[to] });
  }
  return out;
}

export interface Seg3D { key: string; name: string; a: V3; b: V3 }
/** Rest length of a bridge bone, preferring the given direction. */
export const bridgeLen = (b: BridgeBone, prefer?: Dir): number =>
  (prefer && b.restLen[prefer]) || DIRS.map((d) => b.restLen[d]).find((v) => v !== undefined) || 4;
/** Bone segments of the posed 3D skeleton (for the 3D viewer). */
export function skeletonSegments3D(bridge: Bridge, sk: Skeleton3D, from: Dir): Seg3D[] {
  const out: Seg3D[] = [];
  for (const key of bridge.order) {
    const b = bridge.byKey[key]; const len = bridgeLen(b, from);
    out.push({ key, name: b.name, a: sk.joint[key], b: add(sk.joint[key], mul(sk.dir[key], len)) });
  }
  return out;
}

export interface Cam3 { yaw: number; pitch: number; zoom: number }
export interface Projected3D { pts: [number, number][]; depth: number[] }
/** Projected framing that does not jitter while the pose plays. */
export function bridgeFrame(bridge: Bridge): { c: V3; ext: number } {
  if (!bridge.bones.length) return { c: [0, 0, 0], ext: 1 };
  const mn: V3 = [Infinity, Infinity, Infinity], mx: V3 = [-Infinity, -Infinity, -Infinity];
  for (const b of bridge.bones) for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], b.joint[i]); mx[i] = Math.max(mx[i], b.joint[i]); }
  return { c: [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2], ext: Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2], 1) };
}
/** Rotates world points by a camera and maps them to pixels (screen y down). */
export function project3D(points: V3[], cam: Cam3, w: number, h: number, frame: { c: V3; ext: number }): Projected3D {
  const scale = (Math.min(w, h) / (frame.ext * 1.35)) * (Number.isFinite(cam.zoom) ? Math.max(0.05, cam.zoom) : 1);
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const pts: [number, number][] = []; const depth: number[] = [];
  for (const p of points) {
    const x = p[0] - frame.c[0], y = p[1] - frame.c[1], z = p[2] - frame.c[2];
    const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
    const Y = y * cp + z1 * sp, Z = -y * sp + z1 * cp;
    pts.push([w / 2 + x1 * scale, h / 2 - Y * scale]); depth.push(Z);
  }
  return { pts, depth };
}
