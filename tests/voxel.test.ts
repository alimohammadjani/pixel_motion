import { describe, expect, it } from 'vitest';
import { defaultCam, renderMesh, renderVoxels, type Mesh, type VoxelModel } from '../src/core/voxel';

const packed = (r: number, g: number, b: number) => (((r << 24) | (g << 16) | (b << 8) | 255) >>> 0);
function cube(n = 5): VoxelModel {
  const color = packed(180, 130, 80);
  const col = () => color;
  return { w: n, h: n, d: n, solid: new Uint8Array(n * n * n).fill(1), cols: { front: col, back: col, left: col, right: col } };
}
function expectContiguous(img: { w: number; h: number; data: Uint8ClampedArray }) {
  const alpha = (x: number, y: number) => img.data[(y * img.w + x) * 4 + 3];
  for (let y = 0; y < img.h; y++) {
    const row = Array.from({ length: img.w }, (_, x) => alpha(x, y) !== 0);
    const first = row.indexOf(true), last = row.lastIndexOf(true);
    if (first >= 0) for (let x = first; x <= last; x++) expect(row[x], `horizontal hole at ${x},${y}`).toBe(true);
  }
  for (let x = 0; x < img.w; x++) {
    const col = Array.from({ length: img.h }, (_, y) => alpha(x, y) !== 0);
    const first = col.indexOf(true), last = col.lastIndexOf(true);
    if (first >= 0) for (let y = first; y <= last; y++) expect(col[y], `vertical hole at ${x},${y}`).toBe(true);
  }
}

describe('clean voxel rendering', () => {
  it('has no internal holes, speckles or depth mismatches at oblique angles', () => {
    const model = cube();
    for (const cam of [
      { ...defaultCam(), yaw: 0.63, pitch: 0.27, flat: true },
      { ...defaultCam(), yaw: -0.82, pitch: -0.21, ortho: false, flat: true },
      { ...defaultCam(), yaw: Math.PI / 4, pitch: 0.35, zoom: 1.35, flat: true },
    ]) {
      const first = renderVoxels(model, cam, 72, 72), second = renderVoxels(model, cam, 72, 72);
      expect(Array.from(first.img.data)).toEqual(Array.from(second.img.data));
      expectContiguous(first.img);
      const colors = new Set<number>();
      for (let i = 0; i < first.depth.length; i++) {
        const opaque = first.img.data[i * 4 + 3] !== 0;
        expect(first.depth[i] < 1e8).toBe(opaque);
        if (opaque) colors.add((first.img.data[i * 4] << 16) | (first.img.data[i * 4 + 1] << 8) | first.img.data[i * 4 + 2]);
      }
      expect(colors.size).toBe(1); // unlit mode must not introduce random face colours
    }
  });

  it('uses the correct silhouette colour from each camera direction', () => {
    const model = cube(3);
    model.cols.front = () => packed(255, 0, 0); model.cols.back = () => packed(0, 255, 0);
    model.cols.left = () => packed(0, 0, 255); model.cols.right = () => packed(255, 255, 0);
    const center = (yaw: number) => {
      const r = renderVoxels(model, { ...defaultCam(), yaw, pitch: 0, flat: true }, 33, 33);
      const i = (16 * 33 + 16) * 4; return [r.img.data[i], r.img.data[i + 1], r.img.data[i + 2]];
    };
    expect(center(0)).toEqual([255, 0, 0]);
    expect(center(Math.PI)).toEqual([0, 255, 0]);
    expect(center(Math.PI / 2)).toEqual([0, 0, 255]);
    expect(center(-Math.PI / 2)).toEqual([255, 255, 0]);
  });
});

describe('clean imported-mesh rendering', () => {
  const triangle = (): Mesh => ({ name: 'triangle', pos: new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0]), idx: new Uint32Array([0, 1, 2]) });

  it('is double-sided without winding-dependent dark patches', () => {
    const a = triangle(), b = triangle(); b.idx = new Uint32Array([0, 2, 1]);
    const cam = { ...defaultCam(), pitch: 0, ortho: false };
    const ra = renderMesh(a, cam, 64, 64), rb = renderMesh(b, cam, 64, 64);
    expect(ra.img.data.some((v, i) => i % 4 === 3 && v === 255)).toBe(true);
    expect(Array.from(rb.img.data)).toEqual(Array.from(ra.img.data));
  });

  it('covers shared triangle edges without cracks', () => {
    const mesh: Mesh = { name: 'quad', pos: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), idx: new Uint32Array([0, 1, 2, 0, 2, 3]) };
    const r = renderMesh(mesh, { ...defaultCam(), pitch: 0, flat: true }, 64, 64);
    expectContiguous(r.img);
  });

  it('matches ray/plane depth in perspective instead of linear screen-depth interpolation', () => {
    const mesh: Mesh = { name: 'tilted', pos: new Float32Array([-2, -2, -1, 2, -2, 1, -2, 2, 1]), idx: new Uint32Array([0, 1, 2]) };
    const size = 64, ext = 4, dist = ext * 2.5, scale = size / (ext * 1.15);
    const r = renderMesh(mesh, { ...defaultCam(), yaw: 0, pitch: 0, ortho: false, flat: true }, size, size);
    const a = [-2, -2, -1], normal = [-8, -8, 16];
    let checked = 0;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const di = y * size + x; if (!r.img.data[di * 4 + 3]) continue;
      const sx = (x + 0.5 - size / 2) / scale, sy = (size / 2 - y - 0.5) / scale;
      const len = Math.hypot(sx, sy, dist), d = [sx / len, sy / len, dist / len], o = [0, 0, -dist];
      const numerator = normal[0] * (a[0] - o[0]) + normal[1] * (a[1] - o[1]) + normal[2] * (a[2] - o[2]);
      const denominator = normal[0] * d[0] + normal[1] * d[1] + normal[2] * d[2];
      const t = numerator / denominator, expectedZ = o[2] + d[2] * t;
      expect(r.depth[di], `depth at ${x},${y}`).toBeCloseTo(expectedZ, 4); checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });
});
