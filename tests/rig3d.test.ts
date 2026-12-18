import { describe, expect, it } from 'vitest';
import { buildSampleProject } from '../src/core/sample';
import { DIRS, type Dir, type PoseVal } from '../src/core/types';
import { newPose } from '../src/core/rig';
import { evalPose, renderClipFrame } from '../src/core/anim';
import { bridgeFrame, bridgeDirs, buildBridge, guideSkeleton, posedSkeleton, project3D, skeletonSegments3D, solvePoseToDir, solveTracks } from '../src/core/rig3d';
import { newProject } from '../src/core/store';

const RAD = 180 / Math.PI;
const zero = (): Record<string, PoseVal> => ({});
const poseOf = (rig: { bones: { id: string; name: string }[] }, m: Record<string, Partial<PoseVal>>) => {
  const out: Record<string, PoseVal> = {};
  for (const b of rig.bones) { const hit = Object.keys(m).find((k) => b.name === k); if (hit) out[b.id] = { ...newPose(), ...m[hit] }; }
  return out;
};
const solvedBy = (p: ReturnType<typeof buildSampleProject>, to: Dir, solved: Record<string, PoseVal>) =>
  Object.fromEntries(Object.entries(solved).map(([id, pv]) => [p.character.rigs[to].bones.find((b) => b.id === id)!.name, pv]));

describe('3D motion bridge: rest fit', () => {
  it('builds a 3D skeleton from the four sample rigs', () => {
    const p = buildSampleProject(); const br = buildBridge(p);
    expect(br.ok).toBe(true);
    expect(br.refDir).toBe('front'); expect(br.depthDir).toBe('left');
    expect(br.warnings).toEqual([]);
    expect(br.bones.length).toBeGreaterThanOrEqual(10);
    expect(bridgeDirs(p, br)).toEqual([...DIRS]);
    const torso = br.byKey.torso;
    expect(torso.restDir[1]).toBeCloseTo(1, 5);           // points up in world space
    expect(br.byKey.head.joint[1]).toBeGreaterThan(br.byKey.torso.joint[1]);
    expect(br.order.indexOf('torso')).toBeLessThan(br.order.indexOf('head'));
    expect(br.order.indexOf('thighL')).toBeLessThan(br.order.indexOf('shinL'));
  });

  it('needs a facing rig and a side rig, and reports why', () => {
    const p = newProject('empty');
    const br = buildBridge(p);
    expect(br.ok).toBe(false); expect(br.warnings.length).toBe(2);
    const front = buildSampleProject(); front.character.rigs.left = { bones: [], parts: [] }; front.character.rigs.right = { bones: [], parts: [] };
    const half = buildBridge(front);
    expect(half.ok).toBe(false);
    expect(half.warnings.join(' ')).toContain('side view');
    expect(solveTracks(front, half, front.rigClips[0], 'front', 'back')).toEqual({});
  });

  it('maps a rest pose to a rest pose in every direction', () => {
    const p = buildSampleProject(); const br = buildBridge(p);
    for (const from of DIRS) for (const to of DIRS) {
      const solved = solvePoseToDir(p, br, from, zero(), to);
      for (const [name, pv] of Object.entries(solvedBy(p, to, solved))) {
        expect(Math.abs(pv.rot), `${from}->${to} ${name} rot`).toBeLessThan(0.02);
        expect(Math.abs(pv.dx), `${from}->${to} ${name} dx`).toBeLessThan(0.06);
        expect(Math.abs(pv.dy), `${from}->${to} ${name} dy`).toBeLessThan(0.06);
      }
    }
  });
});

describe('3D motion bridge: projection', () => {
  it('turns a side-view leg swing into a lifted leg in the facing view', () => {
    const p = buildSampleProject(); const br = buildBridge(p);
    const left = p.character.rigs.left;
    const pose = poseOf(left, { 'Left Thigh': { rot: -30 / RAD }, 'Left Shin': { rot: 20 / RAD } });
    const sk = posedSkeleton(br, 'left', pose);
    expect(sk.dir.thighL[2]).toBeGreaterThan(0.3);        // the thigh now points forward (depth)
    const front = solvedBy(p, 'front', solvePoseToDir(p, br, 'left', pose, 'front'));
    // A forward swing is invisible as rotation from the front, so it becomes a lift.
    for (const name of ['Left Thigh', 'Left Shin']) expect(Math.abs(front[name].rot), name).toBeLessThan(0.05);
    expect(Math.abs(front['Left Thigh'].dx) + Math.abs(front['Left Thigh'].dy)).toBeGreaterThan(0.4);
    // The same swing is a real rotation when seen from the other side view.
    const other = poseOf(left, { 'Right Thigh': { rot: -30 / RAD } });
    const right = solvedBy(p, 'right', solvePoseToDir(p, br, 'left', other, 'right'));
    expect(Math.abs(right['Right Thigh'].rot)).toBeGreaterThan(0.2);
  });

  it('shortens a limb that points at the camera and keeps it a rotation in the other facing view', () => {
    const p = buildSampleProject(); const br = buildBridge(p);
    const front = p.character.rigs.front;
    const raise = poseOf(front, { 'Left Upper Arm': { rot: -70 / RAD } });
    const side = guideSkeleton(p, br, 'front', raise, 'left').find((g) => g.name === 'Left Upper Arm')!;
    const sideRest = guideSkeleton(p, br, 'front', zero(), 'left').find((g) => g.name === 'Left Upper Arm')!;
    const len = (g: { a: [number, number]; b: [number, number] }) => Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]);
    expect(len(side)).toBeLessThan(len(sideRest) * 0.9);
    // Seen from a side view this arm points at the camera, so its angle is degenerate and stays put.
    const mirrored = solvedBy(p, 'right', solvePoseToDir(p, br, 'front', raise, 'right'));
    expect(Math.abs(mirrored['Right Upper Arm'].rot)).toBeLessThan(0.2);
    const back = solvedBy(p, 'back', solvePoseToDir(p, br, 'front', raise, 'back'));
    expect(back['Left Upper Arm'].rot).toBeGreaterThan(0.2);  // the raised arm appears on the other side from behind
  });

  it('keeps tracks finite, in range and editable for every direction pair', () => {
    const p = buildSampleProject(); const br = buildBridge(p); const clip = p.rigClips[1];
    for (const from of DIRS) for (const to of DIRS) {
      if (from === to) continue;
      const tr = solveTracks(p, br, clip, from, to);
      expect(Object.keys(tr).length).toBeGreaterThan(0);
      for (const [key, keys] of Object.entries(tr)) {
        expect(keys.length, key).toBeGreaterThan(0);
        expect(keys[0].t).toBe(0); expect(keys[keys.length - 1].t).toBe(clip.length - 1);
        for (const k of keys) { expect(Number.isFinite(k.v)).toBe(true); if (key.endsWith('.rot')) expect(Math.abs(k.v)).toBeLessThanOrEqual(Math.PI); }
      }
      expect(solveTracks(p, br, clip, from, to)).toEqual(tr);  // deterministic
    }
  });

  it('the solved facing clip actually renders differently from the rest pose', () => {
    const p = buildSampleProject(); const br = buildBridge(p); const clip = p.rigClips[1];
    const rig = p.character.rigs.front;
    const rest = renderClipFrame(p, { ...clip, tracks: { ...clip.tracks, front: {} } }, 'front', 2, { w: p.w, h: p.h });
    const solved = solveTracks(p, br, clip, 'left', 'front');
    const anim = renderClipFrame(p, { ...clip, tracks: { ...clip.tracks, front: solved } }, 'front', 2, { w: p.w, h: p.h });
    let diff = 0; for (let i = 3; i < rest.data.length; i += 4) if (rest.data[i] !== anim.data[i]) diff++;
    expect(diff).toBeGreaterThan(10);
    const { pose } = evalPose(rig, solved, 2, true, clip.length);
    expect(Object.keys(pose).length).toBe(rig.bones.length);
  });
});

describe('3D pose viewer', () => {
  it('projects the skeleton into a camera and is stable', () => {
    const p = buildSampleProject(); const br = buildBridge(p);
    const sk = posedSkeleton(br, 'front', zero());
    const segs = skeletonSegments3D(br, sk, 'front');
    expect(segs.length).toBe(br.order.length);
    const frame = bridgeFrame(br);
    for (const seg of segs) for (const q of [seg.a, seg.b]) for (const v of q) expect(Number.isFinite(v)).toBe(true);
    const a = project3D([segs[0].a], { yaw: 0.7, pitch: 0.2, zoom: 1 }, 120, 120, frame);
    const b = project3D([segs[0].a], { yaw: 0.7 + Math.PI * 2, pitch: 0.2, zoom: 1 }, 120, 120, frame);
    expect(a.pts[0][0]).toBeCloseTo(b.pts[0][0], 6); expect(a.pts[0][1]).toBeCloseTo(b.pts[0][1], 6);
    for (const v of [...a.pts[0], ...a.depth]) expect(Number.isFinite(v)).toBe(true);
  });
});
