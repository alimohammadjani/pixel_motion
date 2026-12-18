// Image-based rigging: build a suggested skeleton and bind pixels directly to
// bones. No Part objects are created; the source View image remains unchanged.
import { opaqueBBox } from './pixels';
import { addBoneWorld, apM, boneTip, worldMats } from './rig';
import type { Bone, Dir, ImageBinding, Img, Rig, View } from './types';

type Pt = { x: number; y: number };
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const avg = (a?: number, b?: number, fallback = 0) => a !== undefined && b !== undefined ? (a + b) / 2 : a ?? b ?? fallback;

/** Builds an editable humanoid suggestion from markers, or estimated proportions. */
export function buildImageSkeleton(rig: Rig, view: View, dir: Dir): Bone[] {
  const img = view.img; if (!img) throw new Error('Load an image before creating an image rig.');
  const bb = opaqueBBox(img.data, img.w, img.h) ?? { x: 0, y: 0, w: img.w, h: img.h };
  const mk = view.markers ?? {}, W = Math.max(1, bb.w), H = Math.max(1, bb.h);
  const cx = view.centerX ?? mk.body?.x ?? bb.x + bb.w / 2, top = bb.y, bottom = bb.y + bb.h - 1;
  const shoulderY = avg(mk.shoulderL?.y, mk.shoulderR?.y, top + H * 0.32);
  const handY = avg(mk.handL?.y, mk.handR?.y, top + H * 0.58);
  const hipY = avg(mk.hipL?.y, mk.hipR?.y, top + H * 0.62);
  const footY = avg(mk.footL?.y, mk.footR?.y, bottom);
  const primary = dir === 'left' ? 'L' : dir === 'right' ? 'R' : null;
  const point = (kind: 'shoulder' | 'hand' | 'hip' | 'foot', side: 'L' | 'R'): Pt => {
    const marked = mk[`${kind}${side}`]; if (marked) return { ...marked };
    const sign = (side === 'L' ? 1 : -1) * (dir === 'back' ? -1 : 1);
    if (primary) {
      const offset = side === primary ? 0 : (side === 'L' ? -1 : 1) * Math.max(1, W * 0.08);
      if (kind === 'shoulder') return { x: cx + offset, y: shoulderY };
      if (kind === 'hand') return { x: cx + offset * 1.5, y: handY };
      if (kind === 'hip') return { x: cx + offset * 0.5, y: hipY };
      const stride = side === primary ? (dir === 'left' ? -1 : 1) * W * 0.12 : 0;
      return { x: cx + offset + stride, y: footY };
    }
    if (kind === 'shoulder') return { x: cx + sign * W * 0.28, y: shoulderY };
    if (kind === 'hand') return { x: cx + sign * W * 0.3, y: handY };
    if (kind === 'hip') return { x: cx + sign * W * 0.1, y: hipY };
    return { x: cx + sign * W * 0.1, y: footY };
  };
  const shoulders = { L: point('shoulder', 'L'), R: point('shoulder', 'R') };
  const hips = { L: point('hip', 'L'), R: point('hip', 'R') };
  const neck = { x: avg(shoulders.L.x, shoulders.R.x, cx), y: shoulderY };
  const hipCenter = { x: avg(hips.L.x, hips.R.x, cx), y: hipY };
  const head = mk.head ? { ...mk.head } : { x: cx, y: top + H * 0.18 };

  rig.bones = [];
  const root = addBoneWorld(rig, 'Root', hipCenter.x, hipCenter.y, hipCenter.x, hipCenter.y - Math.max(2, H * 0.05), null);
  const torso = addBoneWorld(rig, 'Torso', hipCenter.x, hipCenter.y, neck.x, neck.y, root.id);
  addBoneWorld(rig, 'Head', neck.x, neck.y, head.x, head.y, torso.id);
  for (const side of ['L', 'R'] as const) {
    const sideName = side === 'L' ? 'Left' : 'Right';
    const shoulder = shoulders[side], hand = point('hand', side), elbow = mid(shoulder, hand);
    const upper = addBoneWorld(rig, `${sideName} Upper Arm`, shoulder.x, shoulder.y, elbow.x, elbow.y, torso.id);
    addBoneWorld(rig, `${sideName} Lower Arm`, elbow.x, elbow.y, hand.x, hand.y, upper.id);
    const hip = hips[side], foot = point('foot', side), knee = mid(hip, foot);
    const thigh = addBoneWorld(rig, `${sideName} Thigh`, hip.x, hip.y, knee.x, knee.y, root.id);
    addBoneWorld(rig, `${sideName} Shin`, knee.x, knee.y, foot.x, foot.y, thigh.id);
  }
  return rig.bones;
}

function segmentDistance(px: number, py: number, a: Pt, b: Pt): number {
  const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((px - a.x) * vx + (py - a.y) * vy) / l2));
  const dx = px - (a.x + vx * t), dy = py - (a.y + vy * t); return dx * dx + dy * dy;
}

/** Binds source pixels directly to existing bones, replacing any previous bind. */
export function bindImageToRig(rig: Rig, img: Img, options: { mode?: 'regions' | 'rigid'; boneId?: string } = {}): ImageBinding {
  if (!rig.bones.length) throw new Error('Create or generate bones before binding the image.');
  const mode = options.mode ?? 'regions';
  if (mode === 'rigid') {
    const bone = rig.bones.find((b) => b.id === options.boneId) ?? rig.bones.find((b) => /^root|pelvis|hips?$/i.test(b.name)) ?? rig.bones[0];
    const labels = new Uint8Array(img.w * img.h); labels.fill(1);
    const binding: ImageBinding = { width: img.w, height: img.h, mode, bones: [bone.id], labels, pixels: img.data.slice() };
    rig.imageBinding = binding; rig.source = 'image'; return binding;
  }

  const W = worldMats(rig.bones);
  let candidates = rig.bones.filter((b) => !/root|pelvis|hips?$/i.test(b.name));
  if (!candidates.length) candidates = [...rig.bones];
  candidates = candidates.slice(0, 255);
  const segments = candidates.map((b) => {
    const M = W[b.id], j = apM(M, 0, 0), t = boneTip(M, b);
    return { a: { x: j[0], y: j[1] }, b: { x: t[0], y: t[1] }, bias: /head|hair/i.test(b.name) ? 0.82 : 1 };
  });
  const assigned = new Uint16Array(img.w * img.h), counts = new Uint32Array(candidates.length);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const i = y * img.w + x; if (!img.data[i * 4 + 3]) continue;
    let best = 0, scoreBest = Infinity; const px = x + 0.5, py = y + 0.5;
    for (let k = 0; k < segments.length; k++) {
      const s = segments[k], score = segmentDistance(px, py, s.a, s.b) * s.bias;
      if (score < scoreBest) { scoreBest = score; best = k; }
    }
    assigned[i] = best + 1; counts[best]++;
  }
  const remap = new Uint8Array(candidates.length + 1), bones: string[] = [];
  for (let k = 0; k < candidates.length; k++) if (counts[k]) { bones.push(candidates[k].id); remap[k + 1] = bones.length; }
  if (!bones.length) throw new Error('The image has no opaque pixels to bind.');
  const labels = new Uint8Array(assigned.length); for (let i = 0; i < assigned.length; i++) labels[i] = remap[assigned[i]];
  const binding: ImageBinding = { width: img.w, height: img.h, mode, bones, labels, pixels: img.data.slice() };
  rig.imageBinding = binding; rig.source = 'image'; return binding;
}

export function autoImageRig(rig: Rig, view: View, dir: Dir): ImageBinding {
  if (!view.img) throw new Error('Load an image before creating an image rig.');
  if (!opaqueBBox(view.img.data, view.img.w, view.img.h)) throw new Error('The image has no opaque pixels to bind.');
  buildImageSkeleton(rig, view, dir);
  return bindImageToRig(rig, view.img, { mode: 'regions' });
}

/** Object workflow: one centre-pivot bone and every source pixel rigidly bound to it. */
export function autoRigidImageRig(rig: Rig, view: View, name = 'Root'): ImageBinding {
  const img = view.img; if (!img) throw new Error('Load an image before creating an image rig.');
  const bb = opaqueBBox(img.data, img.w, img.h); if (!bb) throw new Error('The image has no opaque pixels to bind.');
  rig.bones = [];
  const cx = view.centerX ?? bb.x + bb.w / 2, cy = bb.y + bb.h / 2;
  addBoneWorld(rig, name, cx, cy, cx, cy - Math.max(2, bb.h * 0.25), null);
  return bindImageToRig(rig, img, { mode: 'rigid', boneId: rig.bones[0].id });
}

export function boundPixelCount(binding: ImageBinding | null | undefined, boneId: string): number {
  if (!binding) return 0; const index = binding.bones.indexOf(boneId); if (index < 0) return 0;
  let n = 0; for (let i = 0; i < binding.labels.length; i++) if (binding.labels[i] === index + 1 && (!binding.pixels || binding.pixels[i * 4 + 3] > 0)) n++; return n;
}
