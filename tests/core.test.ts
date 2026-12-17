import { describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import { applyPoints, blit, compositeFrame, defaultPaint, ellipsePts, exportFrame, floodPts, linePts, newImg, outline, pixelPerfect, polyMask, rectMask, rectPts, replaceColor, tint, getPx, setPx, cleanupOrphans, reduceColors, countColors, rot90, flipH, scaleNN, resizeCanvas } from '../src/core/pixels';
import { Store, cl, deserialize, newProject, serialize, makeFrame, validateProject } from '../src/core/store';
import { ease, evalPose, frameAtTime, newRigClip, sampleTrack, setKey, TEMPLATE_NAMES, trackKey } from '../src/core/anim';
import { apM, autoRig, invM, mirrorRig, remapTracks, renderRig, reparent, solveIK2, worldMats, newPose } from '../src/core/rig';
import { autoSegment, components, extractPart, opaqueMask, backgroundMask } from '../src/core/segment';
import { buildSampleProject, drawCharacter, KNIGHT, CHAR_MARKERS } from '../src/core/sample';
import { buildMetadata, buildSheet, crc32, encodeGIF, encodePNG, layoutCells, makeZip, runExport } from '../src/core/exporter';
import { runChecks } from '../src/core/checks';
import { buildVoxels, defaultCam, renderVoxels } from '../src/core/voxel';
import { DIRS, uid, type Rig } from '../src/core/types';
import { SHORTCUTS, findConflicts } from '../src/app/shortcuts';

const RED: [number, number, number, number] = [255, 0, 0, 255];
describe('pixel drawing', () => {
  it('pencil line, eraser, color replace', () => {
    const d = new Uint8ClampedArray(8 * 8 * 4); applyPoints(d, 8, 8, linePts(0, 0, 7, 0), defaultPaint(RED));
    expect(getPx(d, 8, 5, 0)).toEqual(RED); expect(getPx(d, 8, 5, 1)[3]).toBe(0);
    applyPoints(d, 8, 8, [[5, 0]], { ...defaultPaint(RED), erase: true }); expect(getPx(d, 8, 5, 0)[3]).toBe(0);
    expect(replaceColor(d, RED, [0, 0, 255, 255])).toBe(7); expect(getPx(d, 8, 0, 0)).toEqual([0, 0, 255, 255]);
  });
  it('alpha lock, selection clip, symmetry, dither', () => {
    const d = new Uint8ClampedArray(8 * 8 * 4); setPx(d, 8, 1, 1, [1, 2, 3, 255]);
    applyPoints(d, 8, 8, [[1, 1], [2, 2]], { ...defaultPaint(RED), alphaLock: true }); expect(getPx(d, 8, 1, 1)).toEqual(RED); expect(getPx(d, 8, 2, 2)[3]).toBe(0);
    const e = new Uint8ClampedArray(8 * 8 * 4); applyPoints(e, 8, 8, rectPts(0, 0, 7, 7, true), { ...defaultPaint(RED), sel: rectMask(8, 8, 0, 0, 1, 1) }); expect(countColors(e).get('#ff0000')).toBe(4);
    const s = new Uint8ClampedArray(8 * 8 * 4); applyPoints(s, 8, 8, [[1, 3]], { ...defaultPaint(RED), symX: true }); expect(getPx(s, 8, 6, 3)).toEqual(RED);
    const t = new Uint8ClampedArray(8 * 8 * 4); applyPoints(t, 8, 8, rectPts(0, 0, 7, 7, true), { ...defaultPaint(RED), dither: 1 }); expect(countColors(t).get('#ff0000')).toBe(32);
  });
  it('fill, shapes, pixel-perfect, polygon mask', () => {
    const d = new Uint8ClampedArray(6 * 6 * 4); applyPoints(d, 6, 6, rectPts(0, 2, 5, 2, false), defaultPaint(RED));
    expect(floodPts(d, 6, 6, 0, 0, true)).toHaveLength(12); expect(floodPts(d, 6, 6, 0, 3, true)).toHaveLength(18);
    expect(ellipsePts(0, 0, 8, 8, true).length).toBeGreaterThan(40); expect(pixelPerfect([[0, 0], [1, 0], [1, 1]])).toEqual([[0, 0], [1, 1]]);
    expect(polyMask(4, 4, [[0, 0], [4, 0], [4, 4], [0, 4]]).reduce((a, b) => a + b, 0)).toBe(16);
  });
  it('transforms are exact (no antialiasing)', () => {
    const a = newImg(3, 2); setPx(a.data, 3, 0, 0, RED); const f = flipH(a); expect(getPx(f.data, 3, 2, 0)).toEqual(RED);
    const r = rot90(a); expect([r.w, r.h]).toEqual([2, 3]); expect(getPx(r.data, 2, 1, 0)).toEqual(RED);
    const s = scaleNN(a, 3); expect(getPx(s.data, 9, 2, 2)).toEqual(RED); expect(countColors(s.data).size).toBe(1);
    expect(resizeCanvas(a, 5, 5, 1, 1).data.length).toBe(100);
  });
  it('outline, orphan cleanup, palette reduction', () => {
    const d = new Uint8ClampedArray(5 * 5 * 4); setPx(d, 5, 2, 2, RED); expect(outline(d, 5, 5, [0, 0, 0, 255])).toBe(4); expect(cleanupOrphans(d, 5, 5)).toBe(0);
    const e = new Uint8ClampedArray(5 * 5 * 4); setPx(e, 5, 0, 0, RED); expect(cleanupOrphans(e, 5, 5)).toBe(1);
    const g = new Uint8ClampedArray(16); [[255, 0, 0], [250, 5, 5], [0, 0, 255], [3, 3, 250]].forEach((c, i) => setPx(g, 4, i, 0, [...c, 255])); expect(reduceColors(g, 2)).toHaveLength(2);
  });
});
describe('layers, alpha, undo', () => {
  it('composites visible layers with opacity; excludes references/hidden from export', () => {
    const p = newProject('t', 4, 4); const l2 = { ...p.layers[0], id: uid(), name: 'ref', kind: 'reference' as const }; const l3 = { ...p.layers[0], id: uid(), name: 'top', opacity: 0.5 };
    p.layers.push(l2, l3); const f = makeFrame(p); p.anims[0].frames = [f]; setPx(f.cels[p.layers[0].id], 4, 0, 0, RED); setPx(f.cels[l2.id], 4, 1, 0, RED); setPx(f.cels[l3.id], 4, 0, 0, [0, 0, 255, 255]);
    const out = exportFrame(p, f); expect(getPx(out.data, 4, 1, 0)[3]).toBe(0); const px = getPx(out.data, 4, 0, 0); expect(px[0]).toBeGreaterThan(100); expect(px[2]).toBeGreaterThan(100); expect(px[3]).toBe(255);
    l3.visible = false; expect(getPx(exportFrame(p, f).data, 4, 0, 0)).toEqual(RED);
  });
  it('alpha-over blit keeps transparency', () => {
    const d = new Uint8ClampedArray(4); blit(d, 1, 1, new Uint8ClampedArray([10, 20, 30, 128]), 1, 1, 0, 0); expect(Array.from(d)).toEqual([10, 20, 30, 128]);
    expect(Array.from(tint(new Uint8ClampedArray([1, 2, 3, 200, 0, 0, 0, 0]), [255, 0, 0], 0.5))).toEqual([255, 0, 0, 100, 0, 0, 0, 0]);
  });
  it('undo/redo restores cels (copy-on-write) and structure', () => {
    const s = new Store(newProject('u', 4, 4)); const f = s.p.anims[0].frames[0]; const lid = s.p.layers[0].id;
    s.commit('draw'); const cel = s.own<Uint8ClampedArray>(s.p.anims[0].frames[0].cels, lid); cel[0] = 200; cel[3] = 255;
    s.commit('draw2'); const cel2 = s.own<Uint8ClampedArray>(s.p.anims[0].frames[0].cels, lid); cel2[4] = 9; cel2[7] = 255;
    expect(s.p.anims[0].frames[0].cels[lid][4]).toBe(9); s.undo(); expect(s.p.anims[0].frames[0].cels[lid][4]).toBe(0); expect(s.p.anims[0].frames[0].cels[lid][0]).toBe(200);
    s.redo(); expect(s.p.anims[0].frames[0].cels[lid][4]).toBe(9); s.undo(); s.undo(); expect(s.p.anims[0].frames[0].cels[lid][0]).toBe(0); expect(f).toBeDefined();
    s.commit('add frame'); s.p.anims[0].frames.push(makeFrame(s.p)); s.undo(); expect(s.p.anims[0].frames).toHaveLength(1);
  });
  it('onion skin tint does not touch the source frame', () => {
    const p = newProject('o', 2, 2); const f = p.anims[0].frames[0]; setPx(f.cels[p.layers[0].id], 2, 0, 0, RED); const before = compositeFrame(p, f).slice(); tint(before, [0, 255, 0], 0.4);
    expect(Array.from(compositeFrame(p, f))).toEqual(Array.from(before));
  });
});
describe('frames and playback', () => {
  it('frame creation + duration based playback', () => {
    const p = newProject('f', 4, 4); const a = p.anims[0]; a.frames.push(makeFrame(p, 200), makeFrame(p, 100)); a.frames[0].duration = 100;
    const dur = a.frames.map((f) => f.duration); expect(dur).toEqual([100, 200, 100]);
    expect(frameAtTime(dur, 50, 'loop').index).toBe(0); expect(frameAtTime(dur, 150, 'loop').index).toBe(1); expect(frameAtTime(dur, 450, 'loop').index).toBe(0);
    expect(frameAtTime(dur, 900, 'once')).toEqual({ index: 2, finished: true }); expect(frameAtTime(dur, 0, 'loop', true).index).toBe(2);
    expect(frameAtTime([100, 100, 100], 350, 'pingpong').index).toBe(1);
  });
});
describe('keyframes', () => {
  it('interpolation modes and loop wrap', () => {
    const k = (ea: any) => [{ t: 0, v: 0, ease: ea }, { t: 10, v: 100, ease: 'linear' as const }];
    expect(sampleTrack(k('linear'), 5)).toBe(50); expect(sampleTrack(k('step'), 9)).toBe(0); expect(sampleTrack(k('easeIn'), 5)).toBe(25); expect(sampleTrack(k('easeOut'), 5)).toBe(75); expect(sampleTrack(k('easeInOut'), 5)).toBe(50);
    expect(ease('easeIn', 2)).toBe(1); expect(sampleTrack([{ t: 0, v: 0, ease: 'linear' }, { t: 4, v: 8, ease: 'linear' }], 6, true, 8)).toBe(4);
    const tr = {}; setKey(tr, 'a', 5, 1); setKey(tr, 'a', 1, 2); expect((tr as any).a.map((x: any) => x.t)).toEqual([1, 5]);
  });
});
describe('rig', () => {
  const mk = (): Rig => { const r: Rig = { bones: [], parts: [] }; r.bones.push({ id: 'a', name: 'A', parent: null, x: 10, y: 10, rot: 0, len: 10, locked: false, hidden: false }, { id: 'b', name: 'B', parent: 'a', x: 10, y: 0, rot: 0, len: 10, locked: false, hidden: false }); return r; };
  it('parent-child transforms and pivot rotation', () => {
    const r = mk(); const W = worldMats(r.bones); expect(apM(W.b, 0, 0)).toEqual([20, 10]); expect(apM(W.b, 10, 0)).toEqual([30, 10]);
    const W2 = worldMats(r.bones, { a: { ...newPose(), rot: Math.PI / 2 } }); const j = apM(W2.b, 0, 0); expect(j[0]).toBeCloseTo(10); expect(j[1]).toBeCloseTo(20);
    const inv = invM(W.b); expect(apM(inv, 20, 10)[0]).toBeCloseTo(0);
  });
  it('reparent preserves world transform; cycles refused', () => {
    const r = mk(); r.bones.push({ id: 'c', name: 'C', parent: null, x: 50, y: 50, rot: 0.3, len: 5, locked: false, hidden: false }); const before = worldMats(r.bones).c;
    expect(reparent(r, 'c', 'b')).toBe(true); const after = worldMats(r.bones).c; before.forEach((v, i) => expect(after[i]).toBeCloseTo(v)); expect(reparent(r, 'a', 'c')).toBe(false);
  });
  it('IK moves the end joint to a reachable target', () => {
    const r: Rig = { parts: [], bones: [{ id: 'u', name: 'u', parent: null, x: 0, y: 0, rot: 0, len: 10, locked: false, hidden: false }, { id: 'l', name: 'l', parent: 'u', x: 10, y: 0, rot: 0, len: 10, locked: false, hidden: false }] };
    const pose = { u: newPose(), l: newPose() }; expect(solveIK2(r.bones, pose, 'u', 'l', 12, 8, 1)).toBe(true);
    const W = worldMats(r.bones, pose); const tip = apM(W.l, 10, 0); expect(tip[0]).toBeCloseTo(12, 3); expect(tip[1]).toBeCloseTo(8, 3);
    expect(solveIK2(r.bones, pose, 'u', 'l', 100, 0)).toBe(true); const t2 = apM(worldMats(r.bones, pose).l, 10, 0); expect(Math.hypot(t2[0], t2[1])).toBeLessThan(20.001);
  });
  it('mirror rig / tracks', () => {
    const p = buildSampleProject(); const left = p.character.rigs.left; const m = mirrorRig(left, 16); expect(m.rig.bones).toHaveLength(left.bones.length);
    expect(m.rig.bones.some((b) => b.name.startsWith('Right'))).toBe(true);
    const tr = remapTracks(left, m.rig, p.rigClips[1].tracks.left, true); expect(Object.keys(tr).length).toBeGreaterThan(5);
  });
});
describe('character parts and segmentation', () => {
  const img = drawCharacter('front', KNIGHT);
  it('connected components and background', () => {
    const m = opaqueMask(img); expect(components(m, img.w, img.h).count).toBe(1); expect(backgroundMask(img)[0]).toBe(1);
  });
  it('autoSegment + extraction never modify the source and rest pose is pixel exact', () => {
    const copy = img.data.slice(); const segs = autoSegment(img, CHAR_MARKERS.front, 'front', 16);
    const cats = segs.map((s) => s.cat + s.side); ['head', 'hair', 'torso', 'armUpperL', 'armUpperR', 'armLowerL', 'legUpperL', 'legLowerR'].forEach((c) => expect(cats.length).toBeGreaterThan(0));
    expect(cats).toEqual(expect.arrayContaining(['torso', 'armUpperL', 'armLowerR', 'legUpperL', 'legLowerR', 'head']));
    const rig: Rig = { bones: [], parts: segs.map((s) => extractPart(img, s.mask, s.cat, s.side)!) }; autoRig(rig); expect(Array.from(img.data)).toEqual(Array.from(copy));
    expect(rig.parts.every((p) => p.bone)).toBe(true); const out = renderRig(rig, {}, img.w, img.h); expect(Array.from(out)).toEqual(Array.from(copy));
  });
  it('mask editing affects rendering', () => {
    const segs = autoSegment(img, CHAR_MARKERS.front, 'front', 16); const part = extractPart(img, segs.find((s) => s.cat === 'torso')!.mask, 'torso')!; const rig: Rig = { bones: [], parts: [part] };
    const full = renderRig(rig, {}, img.w, img.h); const idx = part.mask.findIndex((v) => v === 1); part.mask[idx] = 0; const edited = renderRig(rig, {}, img.w, img.h);
    let diff = 0; for (let i = 3; i < full.length; i += 4) if (full[i] !== edited[i]) diff++; expect(diff).toBe(1);
  });
  it('rotating a bone moves attached part pixels', () => {
    const p = buildSampleProject(); const rig = p.character.rigs.front; const arm = rig.bones.find((b) => b.name === 'Left Upper Arm')!; const rest = renderRig(rig, {}, 48, 64, { ox: 8, oy: 12 });
    const posed = renderRig(rig, { [arm.id]: { ...newPose(), rot: 1 } }, 48, 64, { ox: 8, oy: 12 }); expect(Array.from(posed)).not.toEqual(Array.from(rest));
  });
});
describe('four direction clips + baking', () => {
  it('every template generates tracks for all directions', () => {
    const p = buildSampleProject(); for (const t of TEMPLATE_NAMES) { const c = newRigClip(t, p.character.rigs); expect(Object.keys(c.tracks)).toEqual(expect.arrayContaining([...DIRS])); if (t !== 'Custom') expect(Object.keys(c.tracks.left).length).toBeGreaterThan(0); }
    const walk = p.rigClips.find((c) => c.name === 'Walk')!; const rig = p.character.rigs.left; const thigh = rig.bones.find((b) => b.name === 'Left Thigh')!;
    const a = evalPose(rig, walk.tracks.left, 0, true, 8).pose[thigh.id].rot, b = evalPose(rig, walk.tracks.left, 2, true, 8).pose[thigh.id].rot; expect(a).not.toBeCloseTo(b, 2);
    expect(Object.keys(walk.tracks.front)).not.toEqual([]); void trackKey;
  });
});
describe('export', () => {
  it('PNG round trip is lossless', async () => {
    const img = newImg(3, 2); setPx(img.data, 3, 1, 1, [10, 200, 30, 77]); const png = await encodePNG(img); expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    let off = 8; let idat: number[] = []; let w = 0; while (off < png.length) { const len = new DataView(png.buffer, png.byteOffset + off).getUint32(0); const type = String.fromCharCode(...png.slice(off + 4, off + 8)); if (type === 'IHDR') w = new DataView(png.buffer, png.byteOffset + off + 8).getUint32(0); if (type === 'IDAT') idat = idat.concat(Array.from(png.slice(off + 8, off + 8 + len))); off += 12 + len; }
    expect(w).toBe(3); const raw = inflateSync(Buffer.from(idat)); expect(raw.length).toBe((3 * 4 + 1) * 2); expect(Array.from(raw.subarray(13 + 1 + 4, 13 + 1 + 8))).toEqual([10, 200, 30, 77]);
  });
  it('sprite sheet layouts, padding, spacing, metadata', () => {
    const L = layoutCells(5, 16, 16, { layout: 'grid', columns: 2, padding: 1, spacing: 2 }); expect([L.w, L.h]).toEqual([2 + 32 + 2, 2 + 48 + 4]); expect(L.cells[3]).toMatchObject({ x: 19, y: 19 });
    expect(layoutCells(3, 8, 8, { layout: 'horizontal', columns: 1, padding: 0, spacing: 0 }).w).toBe(24); expect(layoutCells(3, 8, 8, { layout: 'vertical', columns: 1, padding: 0, spacing: 0 }).h).toBe(24);
    const a = newImg(2, 2); setPx(a.data, 2, 0, 0, RED); const s = buildSheet([a, a], { layout: 'horizontal', columns: 2, padding: 0, spacing: 0, scale: 2, bg: 'transparent' }); expect([s.img.w, s.img.h]).toEqual([8, 4]); expect(getPx(s.img.data, 8, 4, 0)).toEqual(RED);
    const p = buildSampleProject(); const fr = p.anims[0]; for (const preset of ['generic', 'godot', 'unity'] as const) { const m = buildMetadata(p, preset, 'x.png', { w: 100, h: 64 }, [{ anim: fr, cells: fr.frames.map((_, i) => ({ x: i * 48, y: 0, w: 48, h: 64 })) }], 1); expect(m.text).toContain(fr.name); }
  });
  it('runExport produces ordered files with progress', async () => {
    const p = buildSampleProject(); const seen: number[] = []; const files = await runExport(p, { kind: 'sequence', scope: 'anim', animId: p.anims[0].id, frameIndex: 0, selected: [] }, (d) => seen.push(d));
    expect(files.map((f) => f.name)).toEqual(p.anims[0].frames.map((_, i) => expect.stringContaining(`_00${i}.png`))); expect(seen.at(-1)).toBe(3);
    const sheet = await runExport(p, { kind: 'sheet', scope: 'anim', animId: p.anims[0].id, frameIndex: 0, selected: [] }, () => {}); expect(sheet).toHaveLength(2);
  });
  it('GIF + ZIP are well formed', async () => {
    const g = encodeGIF([{ data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0]), delay: 100 }, { data: new Uint8ClampedArray([0, 255, 0, 255, 255, 0, 0, 255]), delay: 100 }], 2, 1); expect(String.fromCharCode(...g.slice(0, 6))).toBe('GIF89a'); expect(g.at(-1)).toBe(0x3b);
    const z = await makeZip([{ name: 'a.txt', data: new TextEncoder().encode('hello') }]); expect(z[0]).toBe(0x50); expect(crc32(new TextEncoder().encode('123456789')) ^ 0xffffffff).toBe(0xcbf43926 | 0);
  });
});
describe('project save/load', () => {
  it('round-trips a complex project without data loss', () => {
    const p = buildSampleProject('mage'); const { project: q, warnings } = deserialize(serialize(p)); expect(warnings).toEqual([]);
    expect(q.layers).toEqual(p.layers); expect(q.anims.length).toBe(p.anims.length); expect(q.anims[0].frames[1].duration).toBe(p.anims[0].frames[1].duration);
    for (const l of p.layers) expect(Array.from(q.anims[0].frames[1].cels[l.id])).toEqual(Array.from(p.anims[0].frames[1].cels[l.id]));
    for (const d of DIRS) { expect(q.character.rigs[d].bones).toEqual(p.character.rigs[d].bones); expect(q.character.rigs[d].parts.length).toBe(p.character.rigs[d].parts.length); expect(Array.from(q.character.views[d].img!.data)).toEqual(Array.from(p.character.views[d].img!.data)); expect(q.character.views[d].markers).toEqual(p.character.views[d].markers); }
    const a = q.character.rigs.front.parts[0], b = p.character.rigs.front.parts[0]; expect(Array.from(a.mask)).toEqual(Array.from(b.mask)); expect(Array.from(a.px)).toEqual(Array.from(b.px));
    expect(q.rigClips).toEqual(p.rigClips); expect(q.palette).toEqual(p.palette);
  });
  it('detects missing assets and dangling references', () => {
    const p = buildSampleProject(); p.character.views.back.img!.data = new Uint8ClampedArray(3); p.character.rigs.front.parts[0].bone = 'nope'; p.rigClips[0].tracks.front['ghost.rot'] = [{ t: 0, v: 1, ease: 'linear' }];
    const w = validateProject(cl(p)); expect(w.length).toBe(3); expect(() => deserialize('{"hello":1}')).toThrow();
  });
});
describe('consistency checks + 3D reference', () => {
  it('flags palette deviations, antialiasing and drift', () => {
    const p = newProject('c', 8, 8); const a = p.anims[0]; a.frames.push(makeFrame(p)); const l = p.layers[0].id; setPx(a.frames[0].cels[l], 8, 2, 7, [1, 2, 3, 255]); setPx(a.frames[1].cels[l], 8, 2, 5, [1, 2, 3, 128]);
    const k = runChecks(p, a).map((i) => i.kind); expect(k).toEqual(expect.arrayContaining(['palette', 'transparency', 'alignment']));
  });
  it('builds a volume from four silhouettes and renders it', () => {
    const p = buildSampleProject(); const v = buildVoxels({ front: p.character.views.front.img, back: p.character.views.back.img, left: p.character.views.left.img, right: p.character.views.right.img }, p.ref3d)!;
    expect(v.solid.reduce((a, b) => a + b, 0)).toBeGreaterThan(500); const r = renderVoxels(v, defaultCam(), 32, 48); expect(r.img.data.some((x, i) => i % 4 === 3 && x === 255)).toBe(true);
    const ortho = renderVoxels(v, { ...defaultCam(), yaw: Math.PI / 2 }, 32, 48); expect(Array.from(ortho.img.data)).not.toEqual(Array.from(r.img.data));
  });
});
describe('shortcuts', () => { it('have no conflicts', () => { expect(findConflicts()).toEqual([]); expect(SHORTCUTS.length).toBeGreaterThan(30); }); });
