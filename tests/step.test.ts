import { describe, expect, it } from 'vitest';
import { buildSampleProject } from '../src/core/sample';
import { DIRS, type Dir } from '../src/core/types';
import { MAX_DEPTH_SHARE, apM, boneTip, depthOfScale, depthScale, newPose, renderRig, worldMats } from '../src/core/rig';

const thighOf = (dir: Dir) => {
  const p = buildSampleProject(); const rig = p.character.rigs[dir];
  const thigh = rig.bones.find((b) => b.name === 'Left Thigh')!; const shin = rig.bones.find((b) => b.parent === thigh.id)!;
  return { p, rig, thigh, shin };
};
const poseWith = (id: string, sx: number) => ({ [id]: { ...newPose(), sx } });

describe('step depth (foreshortening) helpers', () => {
  it('is the identity at zero depth and never collapses a bone', () => {
    expect(depthScale(10, 0)).toBeCloseTo(1, 6);
    expect(depthScale(10, 6)).toBeCloseTo(0.8, 6);          // 3-4-5 triangle: sqrt(1 - 0.36)
    expect(depthScale(10, 10)).toBeGreaterThanOrEqual(Math.sqrt(1 - MAX_DEPTH_SHARE ** 2) - 1e-9);
    expect(depthScale(0.0001, 5)).toBeGreaterThan(0);
    expect(depthScale(10, -6)).toBeCloseTo(depthScale(10, 6), 9); // direction does not matter, only length
  });

  it('round-trips depth <-> scale', () => {
    for (const len of [2, 7.5, 12]) for (const k of [1, 0.9, 0.66, 0.3]) expect(depthScale(len, depthOfScale(len, k))).toBeCloseTo(k, 9);
  });
});

describe('a stepped limb in every view', () => {
  it('shortens the whole chain below the joint and lifts the tip', () => {
    for (const dir of DIRS) {
      const { thigh, shin } = thighOf(dir);
      const rest = worldMats([thigh, shin]);
      const stepped = worldMats([thigh, shin], poseWith(thigh.id, 0.6));
      const hip = apM(rest[thigh.id], 0, 0);
      const restLen = Math.hypot(...(boneTip(rest[shin.id], shin).map((v, i) => v - hip[i]) as [number, number]));
      const stepLen = Math.hypot(...(boneTip(stepped[shin.id], shin).map((v, i) => v - hip[i]) as [number, number]));
      expect(stepLen).toBeLessThan(restLen * 0.9);                  // genuinely shorter, not just rotated
      expect(boneTip(stepped[thigh.id], thigh)[1]).toBeLessThanOrEqual(boneTip(rest[thigh.id], thigh)[1] + 1e-6);
    }
  });

  it('lowers the silhouette of both legs in the front and back views', () => {
    for (const dir of ['front', 'back'] as Dir[]) {
      const { p, rig } = thighOf(dir); const v = p.character.views[dir];
      const step = (pose: Record<string, ReturnType<typeof newPose>>) => {
        for (const b of rig.bones) if (b.name.endsWith('Thigh') || b.name.endsWith('Shin')) pose[b.id] = { ...newPose(), sx: 0.7 };
        return pose;
      };
      const scan = (data: Uint8ClampedArray) => {
        let low = -1, count = 0;
        for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (data[(y * p.w + x) * 4 + 3] > 0) { count++; low = Math.max(low, y); }
        return { low, count };
      };
      const rest = scan(renderRig(rig, {}, p.w, p.h, { ox: v.ox, oy: v.oy }));
      const stepped = scan(renderRig(rig, step({}), p.w, p.h, { ox: v.ox, oy: v.oy }));
      expect(stepped.low).toBeLessThan(rest.low);       // feet rise -> the whole figure is shorter
      expect(stepped.count).toBeLessThan(rest.count);
      expect(stepped.count).toBeGreaterThan(rest.count * 0.8); // shorter, not vanished
    }
  });

  it('is one number for four views: the same share of length in each', () => {
    const shares = DIRS.map((dir) => { const { thigh, shin } = thighOf(dir); const W = worldMats([thigh, shin], poseWith(thigh.id, 0.75)); const hip = apM(W[thigh.id], 0, 0); return Math.hypot(boneTip(W[shin.id], shin)[0] - hip[0], boneTip(W[shin.id], shin)[1] - hip[1]); });
    expect(Math.max(...shares) - Math.min(...shares)).toBeLessThan(0.2);
  });
});
