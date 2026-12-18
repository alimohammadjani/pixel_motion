import { describe, expect, it } from 'vitest';
import { autoImageRig, autoRigidImageRig, boundPixelCount } from '../src/core/imageRig';
import { bakeClip, evalPose, newRigClip, renderClipFrame } from '../src/core/anim';
import { mirrorRig, newPose, renderRig } from '../src/core/rig';
import { BUILTIN_EFFECTS, applyEffect, clearEffect, compositeEffectPreview, compositeEffectStack, createClipEffect, createEffectLayer, defaultEffect, freshEffectDraft, renderEffect } from '../src/core/effects';
import { blit, exportFrame, flipH, getPx, newImg, setPx } from '../src/core/pixels';
import { deserialize, makeFrame, newProject, serialize, validateProject } from '../src/core/store';
import { buildSampleProject, CHAR_MARKERS, drawCharacter } from '../src/core/sample';
import { DIRS, uid, type Anim, type Dir, type Layer, type Project, type RigClip } from '../src/core/types';

const RED: [number, number, number, number] = [255, 0, 0, 255];
const alphaPixels = (d: Uint8ClampedArray) => { let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; };
function imageProject(): Project {
  const p = newProject('Image rig', 48, 64); const v = p.character.views.front;
  v.img = drawCharacter('front'); v.markers = structuredClone(CHAR_MARKERS.front); v.centerX = 16; v.ox = 8; v.oy = 12;
  return p;
}
const bakedRigLayer = (p: Project, animId: string) => p.layers.find((l) => l.rigRender?.animId === animId);
const bakedEffectLayer = (p: Project, animId: string, effectId: string) => p.layers.find((l) => l.rigEffect?.animId === animId && l.rigEffect.effectId === effectId);
const bakedStack = (p: Project, animId: string) => p.layers.filter((l) => l.rigRender?.animId === animId || l.rigEffect?.animId === animId);
function expectClipParity(p: Project, clip: RigClip, anim: Anim, dir: Dir = 'front', snapDeg = 0) {
  for (let t = 0; t < clip.length; t++) {
    const preview = renderClipFrame(p, clip, dir, t, { w: p.w, h: p.h, snapDeg });
    expect(Array.from(exportFrame(p, anim.frames[t]).data), `frame ${t}`).toEqual(Array.from(preview.data));
  }
}
const exportSnapshot = (p: Project, anim: Anim) => anim.frames.map((f) => exportFrame(p, f).data.slice());
function expectExportSnapshot(p: Project, anim: Anim, snapshot: Uint8ClampedArray[]) {
  anim.frames.forEach((f, i) => expect(Array.from(exportFrame(p, f).data), `frame ${i}`).toEqual(Array.from(snapshot[i])));
}
const stackKeys = (p: Project, animId: string) => bakedStack(p, animId).map((l) => l.rigRender ? 'rig' : l.rigEffect!.effectId);

describe('image-only rigging', () => {
  it('binds direct image regions without Parts, preserves rest pixels, and poses real pixels', () => {
    const p = imageProject(), v = p.character.views.front, rig = p.character.rigs.front, source = v.img!.data.slice();
    const binding = autoImageRig(rig, v, 'front');
    expect(rig.parts).toHaveLength(0); expect(rig.bones.length).toBeGreaterThan(8); expect(rig.source).toBe('image');
    expect(binding.bones.length).toBeGreaterThan(2); expect(binding.pixels).toBeDefined();
    const rest = renderRig(rig, {}, v.img!.w, v.img!.h); // No image argument: the binding is self-contained.
    expect(Array.from(rest)).toEqual(Array.from(source)); expect(Array.from(v.img!.data)).toEqual(Array.from(source));
    const bone = [...rig.bones].sort((a, b) => boundPixelCount(binding, b.id) - boundPixelCount(binding, a.id))[0];
    expect(boundPixelCount(binding, bone.id)).toBeGreaterThan(0);
    const posed = renderRig(rig, { [bone.id]: { ...newPose(), rot: 0.45 } }, v.img!.w, v.img!.h);
    expect(Array.from(posed)).not.toEqual(Array.from(rest)); expect(alphaPixels(posed)).toBeGreaterThan(0);
    expect(Array.from(v.img!.data)).toEqual(Array.from(source));
  });

  it('rigidly binds a whole object to one bone and mirrors its bound pixels', () => {
    const p = newProject('Object', 9, 7), v = p.character.views.front, img = newImg(9, 7); setPx(img.data, 9, 1, 2, RED); v.img = img;
    const rig = p.character.rigs.front, binding = autoRigidImageRig(rig, v, 'Object Root');
    expect(rig.bones).toHaveLength(1); expect(rig.parts).toHaveLength(0); expect(binding.mode).toBe('rigid'); expect(binding.bones).toEqual([rig.bones[0].id]);
    expect(Array.from(renderRig(rig, {}, 9, 7))).toEqual(Array.from(img.data));
    const moved = renderRig(rig, { [rig.bones[0].id]: { ...newPose(), dx: 3, dy: 1 } }, 9, 7);
    expect(getPx(moved, 9, 4, 3)).toEqual(RED); expect(getPx(moved, 9, 1, 2)[3]).toBe(0);
    const mirrored = mirrorRig(rig, 4).rig; expect(mirrored.imageBinding?.bones).toEqual([mirrored.bones[0].id]);
    expect(Array.from(renderRig(mirrored, {}, 9, 7))).toEqual(Array.from(flipH(img).data));
  });

  it('uses image-bound rendering during clip evaluation and raster baking', () => {
    const p = imageProject(), rig = p.character.rigs.front; autoImageRig(rig, p.character.views.front, 'front');
    const clip = newRigClip('Walk', p.character.rigs, 'Image walk'); const baked = bakeClip(p, clip, 'front');
    const layer = bakedRigLayer(p, baked.id)!; expect(baked.frames).toHaveLength(clip.length); expect(layer).toBeDefined();
    const first = baked.frames[0].cels[layer.id], later = baked.frames[2].cels[layer.id];
    expect(alphaPixels(first)).toBeGreaterThan(0); expect(Array.from(later)).not.toEqual(Array.from(first));
    expect(Array.from(exportFrame(p, baked.frames[0]).data)).toEqual(Array.from(first)); // The bound source is rendered once, not doubled by a reference layer.
    const { pose, opacity } = evalPose(rig, clip.tracks.front, 0, clip.loop, clip.length);
    const expected = renderRig(rig, pose, p.w, p.h, { ox: 8, oy: 12, opacity, image: p.character.views.front.img });
    expect(Array.from(first)).toEqual(Array.from(expected));
  });
});

describe('effects engine and editable layers', () => {
  const source = () => { const img = newImg(24, 24); for (let y = 6; y < 18; y++) for (let x = 6; x < 18; x++) setPx(img.data, 24, x, y, [80, 120, 200, 255]); return img; };
  it('creates visibly unique fresh drafts without changing built-in presets', () => {
    const first = freshEffectDraft('glow', ['Glow 1', 'Glow 2']);
    expect(first.draft.name).toBe('Glow 3'); expect(first.nextSerial).toBe(4); expect(first.draft.id).not.toBe(BUILTIN_EFFECTS[0].id);
    const second = freshEffectDraft('glow', new Set(['Glow 1', 'Glow 2', first.draft.name]), first.nextSerial);
    expect(second.draft.name).toBe('Glow 4'); expect(second.draft.id).not.toBe(first.draft.id);
    expect(freshEffectDraft('magic', ['Magic Burst 1']).draft.name).toBe('Magic Burst 2');
    expect(freshEffectDraft('glow', [], 0).draft.name).toBe('Glow 1');
    expect(BUILTIN_EFFECTS[0].name).toBe('Soft Glow');
  });
  it('renders all six ready-made effects deterministically and honours zero intensity', () => {
    expect(BUILTIN_EFFECTS.map((e) => e.kind)).toEqual(['glow', 'sparkles', 'smoke', 'flash', 'speedLines', 'magic']);
    for (const preset of BUILTIN_EFFECTS) {
      const settings = { ...preset, intensity: 0.9, density: 0.8, size: 4 };
      const a = renderEffect(settings, 24, 24, 0.37, source()), b = renderEffect(settings, 24, 24, 0.37, source());
      expect(Array.from(a.data)).toEqual(Array.from(b.data)); expect(alphaPixels(a.data)).toBeGreaterThan(0);
      expect(alphaPixels(renderEffect({ ...settings, intensity: 0 }, 24, 24, 0.37, source()).data)).toBe(0);
    }
    const magic = defaultEffect('magic'); expect(Array.from(renderEffect(magic, 24, 24, 0, source()).data)).not.toEqual(Array.from(renderEffect(magic, 24, 24, 1, source()).data));
  });

  it('applies to selected frames, exports the cels, and keeps settings editable', () => {
    const p = newProject('Effects', 16, 16), anim = p.anims[0]; anim.frames = [makeFrame(p), makeFrame(p), makeFrame(p)];
    for (const f of anim.frames) for (let y = 5; y < 11; y++) for (let x = 5; x < 11; x++) setPx(f.cels[p.layers[0].id], 16, x, y, RED);
    const settings = { ...defaultEffect('magic'), name: 'Test burst', intensity: 1, density: 0.8, size: 5 };
    const layer = createEffectLayer(p, settings); const before = exportFrame(p, anim.frames[0]).data.slice();
    applyEffect(p, anim, layer, settings, [0, 2]);
    expect(layer.kind).toBe('effect'); expect(anim.frames[0].effects?.[layer.id]).toMatchObject({ name: 'Test burst', kind: 'magic' });
    expect(anim.frames[1].effects?.[layer.id]).toBeUndefined(); expect(alphaPixels(anim.frames[1].cels[layer.id])).toBe(0);
    expect(alphaPixels(anim.frames[0].cels[layer.id])).toBeGreaterThan(0); expect(alphaPixels(anim.frames[2].cels[layer.id])).toBeGreaterThan(0);
    const exported = exportFrame(p, anim.frames[0]).data; expect(Array.from(exported)).not.toEqual(Array.from(before));
    const originalCel = anim.frames[0].cels[layer.id].slice();
    const preview = compositeEffectPreview(p, anim.frames[0], layer.id, { ...settings, color: '#00ff00' }, 0);
    expect(Array.from(preview)).not.toEqual(Array.from(exported)); expect(Array.from(anim.frames[0].cels[layer.id])).toEqual(Array.from(originalCel));
    applyEffect(p, anim, layer, { ...settings, color: '#ff0000' }, [0]);
    expect(anim.frames[0].effects?.[layer.id].color).toBe('#ff0000'); expect(Array.from(anim.frames[0].cels[layer.id])).not.toEqual(Array.from(originalCel));
    clearEffect(p, anim, layer.id, [0]); expect(Array.from(exportFrame(p, anim.frames[0]).data)).toEqual(Array.from(before));
    expect(anim.frames[0].effects?.[layer.id]).toBeUndefined(); expect(alphaPixels(anim.frames[2].cels[layer.id])).toBeGreaterThan(0);
  });

  it('uses the exact rig frame time for clip preview and respects disabled effects', () => {
    const p = imageProject(), rig = p.character.rigs.front, view = p.character.views.front; autoImageRig(rig, view, 'front');
    const clip = newRigClip('Walk', p.character.rigs), item = createClipEffect(defaultEffect('magic')); clip.effects = [item];
    const t = 2, { pose, opacity } = evalPose(rig, clip.tracks.front, t, clip.loop, clip.length);
    const base = renderRig(rig, pose, 32, 48, { opacity, image: view.img }), original = base.slice();
    const stacked = compositeEffectStack({ w: 32, h: 48, data: base }, clip.effects, t / clip.fps);
    const manual = base.slice(), cel = renderEffect(item.settings, 32, 48, t / clip.fps, { w: 32, h: 48, data: base });
    blit(manual, 32, 48, cel.data, 32, 48, 0, 0);
    expect(Array.from(stacked.data)).toEqual(Array.from(manual)); expect(Array.from(base)).toEqual(Array.from(original));
    expect(Array.from(stacked.data)).not.toEqual(Array.from(base));
    item.enabled = false; expect(Array.from(compositeEffectStack({ w: 32, h: 48, data: base }, clip.effects, t / clip.fps).data)).toEqual(Array.from(base));
  });

  it('bakes every ready-made/test effect with the rig into editable export layers', () => {
    const p = imageProject(); autoImageRig(p.character.rigs.front, p.character.views.front, 'front');
    const clip = newRigClip('Walk', p.character.rigs, 'All test effects'); const plain = bakeClip(p, clip, 'front');
    clip.effects = BUILTIN_EFFECTS.map((preset, i) => ({ ...createClipEffect({ ...preset, name: `Test ${preset.name}` }), id: `test-${i}` }));
    const baked = bakeClip(p, clip, 'front');
    expect(clip.effects).toHaveLength(6);
    for (const item of clip.effects) {
      const layer = bakedEffectLayer(p, baked.id, item.id)!;
      expect(layer?.kind).toBe('effect');
      expect(Math.max(...baked.frames.map((f) => alphaPixels(f.cels[layer.id])))).toBeGreaterThan(0);
      expect(baked.frames.every((f) => f.effects?.[layer.id]?.kind === item.settings.kind)).toBe(true);
    }
    expect(Array.from(exportFrame(p, baked.frames[0]).data)).not.toEqual(Array.from(exportFrame(p, plain.frames[0]).data));
    clip.effects[0].enabled = false; const disabled = bakeClip(p, clip, 'front');
    expect(bakedEffectLayer(p, disabled.id, clip.effects[0].id)).toBeUndefined();
    expectClipParity(p, clip, disabled);
  });

  it('adds synchronized effects to bundled sample/test project clips too', () => {
    const p = buildSampleProject(), clip = p.rigClips.find((c) => c.name === 'Walk')!;
    clip.effects = [createClipEffect({ ...BUILTIN_EFFECTS[5], name: 'Sample test magic' })];
    const baked = bakeClip(p, clip, 'left'), item = clip.effects[0];
    const layer = bakedEffectLayer(p, baked.id, item.id)!;
    expect(layer.kind).toBe('effect'); expect(alphaPixels(baked.frames[0].cels[layer.id])).toBeGreaterThan(0);
    expect(baked.frames[0].effects?.[layer.id]).toMatchObject({ name: 'Sample test magic', kind: 'magic' });
    expect(alphaPixels(exportFrame(p, baked.frames[0]).data)).toBeGreaterThan(0);
  });

  it('composites source art and optional backgrounds, never references, and honours baked-layer visibility', () => {
    const p = newProject('Composite', 8, 8), source = p.layers[0];
    const bg: Layer = { ...source, id: uid(), name: 'Background', kind: 'background' };
    const ref: Layer = { ...source, id: uid(), name: 'Reference', kind: 'reference' };
    p.layers.unshift(bg); p.layers.splice(1, 0, ref); // background, reference, source, then effect
    const settings = { ...defaultEffect('glow'), name: 'Composite glow', intensity: 0.8, size: 2 };
    const fx = createEffectLayer(p, settings), f = makeFrame(p); p.anims[0].frames = [f];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      setPx(f.cels[bg.id], 8, x, y, [0, 0, 255, 255]);
      setPx(f.cels[ref.id], 8, x, y, [0, 255, 0, 255]);
    }
    for (let y = 2; y < 6; y++) for (let x = 2; x < 6; x++) setPx(f.cels[source.id], 8, x, y, RED);
    const withoutBackground = exportFrame(p, f).data, beforeEffect = exportFrame(p, f, true).data;
    expect(getPx(withoutBackground, 8, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(getPx(beforeEffect, 8, 0, 0)).toEqual([0, 0, 255, 255]); // blue background, not the green reference above it
    expect(getPx(beforeEffect, 8, 3, 3)).toEqual(RED);

    // Changing only a reference cannot change either the generated effect cel or the export.
    const q = deserialize(serialize(p)).project, qf = q.anims[0].frames[0], qref = q.layers.find((l) => l.id === ref.id)!;
    for (let i = 0; i < 64; i++) setPx(qf.cels[qref.id], 8, i % 8, Math.floor(i / 8), [255, 255, 0, 255]);
    applyEffect(p, p.anims[0], fx, settings, [0]);
    const qfx = q.layers.find((l) => l.id === fx.id)!; applyEffect(q, q.anims[0], qfx, settings, [0]);
    expect(Array.from(qf.cels[qfx.id])).toEqual(Array.from(f.cels[fx.id]));
    expect(Array.from(exportFrame(q, qf, true).data)).toEqual(Array.from(exportFrame(p, f, true).data));
    expect(Array.from(compositeEffectPreview(p, f, fx.id, settings, 0))).toEqual(Array.from(exportFrame(p, f, true).data));

    fx.visible = false; expect(Array.from(exportFrame(p, f, true).data)).toEqual(Array.from(beforeEffect));
    fx.visible = true; expect(Array.from(exportFrame(p, f, true).data)).not.toEqual(Array.from(beforeEffect));
  });
});

describe('shared clip rendering and independent Bakes', () => {
  it('matches live project-canvas framing and export for every effect frame, including offsets and snap', () => {
    const p = imageProject(); autoImageRig(p.character.rigs.front, p.character.views.front, 'front');
    const clip = newRigClip('Walk', p.character.rigs, 'Parity'); clip.effects = BUILTIN_EFFECTS.map((e) => createClipEffect(e));
    const baked = bakeClip(p, clip, 'front', 15); p.anims.push(baked);
    expectClipParity(p, clip, baked, 'front', 15);
    const placed = renderClipFrame(p, clip, 'front', 0, { w: p.w, h: p.h, snapDeg: 15 });
    const unplaced = renderClipFrame(p, clip, 'front', 0, { w: p.w, h: p.h, ox: 0, oy: 0, snapDeg: 15 });
    expect([placed.w, placed.h]).toEqual([p.w, p.h]); expect(Array.from(placed.data)).not.toEqual(Array.from(unplaced.data));
  });

  it('isolates repeated Bakes across reorder, removal, new ids, and earlier manual edits', () => {
    const p = imageProject(); autoImageRig(p.character.rigs.front, p.character.views.front, 'front');
    const clip = newRigClip('Walk', p.character.rigs, 'Repeat'); clip.effects = BUILTIN_EFFECTS.slice(0, 3).map((e) => createClipEffect(e));
    const first = bakeClip(p, clip, 'front'); p.anims.push(first); expectClipParity(p, clip, first);
    const firstRig = bakedRigLayer(p, first.id)!, firstFx = bakedEffectLayer(p, first.id, clip.effects[0].id)!;
    setPx(first.frames[0].cels[firstRig.id], p.w, 0, 0, RED); firstFx.name = 'Manual name'; firstFx.visible = false;
    const firstSnapshot = exportSnapshot(p, first), oldOrder = p.layers.map((l) => l.id);

    clip.effects.reverse(); const second = bakeClip(p, clip, 'front'); p.anims.push(second);
    expectClipParity(p, clip, second); expect(stackKeys(p, second.id)).toEqual(['rig', ...clip.effects.map((e) => e.id)]);
    expect(p.layers.slice(0, oldOrder.length).map((l) => l.id)).toEqual(oldOrder);
    expectExportSnapshot(p, first, firstSnapshot); expect(firstFx.name).toBe('Manual name'); expect(firstFx.visible).toBe(false);
    const secondSnapshot = exportSnapshot(p, second);

    const removedId = clip.effects[1].id; clip.effects.splice(1, 1);
    const added = createClipEffect({ ...BUILTIN_EFFECTS[5], name: 'Prepended new id' }); clip.effects.unshift(added);
    const third = bakeClip(p, clip, 'front'); p.anims.push(third);
    expectClipParity(p, clip, third); expect(stackKeys(p, third.id)).toEqual(['rig', ...clip.effects.map((e) => e.id)]);
    expect(bakedEffectLayer(p, third.id, removedId)).toBeUndefined();
    expect(bakedStack(p, third.id).filter((l) => l.rigEffect?.effectId === added.id)).toHaveLength(1);
    expectExportSnapshot(p, first, firstSnapshot); expectExportSnapshot(p, second, secondSnapshot);
    expect(new Set([...bakedStack(p, first.id), ...bakedStack(p, second.id), ...bakedStack(p, third.id)].map((l) => l.id)).size).toBe(1 + 3 + 1 + 3 + 1 + 3);
  });

  it('keeps multiple direction Bakes independent and preserves their earlier exports', () => {
    const p = imageProject(); autoImageRig(p.character.rigs.front, p.character.views.front, 'front');
    const left = p.character.views.left; left.img = drawCharacter('left'); left.markers = structuredClone(CHAR_MARKERS.left); left.centerX = 16; left.ox = 5; left.oy = 9;
    autoImageRig(p.character.rigs.left, left, 'left');
    const clip = newRigClip('Walk', p.character.rigs, 'Directions'); clip.effects = [createClipEffect(BUILTIN_EFFECTS[0]), createClipEffect(BUILTIN_EFFECTS[5])];
    const front = bakeClip(p, clip, 'front'); p.anims.push(front);
    const leftBake = bakeClip(p, clip, 'left'); p.anims.push(leftBake);
    expectClipParity(p, clip, front, 'front'); expectClipParity(p, clip, leftBake, 'left');
    const frontSnapshot = exportSnapshot(p, front), leftSnapshot = exportSnapshot(p, leftBake);
    const frontAgain = bakeClip(p, clip, 'front'); p.anims.push(frontAgain); expectClipParity(p, clip, frontAgain, 'front');
    expectExportSnapshot(p, front, frontSnapshot); expectExportSnapshot(p, leftBake, leftSnapshot);
    const ids = [...bakedStack(p, front.id), ...bakedStack(p, leftBake.id), ...bakedStack(p, frontAgain.id)].map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('image rig and effect persistence', () => {
  it('round-trips bindings, bound pixels, effect cels, settings, and custom presets', () => {
    const p = imageProject(), rig = p.character.rigs.front; autoImageRig(rig, p.character.views.front, 'front');
    const preset = { ...defaultEffect('magic'), id: 'preset:test', name: 'My preset' }; p.effectPresets.push(preset);
    const layer = createEffectLayer(p, preset); applyEffect(p, p.anims[0], layer, preset, [0]);
    const clip = newRigClip('Idle', p.character.rigs, 'Saved FX clip'); clip.effects = [createClipEffect(preset)]; p.rigClips.push(clip);
    const { project: q, warnings } = deserialize(serialize(p)); expect(warnings).toEqual([]);
    expect(q.effectPresets).toEqual(p.effectPresets); const qr = q.character.rigs.front, binding = qr.imageBinding!;
    expect(qr.parts).toHaveLength(0); expect(Array.from(binding.labels)).toEqual(Array.from(rig.imageBinding!.labels)); expect(Array.from(binding.pixels!)).toEqual(Array.from(rig.imageBinding!.pixels!));
    expect(Array.from(renderRig(qr, {}, 32, 48))).toEqual(Array.from(p.character.views.front.img!.data));
    const qf = q.anims[0].frames[0], ql = q.layers.find((l) => l.id === layer.id)!;
    expect(qf.effects?.[ql.id]).toMatchObject({ name: 'My preset', kind: 'magic' }); expect(alphaPixels(qf.cels[ql.id])).toBeGreaterThan(0);
    const qc = q.rigClips.find((c) => c.id === clip.id)!; expect(qc.effects).toEqual(clip.effects);
    const savedBake = bakeClip(q, qc, 'front'), savedFx = bakedEffectLayer(q, savedBake.id, qc.effects![0].id)!;
    expect(alphaPixels(savedBake.frames[0].cels[savedFx.id])).toBeGreaterThan(0);
    q.character.views.front.img = null; expect(validateProject(q)).toEqual([]); // Bound pixels keep the saved rig usable on its own.
    expect(Array.from(renderRig(qr, {}, 32, 48))).toEqual(Array.from(binding.pixels!));
  });

  it('loads old v1 projects without effect presets, clip effects, or image fields and preserves part rigs', () => {
    const old = buildSampleProject(), raw = JSON.parse(serialize(old)); delete raw.effectPresets;
    for (const c of raw.rigClips) delete c.effects;
    for (const d of DIRS) { delete raw.character.rigs[d].source; delete raw.character.rigs[d].imageBinding; }
    const { project: q, warnings } = deserialize(JSON.stringify(raw)); expect(warnings).toEqual([]); expect(q.effectPresets).toEqual([]);
    expect(q.rigClips.every((c) => Array.isArray(c.effects) && c.effects.length === 0)).toBe(true);
    for (const d of DIRS) { expect(q.character.rigs[d].parts.length).toBe(old.character.rigs[d].parts.length); expect(q.character.rigs[d].bones.length).toBe(old.character.rigs[d].bones.length); }
    expect(alphaPixels(renderRig(q.character.rigs.front, {}, 32, 48))).toBeGreaterThan(0);
  });
});
