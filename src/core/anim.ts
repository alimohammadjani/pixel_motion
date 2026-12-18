// Keyframes, interpolation, playback timing, procedural motion templates and baking.
import { DIRS, uid, type Anim, type ClipEffect, type Dir, type Ease, type Img, type Key, type Layer, type MotionSettings, type PoseVal, type Project, type Rig, type RigClip, type Tracks } from './types';
import { D2R, IDM, invM, newPose, renderRig, worldMats } from './rig';
import { makeFrame } from './store';
import { applyEffect, compositeEffectStack, createEffectLayer } from './effects';

export const EASES: Ease[] = ['step', 'linear', 'easeIn', 'easeOut', 'easeInOut'];
export const CHANNELS = ['dx', 'dy', 'rot', 'sx', 'sy'] as const;
export type Channel = typeof CHANNELS[number];
export const CHANNEL_DEFAULT: Record<Channel, number> = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1 };
export const trackKey = (boneId: string, ch: Channel) => `${boneId}.${ch}`;
export const partKey = (partId: string) => `part:${partId}`;

export function ease(kind: Ease, u: number): number {
  u = Math.max(0, Math.min(1, u));
  switch (kind) { case 'step': return 0; case 'easeIn': return u * u; case 'easeOut': return 1 - (1 - u) * (1 - u); case 'easeInOut': return u * u * (3 - 2 * u); default: return u; }
}
/** Samples a sorted key list at time t. Wraps from last key to first when looping. */
export function sampleTrack(keys: Key[] | undefined, t: number, loop = false, length = 0): number | undefined {
  if (!keys || !keys.length) return undefined; const first = keys[0], last = keys[keys.length - 1];
  if (keys.length === 1) return first.v;
  if (loop && length > 0 && (t < first.t || t >= last.t)) {
    const span = first.t + length - last.t; if (span <= 0) return first.v;
    const tt = t < first.t ? t + length : t; const u = (tt - last.t) / span; return last.v + (first.v - last.v) * ease(last.ease, u);
  }
  if (t <= first.t) return first.v; if (t >= last.t) return last.v;
  let i = 0; while (i < keys.length - 2 && keys[i + 1].t <= t) i++;
  const a = keys[i], b = keys[i + 1]; return a.v + (b.v - a.v) * ease(a.ease, (t - a.t) / (b.t - a.t));
}
export function setKey(tr: Tracks, k: string, t: number, v: number, e: Ease = 'linear') {
  const arr = (tr[k] ??= []); const ex = arr.find((x) => x.t === t);
  if (ex) { ex.v = v; if (e) ex.ease = ex.ease || e; } else { arr.push({ t, v, ease: e }); arr.sort((a, b) => a.t - b.t); }
}
export const removeKey = (tr: Tracks, k: string, t: number) => { if (!tr[k]) return; tr[k] = tr[k].filter((x) => x.t !== t); if (!tr[k].length) delete tr[k]; };
export const hasKeyAt = (tr: Tracks, boneId: string, t: number) => CHANNELS.some((c) => tr[trackKey(boneId, c)]?.some((k) => k.t === t));
export function evalPose(rig: Rig, tracks: Tracks, t: number, loop: boolean, length: number): { pose: Record<string, PoseVal>; opacity: Record<string, number> } {
  const pose: Record<string, PoseVal> = {}; const opacity: Record<string, number> = {};
  for (const b of rig.bones) { const p = newPose(); for (const c of CHANNELS) { const v = sampleTrack(tracks[trackKey(b.id, c)], t, loop, length); if (v !== undefined) p[c] = v; } pose[b.id] = p; }
  for (const part of rig.parts) { const v = sampleTrack(tracks[partKey(part.id)], t, loop, length); if (v !== undefined) opacity[part.id] = v; }
  return { pose, opacity };
}

// ---------- roles ----------
export function roleOf(name: string): string | null {
  const n = name.toLowerCase(); const s = /left|[._ ]l$|^l[._ ]/.test(n) ? 'L' : /right|[._ ]r$|^r[._ ]/.test(n) ? 'R' : '';
  if (/hair/.test(n)) return 'hair'; if (/cape|cloak|scarf|cloth/.test(n)) return 'cape'; if (/weapon|sword|staff|wand/.test(n)) return 'weapon';
  if (/root|pelvis|hips?$/.test(n)) return 'root'; if (/head/.test(n)) return 'head'; if (/torso|body|spine|chest/.test(n)) return 'torso';
  if (s) {
    if (/lower.*arm|fore|hand/.test(n)) return 'lArm' + s; if (/arm/.test(n)) return 'uArm' + s;
    if (/shin|calf|foot|lower.*leg/.test(n)) return 'shin' + s; if (/thigh|leg|upper.*leg/.test(n)) return 'thigh' + s;
  }
  return null;
}

// ---------- procedural templates ----------
export const defaultSettings = (): MotionSettings => ({ strength: 1, bob: 1, swing: 1, secondary: 1, overshoot: 0.3, anticipation: 0.6, keyStep: 1, ease: 'easeInOut' });
type Pt = [number, number];
/** Per-role pose offsets. wy is a world-vertical lift in pixels, converted to the bone's local frame. */
type RP = Record<string, { dx: number; dy: number; rot: number; wy?: number }>;
const sm = (u: number) => u * u * (3 - 2 * u);
export function curve(u: number, pts: Pt[]): number {
  if (u <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) if (u <= pts[i + 1][0]) { const [a, va] = pts[i], [b, vb] = pts[i + 1]; return va + (vb - va) * sm((u - a) / (b - a)); }
  return pts[pts.length - 1][1];
}
type Entry = [string, 'dx' | 'dy' | 'rot', Pt[]];
interface Tpl { name: string; length: number; loop: boolean; cyc?: (u: number, s: MotionSettings, k: Dk) => RP; table?: (s: MotionSettings) => Entry[] }
interface Dk { side: boolean; f: number; sg: (role: string) => number }
const outSign = (dir: Dir, side: string) => (dir === 'front' ? (side === 'L' ? -1 : 1) : (side === 'L' ? 1 : -1));
function dirK(dir: Dir): Dk {
  const side = dir === 'left' || dir === 'right'; const f = dir === 'left' ? 1 : dir === 'right' ? -1 : 0;
  return { side, f, sg: (r) => { const sd = r.endsWith('L') ? 'L' : r.endsWith('R') ? 'R' : ''; if (side) return f; return sd ? outSign(dir, sd) : 0; } };
}
const add = (o: RP, r: string, v: Partial<{ dx: number; dy: number; rot: number; wy: number }>) => { const c = (o[r] ??= { dx: 0, dy: 0, rot: 0 }); c.dx += v.dx ?? 0; c.dy += v.dy ?? 0; c.rot += v.rot ?? 0; c.wy = (c.wy ?? 0) + (v.wy ?? 0); };
function gait(u: number, s: MotionSettings, k: Dk, m: { swing: number; bob: number; lean: number; elbow: number }): RP {
  const o: RP = {}; const ph = 2 * Math.PI * u, sn = Math.sin(ph), cs = Math.cos(ph); const S = s.swing * s.strength * m.swing, B = s.bob * s.strength * m.bob, f = k.f;
  add(o, 'root', { dy: -Math.abs(sn) * B }); add(o, 'head', { dy: Math.abs(Math.sin(ph - 0.5)) * 0.4 * B });
  if (k.side) {
    add(o, 'thighL', { rot: f * 28 * S * sn }); add(o, 'thighR', { rot: -f * 28 * S * sn });
    add(o, 'shinL', { rot: -f * 35 * S * Math.max(0, cs) }); add(o, 'shinR', { rot: -f * 35 * S * Math.max(0, -cs) });
    add(o, 'uArmL', { rot: -f * 30 * S * sn }); add(o, 'uArmR', { rot: f * 30 * S * sn });
    add(o, 'lArmL', { rot: f * (m.elbow + 14 * Math.max(0, -sn)) * S }); add(o, 'lArmR', { rot: f * (m.elbow + 14 * Math.max(0, sn)) * S });
    add(o, 'torso', { rot: f * m.lean });
  } else {
    // Facing views: the legs march (one lifts while the other plants) and the arms swing outwards.
    // A forward/back swing is invisible from the front, so the lift is a real vertical translation.
    const L = Math.min(2.5, S), lift = Math.max(0, sn) * 2.6 * L, liftR = Math.max(0, -sn) * 2.6 * L;
    add(o, 'thighL', { wy: -lift, rot: k.sg('thighL') * 3 * L * sn }); add(o, 'thighR', { wy: -liftR, rot: k.sg('thighR') * -3 * L * sn });
    add(o, 'shinL', { rot: -k.sg('shinL') * 7 * L * Math.max(0, sn) }); add(o, 'shinR', { rot: -k.sg('shinR') * 7 * L * Math.max(0, -sn) });
    add(o, 'uArmL', { rot: k.sg('uArmL') * -7 * L * sn, wy: -Math.max(0, -sn) * 1.1 * L }); add(o, 'uArmR', { rot: k.sg('uArmR') * 7 * L * sn, wy: -Math.max(0, sn) * 1.1 * L });
    add(o, 'torso', { rot: 2 * sn * s.strength });
  }
  add(o, 'hair', { rot: s.secondary * (k.f || 1) * 5 * Math.sin(2 * ph - 1) }); add(o, 'cape', { rot: s.secondary * (k.f || 1) * 8 * Math.sin(2 * ph - 1.4) });
  return o;
}
export const TEMPLATES: Record<string, Tpl> = {
  Idle: { name: 'Idle', length: 8, loop: true, cyc: (u, s, k) => {
    const o: RP = {}; const ph = 2 * Math.PI * u, b = 0.5 + 0.5 * Math.sin(ph), B = s.bob * s.strength;
    add(o, 'torso', { dy: -0.7 * B * b }); add(o, 'head', { dy: -0.7 * B * (0.5 + 0.5 * Math.sin(ph - 0.5)) });
    add(o, 'uArmL', { rot: k.sg('uArmL') * 2.5 * s.strength * Math.sin(ph - 0.4) }); add(o, 'uArmR', { rot: k.sg('uArmR') * -2.5 * s.strength * Math.sin(ph - 0.4) });
    add(o, 'hair', { rot: s.secondary * (k.f || 1) * 3 * Math.sin(ph - 1.2) }); add(o, 'cape', { rot: s.secondary * (k.f || 1) * 4 * Math.sin(ph - 1.4) }); return o; } },
  Walk: { name: 'Walk', length: 8, loop: true, cyc: (u, s, k) => gait(u, s, k, { swing: 1, bob: 1, lean: 2, elbow: 12 }) },
  Run: { name: 'Run', length: 6, loop: true, cyc: (u, s, k) => gait(u, s, k, { swing: 1.7, bob: 2.2, lean: 9, elbow: 55 }) },
  Jump: { name: 'Jump', length: 12, loop: false, table: (s) => { const A = s.strength, a = s.anticipation, w = s.swing * A; return [
    ['root', 'dy', [[0, 0], [0.18, 3 * a * A], [0.32, -2 * A], [0.5, -9 * A], [0.75, -7 * A], [0.9, 1.5 * a * A], [1, 0]]],
    ['thighL', 'rot', [[0, 0], [0.18, 22 * w], [0.32, -8 * w], [0.5, 38 * w], [0.8, 28 * w], [1, 0]]], ['thighR', 'rot', [[0, 0], [0.18, 22 * w], [0.32, -8 * w], [0.5, 30 * w], [0.8, 20 * w], [1, 0]]],
    ['shinL', 'rot', [[0, 0], [0.18, -40 * w], [0.5, -55 * w], [0.9, -30 * w], [1, 0]]], ['shinR', 'rot', [[0, 0], [0.18, -40 * w], [0.5, -40 * w], [0.9, -30 * w], [1, 0]]],
    ['uArmL', 'rot', [[0, 0], [0.18, -20 * w], [0.4, 70 * w], [0.75, 55 * w], [1, 0]]], ['uArmR', 'rot', [[0, 0], [0.18, -20 * w], [0.4, 70 * w], [0.75, 55 * w], [1, 0]]],
  ]; } },
  Fall: { name: 'Fall', length: 4, loop: true, cyc: (u, s, k) => { const o: RP = {}; const ph = 2 * Math.PI * u; const w = s.swing * s.strength;
    add(o, 'thighL', { rot: 18 * w + 4 * Math.sin(ph) }); add(o, 'thighR', { rot: 8 * w - 4 * Math.sin(ph) }); add(o, 'uArmL', { rot: 75 * w + 6 * Math.sin(ph) }); add(o, 'uArmR', { rot: 75 * w - 6 * Math.sin(ph) });
    add(o, 'hair', { rot: s.secondary * (k.f || 1) * -14 + 4 * Math.sin(ph) }); add(o, 'cape', { rot: s.secondary * (k.f || 1) * -20 + 5 * Math.sin(ph) }); return o; } },
  Land: { name: 'Land', length: 6, loop: false, table: (s) => { const A = s.strength, os = s.overshoot, w = s.swing * A; return [
    ['root', 'dy', [[0, -2 * A], [0.25, 4 * A], [0.55, -os * 1.5 * A], [1, 0]]], ['thighL', 'rot', [[0, 10 * w], [0.25, 30 * w], [1, 0]]], ['thighR', 'rot', [[0, 10 * w], [0.25, 30 * w], [1, 0]]],
    ['shinL', 'rot', [[0, -10], [0.25, -55 * w], [1, 0]]], ['shinR', 'rot', [[0, -10], [0.25, -55 * w], [1, 0]]], ['torso', 'rot', [[0, 0], [0.25, 12], [1, 0]]],
  ]; } },
  Attack: { name: 'Attack', length: 8, loop: false, table: (s) => { const A = s.strength, a = s.anticipation, os = s.overshoot, w = s.swing * A; return [
    ['uArmR', 'rot', [[0, 0], [0.25, -70 * a * w], [0.42, 95 * w * (1 + os * 0.25)], [0.55, 90 * w], [1, 0]]], ['lArmR', 'rot', [[0, 0], [0.25, 30 * a], [0.42, -10], [1, 0]]],
    ['torso', 'rot', [[0, 0], [0.25, -8 * a * A], [0.42, 10 * A], [1, 0]]], ['root', 'dx', [[0, 0], [0.25, -1 * a * A], [0.42, 2.5 * A], [1, 0]]], ['head', 'rot', [[0, 0], [0.42, 4], [1, 0]]],
  ]; } },
  'Heavy Attack': { name: 'Heavy Attack', length: 12, loop: false, table: (s) => { const A = s.strength, a = s.anticipation, os = s.overshoot, w = s.swing * A; return [
    ['uArmR', 'rot', [[0, 0], [0.4, -140 * a * w], [0.5, -140 * a * w], [0.62, 110 * w * (1 + os * 0.3)], [0.75, 95 * w], [1, 0]]], ['uArmL', 'rot', [[0, 0], [0.4, -90 * a * w], [0.62, 60 * w], [1, 0]]],
    ['torso', 'rot', [[0, 0], [0.4, -14 * a * A], [0.62, 16 * A], [1, 0]]], ['root', 'dy', [[0, 0], [0.4, 2 * A], [0.62, 3 * A], [1, 0]]], ['root', 'dx', [[0, 0], [0.4, -2 * A], [0.62, 4 * A], [1, 0]]],
  ]; } },
  Hurt: { name: 'Hurt', length: 6, loop: false, table: (s) => { const A = s.strength, os = s.overshoot; return [
    ['root', 'dx', [[0, 0], [0.2, -3 * A], [0.5, -(2 - os) * A], [1, 0]]], ['torso', 'rot', [[0, 0], [0.2, -14 * A], [0.5, -(8 - os * 4) * A], [1, 0]]], ['head', 'rot', [[0, 0], [0.2, -10 * A], [1, 0]]],
    ['uArmL', 'rot', [[0, 0], [0.2, 40 * A], [1, 0]]], ['uArmR', 'rot', [[0, 0], [0.2, 40 * A], [1, 0]]],
  ]; } },
  Death: { name: 'Death', length: 10, loop: false, table: (s) => { const A = s.strength, os = s.overshoot; return [
    ['root', 'rot', [[0, 0], [0.2, -8 * A], [0.7, 92 + os * 8], [0.85, 88], [1, 90]]], ['root', 'dy', [[0, 0], [0.2, -2 * A], [0.7, 5], [1, 5]]], ['root', 'dx', [[0, 0], [0.7, -6 * A], [1, -6 * A]]],
    ['uArmL', 'rot', [[0, 0], [0.3, 70], [1, 30]]], ['uArmR', 'rot', [[0, 0], [0.3, 70], [1, 30]]],
  ]; } },
  'Cast Spell': { name: 'Cast Spell', length: 10, loop: false, table: (s) => { const A = s.strength, w = s.swing * A; return [
    ['uArmL', 'rot', [[0, 0], [0.3, 150 * w], [0.7, 150 * w], [1, 0]]], ['uArmR', 'rot', [[0, 0], [0.3, 150 * w], [0.7, 150 * w], [1, 0]]], ['lArmL', 'rot', [[0, 0], [0.3, 20], [1, 0]]], ['lArmR', 'rot', [[0, 0], [0.3, 20], [1, 0]]],
    ['head', 'rot', [[0, 0], [0.3, -6], [0.7, -6], [1, 0]]], ['torso', 'dy', [[0, 0], [0.3, -1 * A], [0.7, -1 * A], [1, 0]]],
    ['hair', 'rot', [[0, 0], [0.35, -10 * s.secondary], [0.7, 8 * s.secondary], [1, 0]]], ['cape', 'rot', [[0, 0], [0.35, -12 * s.secondary], [0.7, 10 * s.secondary], [1, 0]]],
  ]; } },
  Interact: { name: 'Interact', length: 8, loop: false, table: (s) => { const A = s.strength, w = s.swing * A; return [
    ['uArmR', 'rot', [[0, 0], [0.4, 80 * w], [0.65, 80 * w], [1, 0]]], ['lArmR', 'rot', [[0, 0], [0.4, 15], [1, 0]]], ['torso', 'rot', [[0, 0], [0.4, 6 * A], [0.65, 6 * A], [1, 0]]], ['head', 'rot', [[0, 0], [0.4, 5], [1, 0]]],
  ]; } },
  Custom: { name: 'Custom', length: 8, loop: true, cyc: () => ({}) },
};
export const TEMPLATE_NAMES = Object.keys(TEMPLATES);

export function generateTracks(tplName: string, rig: Rig, dir: Dir, s: MotionSettings, length: number): Tracks {
  const tpl = TEMPLATES[tplName] ?? TEMPLATES.Custom; const k = dirK(dir); const tr: Tracks = {};
  const roleBones = new Map<string, string[]>(); for (const b of rig.bones) { const r = roleOf(b.name); if (r) roleBones.set(r, [...(roleBones.get(r) ?? []), b.id]); }
  const table = tpl.table?.(s) ?? []; const frames: number[] = []; const step = Math.max(1, Math.round(s.keyStep));
  for (let f = 0; f < length; f += step) frames.push(f); if (!tpl.loop && frames[frames.length - 1] !== length - 1) frames.push(length - 1);
  const rootDy = table.find((e) => e[0] === 'root' && e[1] === 'dy')?.[2];
  // World-vertical lifts (`wy`) are converted into each bone's local translation, so a leg
  // lift reads as "up" no matter how the parent bone is rotated in this rig.
  const W0 = worldMats(rig.bones); const byId = new Map(rig.bones.map((b) => [b.id, b]));
  const localLift = (id: string, wy: number) => {
    if (!wy) return [0, 0] as [number, number];
    const b = byId.get(id); const pm = b?.parent && W0[b.parent] ? W0[b.parent] : IDM; const ipm = invM(pm);
    return [ipm[2] * wy, ipm[3] * wy] as [number, number];
  };
  for (const f of frames) {
    const u = tpl.loop ? f / length : length > 1 ? f / (length - 1) : 0; const rp: RP = tpl.cyc ? tpl.cyc(u, s, k) : {};
    for (const [role, ch, pts] of table) add(rp, role, { [ch]: curve(u, pts) * (ch === 'dy' ? 1 : ch === 'rot' && role === 'root' ? (k.f || 1) : ch === 'rot' ? (role.match(/[LR]$/) ? k.sg(role) || 0 : (k.f || (role === 'torso' || role === 'head' ? 0.4 : 1))) : (k.f || 1)) });
    if (tpl.table && rootDy) { const lag = curve(Math.max(0, u - 0.12), rootDy) - curve(u, rootDy); add(rp, 'hair', { rot: s.secondary * 2.5 * lag * (k.f || 1) }); add(rp, 'cape', { rot: s.secondary * 4 * lag * (k.f || 1) }); }
    for (const [role, v] of Object.entries(rp)) for (const id of roleBones.get(role) ?? []) {
      const [lx, ly] = localLift(id, v.wy ?? 0);
      setKey(tr, trackKey(id, 'dx'), f, v.dx + lx, s.ease); setKey(tr, trackKey(id, 'dy'), f, v.dy + ly, s.ease); setKey(tr, trackKey(id, 'rot'), f, v.rot * D2R, s.ease);
    }
  }
  return tr;
}
export function newRigClip(tplName: string, rigs: Record<Dir, Rig>, name?: string, s: MotionSettings = defaultSettings()): RigClip {
  const tpl = TEMPLATES[tplName] ?? TEMPLATES.Custom; const tracks = {} as Record<Dir, Tracks>;
  for (const d of DIRS) tracks[d] = generateTracks(tplName, rigs[d], d, s, tpl.length);
  return { id: uid(), name: name ?? tpl.name, template: tplName, fps: tplName === 'Run' ? 12 : 10, length: tpl.length, loop: tpl.loop, tracks, settings: s, effects: [] };
}

// ---------- shared clip rendering + baking ----------
export interface ClipFrameOptions {
  w: number; h: number;
  /** Project-canvas placement. Defaults to the direction's View offset; pass 0 for source-space illustrations. */
  ox?: number; oy?: number; snapDeg?: number;
  /** Optional live-draft override. Pass [] to render only the rig. */
  effects?: readonly ClipEffect[];
}
/** The single rig/effect frame path used by live previews, direction strips, Bake, and parity tests. */
export function renderClipFrame(p: Project, clip: RigClip, dir: Dir, t: number, o: ClipFrameOptions): Img {
  const rig = p.character.rigs[dir], view = p.character.views[dir];
  const { pose, opacity } = evalPose(rig, clip.tracks[dir] ?? {}, t, clip.loop, clip.length);
  const base = renderRig(rig, pose, o.w, o.h, { ox: o.ox ?? view.ox, oy: o.oy ?? view.oy, snap: o.snapDeg ?? 0, opacity, image: view.img });
  return compositeEffectStack({ w: o.w, h: o.h, data: base }, o.effects ?? clip.effects, t / Math.max(1, clip.fps));
}

/**
 * Renders a clip into a new, independent raster animation and layer stack.
 * Repeated Bakes never reuse or reorder earlier layers: previous exports and manual cel/layer edits stay untouched.
 */
export function bakeClip(p: Project, clip: RigClip, dir: Dir, snapDeg = 0): Anim {
  const animId = uid();
  const layer: Layer = { id: uid(), name: `Rig Render · ${clip.name} · ${dir}`, visible: true, locked: false, alphaLock: false, opacity: 1, kind: 'normal', parent: null, rigRender: { clipId: clip.id, dir, animId } };
  p.layers.push(layer);
  for (const a of p.anims) for (const f of a.frames) f.cels[layer.id] = new Uint8ClampedArray(p.w * p.h * 4);
  // Append a fresh base/effect stack in clip order before making frames so every cel exists.
  const effectLayers = (clip.effects ?? []).filter((e) => e.enabled !== false).map((item) => {
    const effectLayer = createEffectLayer(p, item.settings);
    effectLayer.name = `${item.settings.name} · ${dir}`;
    effectLayer.rigEffect = { clipId: clip.id, effectId: item.id, dir, animId };
    return { item, layer: effectLayer };
  });
  const frames = [];
  for (let t = 0; t < clip.length; t++) {
    const f = makeFrame(p, Math.round(1000 / clip.fps));
    f.cels[layer.id] = renderClipFrame(p, clip, dir, t, { w: p.w, h: p.h, snapDeg, effects: [] }).data;
    frames.push(f);
  }
  const anim: Anim = { id: animId, name: `${clip.name}_${dir}`, fps: clip.fps, mode: clip.loop ? 'loop' : 'once', dir, frames, tags: [], source: clip.id };
  // The fresh global order matches the clip stack, so cached editable cels composite exactly like the live renderer.
  for (const { item, layer: effectLayer } of effectLayers) applyEffect(p, anim, effectLayer, item.settings, frames.map((_, i) => i));
  return anim;
}

// ---------- playback timing ----------
/** Returns the frame index to show at elapsed ms (pure, testable). */
export function frameAtTime(durations: number[], ms: number, mode: Anim['mode'], reverse = false): { index: number; finished: boolean } {
  const n = durations.length; if (!n) return { index: 0, finished: true };
  const seq = mode === 'pingpong' && n > 1 ? [...Array(n).keys(), ...[...Array(n - 2).keys()].map((i) => n - 2 - i)] : [...Array(n).keys()]; if (reverse) seq.reverse();
  const dur = seq.map((i) => durations[i]); const total = dur.reduce((a, b) => a + b, 0) || 1;
  if (mode === 'once' && ms >= total) return { index: seq[seq.length - 1], finished: true };
  let t = ms % total; for (let i = 0; i < seq.length; i++) { if (t < dur[i]) return { index: seq[i], finished: false }; t -= dur[i]; }
  return { index: seq[0], finished: false };
}
