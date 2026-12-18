// Editor-level actions shared by UI components, shortcuts and the command palette.
import { store, newProject, makeFrame, newAnim, serialize, deserialize, saveLocal, autosave, clearAutosave } from '../core/store';
import { DIRS, uid, type Anim, type Dir, type Frame, type Img, type Layer, type Project } from '../core/types';
import { blit, cropImg, flipH, flipV, hexToRgba, imageDataToImg, maskBBox, newData, newImg, opaqueBBox, outline, cleanupOrphans, reduceColors as reduceCols, mapToPalette, replaceColor, resizeCanvas, rot90, scaleNN, rectMask, countColors, rgbaToHex } from '../core/pixels';
import { decodeImageFile, downloadBlob } from '../core/exporter';
import { buildSampleProject } from '../core/sample';
import { emit, toast, ui, type Tool } from './ui';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const confirmDo = (msg: string) => window.confirm(msg);

// ---------- accessors ----------
export const curAnim = (): Anim => store.p.anims.find((a) => a.id === ui.get().animId) ?? store.p.anims[0];
export const curFrameIdx = () => clamp(ui.get().frameIdx, 0, curAnim().frames.length - 1);
export const curFrame = (): Frame => curAnim().frames[curFrameIdx()];
export const curLayer = (): Layer | undefined => store.p.layers.find((l) => l.id === ui.get().layerId && l.kind !== 'group') ?? store.p.layers.find((l) => l.kind !== 'group');
const defaultLayerId = (p: Project) => (([...p.layers].reverse().find((l) => l.kind === 'normal') ?? p.layers.find((l) => l.kind !== 'group') ?? p.layers[0]).id);
export function syncUI() {
  const p = store.p, s = ui.get(); const patch: Partial<typeof s> = {};
  if (!p.anims.some((a) => a.id === s.animId)) patch.animId = p.anims[0].id;
  if (!p.layers.some((l) => l.id === s.layerId && l.kind !== 'group')) patch.layerId = defaultLayerId(p);
  const a = p.anims.find((x) => x.id === (patch.animId ?? s.animId)) ?? p.anims[0]; if (s.frameIdx >= a.frames.length) patch.frameIdx = a.frames.length - 1;
  if (s.clipId && !p.rigClips.some((c) => c.id === s.clipId)) patch.clipId = p.rigClips[0]?.id ?? null;
  if (s.effectClipId && !p.rigClips.some((c) => c.id === s.effectClipId)) patch.effectClipId = null;
  if (Object.keys(patch).length) ui.set(patch);
}
export function editableLayer(quiet = false): Layer | null {
  const l = curLayer(); if (!l) { !quiet && toast('No layer selected.', 'error'); return null; }
  if (l.locked) { !quiet && toast(`Layer "${l.name}" is locked.`, 'error'); return null; }
  if (!l.visible) { !quiet && toast(`Layer "${l.name}" is hidden – show it before editing.`, 'error'); return null; }
  if (l.kind === 'reference') { !quiet && toast('Reference layers are not editable (they are never exported).', 'error'); return null; }
  return l;
}
export function resetUIForProject() {
  const p = store.p; ui.set({ animId: p.anims[0].id, frameIdx: 0, layerId: defaultLayerId(p), sel: null, float: null, playing: false, effectPlaying: false, effectClipId: null, clipId: p.rigClips[0]?.id ?? null, clipT: 0, selBone: null, selPart: null, tempPose: {}, issues: null, range: [0, 0] });
}
export function setTool(t: Tool) { applyFloat(); ui.set({ tool: t }); emit('tool:' + t); }
export function pickColor(hex: string, secondary = false) {
  const s = ui.get(); ui.set(secondary ? { color2: hex } : { color: hex, recent: [hex, ...s.recent.filter((c) => c !== hex)].slice(0, 16) });
}

// ---------- frames ----------
export function goFrame(i: number) { applyFloat(); ui.set({ frameIdx: clamp(i, 0, curAnim().frames.length - 1), range: [clamp(i, 0, curAnim().frames.length - 1), clamp(i, 0, curAnim().frames.length - 1)] }); }
export function addFrame() { applyFloat(); store.commit('Add frame'); const a = curAnim(), i = curFrameIdx(); a.frames.splice(i + 1, 0, makeFrame(store.p, Math.round(1000 / a.fps))); store.touch(); goFrame(i + 1); emit('frame:add'); }
const cloneFrame = (f: Frame): Frame => ({ id: uid(), duration: f.duration, cels: Object.fromEntries(Object.entries(f.cels).map(([k, v]) => [k, v.slice()])), effects: f.effects ? Object.fromEntries(Object.entries(f.effects).map(([k, v]) => [k, { ...v }])) : undefined });
export function dupFrame() { applyFloat(); store.commit('Duplicate frame'); const a = curAnim(), i = curFrameIdx(); a.frames.splice(i + 1, 0, cloneFrame(a.frames[i])); store.touch(); goFrame(i + 1); emit('frame:dup'); }
export function deleteFrame() {
  const a = curAnim(); if (a.frames.length <= 1) return toast('An animation needs at least one frame.', 'error');
  if (!confirmDo(`Delete frame ${curFrameIdx() + 1}?`)) return; applyFloat(); store.commit('Delete frame'); const i = curFrameIdx(); a.frames.splice(i, 1); a.tags = a.tags.map((t) => ({ ...t, from: Math.min(t.from, a.frames.length - 1), to: Math.min(t.to, a.frames.length - 1) })); store.touch(); goFrame(Math.min(i, a.frames.length - 1));
}
export function moveFrame(d: number) { const a = curAnim(), i = curFrameIdx(), j = i + d; if (j < 0 || j >= a.frames.length) return; store.commit('Move frame'); [a.frames[i], a.frames[j]] = [a.frames[j], a.frames[i]]; store.touch(); goFrame(j); }
let frameClip: Frame | null = null;
export function copyFrame() { frameClip = cloneFrame(curFrame()); toast('Frame copied.', 'ok'); }
export function pasteFrame() { if (!frameClip) return toast('Copy a frame first.', 'error'); store.commit('Paste frame'); const a = curAnim(), i = curFrameIdx(); a.frames.splice(i + 1, 0, cloneFrame(frameClip)); store.touch(); goFrame(i + 1); }
export function setDuration(i: number, ms: number) { store.commit('Frame duration'); curAnim().frames[i].duration = clamp(Math.round(ms), 10, 10000); store.touch(); }
export function setFps(fps: number) { store.commit('FPS'); const a = curAnim(); a.fps = clamp(Math.round(fps), 1, 60); a.frames.forEach((f) => (f.duration = Math.round(1000 / a.fps))); store.touch(); emit('anim:fps'); }
export function toggleOnion() { const o = ui.get().onion; ui.set({ onion: { ...o, on: !o.on } }); emit('onion:toggle'); }
export function togglePlay(reverse = false) { applyFloat(); const s = ui.get(); ui.set({ playing: !s.playing || s.reverse !== reverse, reverse }); if (!s.playing) emit('play'); }
export function toggleEffectPlay() { const playing = !ui.get().effectPlaying; ui.set({ effectPlaying: playing }); if (playing) emit('effect:play'); }

// ---------- animations ----------
export function addAnim(name?: string, dir: Dir | 'none' = 'none') { store.commit('Add animation'); const a = newAnim(store.p, name ?? `Animation ${store.p.anims.length + 1}`, dir); store.p.anims.push(a); store.touch(); ui.set({ animId: a.id, frameIdx: 0 }); }
export function dupAnim() { store.commit('Duplicate animation'); const a = curAnim(); const n: Anim = { ...a, id: uid(), name: a.name + ' copy', frames: a.frames.map(cloneFrame), tags: a.tags.map((t) => ({ ...t })) }; store.p.anims.push(n); store.touch(); ui.set({ animId: n.id, frameIdx: 0 }); }
export function deleteAnim() { if (store.p.anims.length <= 1) return toast('A project needs at least one animation.', 'error'); if (!confirmDo(`Delete animation "${curAnim().name}"?`)) return; store.commit('Delete animation'); const id = curAnim().id; store.p.anims = store.p.anims.filter((a) => a.id !== id); store.touch(); ui.set({ animId: store.p.anims[0].id, frameIdx: 0 }); }
export function updateAnim(patch: Partial<Anim>) { store.commit('Animation properties'); Object.assign(curAnim(), patch); store.touch(); }

// ---------- layers ----------
export function addLayer(kind: Layer['kind'] = 'normal', name?: string) {
  store.commit('Add layer'); const p = store.p; const l: Layer = { id: uid(), name: name ?? (kind === 'group' ? 'Group' : kind === 'reference' ? 'Reference' : kind === 'background' ? 'Background' : kind === 'effect' ? 'Effect' : `Layer ${p.layers.length + 1}`), visible: true, locked: false, alphaLock: false, opacity: 1, kind, parent: null };
  const idx = kind === 'background' ? 0 : p.layers.findIndex((x) => x.id === ui.get().layerId) + 1 || p.layers.length; p.layers.splice(idx, 0, l);
  if (kind !== 'group') for (const a of p.anims) for (const f of a.frames) f.cels[l.id] = newData(p.w, p.h);
  store.touch(); if (kind !== 'group') ui.set({ layerId: l.id }); emit('layer:add');
}
export function updateLayer(id: string, patch: Partial<Layer>, label = 'Layer properties') {
  store.commit(label); const l = store.p.layers.find((x) => x.id === id);
  if (l) {
    if (patch.kind && l.kind === 'effect' && patch.kind !== 'effect') {
      for (const a of store.p.anims) for (const f of a.frames) if (f.effects) delete f.effects[id];
      delete l.effect; delete l.rigEffect; toast('Effect converted to a regular pixel layer; its procedural settings were removed.', 'info');
    }
    Object.assign(l, patch);
  }
  store.touch();
}
export function deleteLayer(id: string) {
  const p = store.p; const l = p.layers.find((x) => x.id === id); if (!l) return; if (p.layers.filter((x) => x.kind !== 'group').length <= 1 && l.kind !== 'group') return toast('Cannot delete the last layer.', 'error');
  if (!confirmDo(`Delete layer "${l.name}" from all frames?`)) return; store.commit('Delete layer'); p.layers = p.layers.filter((x) => x.id !== id).map((x) => (x.parent === id ? { ...x, parent: null } : x)); for (const a of p.anims) for (const f of a.frames) { delete f.cels[id]; if (f.effects) delete f.effects[id]; } store.touch(); syncUI();
}
export function dupLayer(id: string) { store.commit('Duplicate layer'); const p = store.p; const i = p.layers.findIndex((x) => x.id === id); const src = p.layers[i]; if (src.kind === 'group') return; const l = { ...src, id: uid(), name: src.name + ' copy' }; delete l.rigEffect; delete l.rigRender; p.layers.splice(i + 1, 0, l); for (const a of p.anims) for (const f of a.frames) { f.cels[l.id] = f.cels[id].slice(); if (f.effects?.[id]) { f.effects ??= {}; f.effects[l.id] = { ...f.effects[id] }; } } store.touch(); ui.set({ layerId: l.id }); }
export function moveLayer(id: string, d: number) { const p = store.p; const i = p.layers.findIndex((x) => x.id === id), j = i + d; if (j < 0 || j >= p.layers.length) return; store.commit('Reorder layer'); [p.layers[i], p.layers[j]] = [p.layers[j], p.layers[i]]; store.touch(); emit('layer:move'); }
export function mergeDown(id: string) {
  const p = store.p; const i = p.layers.findIndex((x) => x.id === id); const top = p.layers[i], below = p.layers[i - 1]; if (!top || !below || top.kind === 'group' || below.kind === 'group') return toast('Select a normal layer that has a normal layer below it.', 'error');
  if (top.kind === 'effect' || below.kind === 'effect') return toast('Effect layers stay separate so their settings remain editable. Clear or delete the effect instead.', 'info');
  if (below.locked) return toast('The layer below is locked.', 'error'); store.commit('Merge layers');
  for (const a of p.anims) for (const f of a.frames) { const dst = store.own(f.cels, below.id); if (top.visible) blit(dst, p.w, p.h, f.cels[top.id], p.w, p.h, 0, 0, top.opacity); delete f.cels[top.id]; }
  p.layers.splice(i, 1); store.touch(); ui.set({ layerId: below.id });
}

// ---------- selection / floating ----------
export function applyFloat() {
  const s = ui.get(), fl = s.float; if (!fl) return; const l = editableLayer(); if (!l) { ui.set({ float: null }); return; }
  store.commit('Move selection'); const p = store.p; const cel = store.own(curFrame().cels, l.id);
  if (fl.src) for (let i = 0; i < fl.src.length; i++) if (fl.src[i]) cel[i * 4] = cel[i * 4 + 1] = cel[i * 4 + 2] = cel[i * 4 + 3] = 0;
  blit(cel, p.w, p.h, fl.img.data, fl.img.w, fl.img.h, fl.x, fl.y);
  const m = new Uint8Array(p.w * p.h); for (let y = 0; y < fl.img.h; y++) for (let x = 0; x < fl.img.w; x++) { const X = fl.x + x, Y = fl.y + y; if (X >= 0 && Y >= 0 && X < p.w && Y < p.h && fl.img.data[(y * fl.img.w + x) * 4 + 3]) m[Y * p.w + X] = 1; }
  ui.set({ float: null, sel: m }); store.touch();
}
export function liftSelection(mask?: Uint8Array | null) {
  const s = ui.get(); if (s.float) return true; const p = store.p; let m = mask ?? s.sel; const l = editableLayer(); if (!l) return false;
  if (!m) { m = new Uint8Array(p.w * p.h).fill(1); ui.set({ sel: m }); }
  const bb = maskBBox(m, p.w, p.h); if (!bb) return false; const cel = curFrame().cels[l.id]; const img = newImg(bb.w, bb.h);
  for (let y = 0; y < bb.h; y++) for (let x = 0; x < bb.w; x++) { const i = (bb.y + y) * p.w + bb.x + x; if (m[i]) for (let c = 0; c < 4; c++) img.data[(y * bb.w + x) * 4 + c] = cel[i * 4 + c]; }
  ui.set({ float: { img, x: bb.x, y: bb.y, src: m } }); return true;
}
let imgClip: Img | null = null;
export function selectAll() { applyFloat(); ui.set({ sel: new Uint8Array(store.p.w * store.p.h).fill(1) }); }
export function deselect() { applyFloat(); ui.set({ sel: null }); }
function selImage(): Img | null {
  const s = ui.get(); if (s.float) return s.float.img; if (!s.sel) return null; const l = curLayer(); if (!l) return null; const p = store.p, bb = maskBBox(s.sel, p.w, p.h); if (!bb) return null;
  const cel = curFrame().cels[l.id]; const img = newImg(bb.w, bb.h);
  for (let y = 0; y < bb.h; y++) for (let x = 0; x < bb.w; x++) { const i = (bb.y + y) * p.w + bb.x + x; if (s.sel[i]) for (let c = 0; c < 4; c++) img.data[(y * bb.w + x) * 4 + c] = cel[i * 4 + c]; }
  return img;
}
export function copySel() { const i = selImage(); if (!i) return toast('Nothing selected.', 'error'); imgClip = i; toast('Selection copied.', 'ok'); emit('edit:copy'); }
export function deleteSel() {
  const s = ui.get(); if (s.float) { if (s.float.src) { const l = editableLayer(); if (!l) return; store.commit('Delete selection'); const cel = store.own(curFrame().cels, l.id); for (let i = 0; i < s.float.src.length; i++) if (s.float.src[i]) cel[i * 4] = cel[i * 4 + 1] = cel[i * 4 + 2] = cel[i * 4 + 3] = 0; store.touch(); } ui.set({ float: null, sel: null }); return; }
  if (!s.sel) return; const l = editableLayer(); if (!l) return; store.commit('Delete selection'); const cel = store.own(curFrame().cels, l.id); for (let i = 0; i < s.sel.length; i++) if (s.sel[i]) cel[i * 4] = cel[i * 4 + 1] = cel[i * 4 + 2] = cel[i * 4 + 3] = 0; store.touch();
}
export function cutSel() { copySel(); if (imgClip) deleteSel(); }
export function pasteSel() { if (!imgClip) return toast('Clipboard is empty.', 'error'); if (!editableLayer()) return; applyFloat(); ui.set({ float: { img: imgClip, x: 0, y: 0, src: null }, tool: 'move' }); }
export function dupSel() { const i = selImage(); if (!i) return toast('Nothing selected.', 'error'); const f = ui.get().float; const bb = f ? { x: f.x, y: f.y } : maskBBox(ui.get().sel!, store.p.w, store.p.h)!; if (f) applyFloat(); ui.set({ float: { img: i, x: bb.x + 2, y: bb.y + 2, src: null }, tool: 'move' }); }
export function transformSel(op: 'flipH' | 'flipV' | 'rot') {
  const s = ui.get(); if (!s.float && !s.sel) return transformCels(op, 'cel');
  if (!liftSelection()) return; const f = ui.get().float!; let img = f.img, x = f.x, y = f.y;
  if (op === 'flipH') img = flipH(img); else if (op === 'flipV') img = flipV(img); else { img = rot90(img); x = Math.round(f.x + (f.img.w - img.w) / 2); y = Math.round(f.y + (f.img.h - img.h) / 2); }
  ui.set({ float: { ...f, img, x, y } }); emit('transform:' + op);
}
/** Whole-cel / whole-canvas transforms. scope 'all' transforms every layer of every frame. */
export function transformCels(op: 'flipH' | 'flipV' | 'rot', scope: 'cel' | 'all') {
  const p = store.p; if (op === 'rot' && p.w !== p.h) return toast('Rotating requires a square canvas. Resize the canvas first.', 'error');
  const f = (d: Uint8ClampedArray) => { const im = { w: p.w, h: p.h, data: d }; return (op === 'flipH' ? flipH(im) : op === 'flipV' ? flipV(im) : rot90(im)).data; };
  if (scope === 'cel') { const l = editableLayer(); if (!l) return; applyFloat(); store.commit('Transform'); curFrame().cels[l.id] = f(curFrame().cels[l.id]); }
  else { applyFloat(); store.commit('Transform canvas'); for (const a of p.anims) for (const fr of a.frames) for (const k of Object.keys(fr.cels)) fr.cels[k] = f(fr.cels[k]); }
  store.touch(); emit('transform:' + op);
}

// ---------- canvas / pixel utilities ----------
function mapAllCels(fn: (img: Img) => Img, nw: number, nh: number) {
  const p = store.p; for (const a of p.anims) for (const f of a.frames) for (const k of Object.keys(f.cels)) f.cels[k] = fn({ w: p.w, h: p.h, data: f.cels[k] }).data;
  p.w = nw; p.h = nh; ui.set({ sel: null, float: null });
}
export function resizeCanvasTo(nw: number, nh: number, ax = 0.5, ay = 0.5) {
  nw = clamp(Math.round(nw), 1, 512); nh = clamp(Math.round(nh), 1, 512); const p = store.p; if (nw < p.w || nh < p.h) if (!confirmDo('Shrinking the canvas will crop artwork outside the new bounds. Continue?')) return;
  applyFloat(); store.commit('Resize canvas'); const ox = Math.round((nw - p.w) * ax), oy = Math.round((nh - p.h) * ay); mapAllCels((i) => resizeCanvas(i, nw, nh, ox, oy), nw, nh); store.touch();
}
export function cropToContent() {
  const p = store.p; let u: ReturnType<typeof opaqueBBox> = null;
  for (const a of p.anims) for (const f of a.frames) { const b = opaqueBBox(compositeAny(f), p.w, p.h); if (b) u = u ? { x: Math.min(u.x, b.x), y: Math.min(u.y, b.y), w: Math.max(u.x + u.w, b.x + b.w) - Math.min(u.x, b.x), h: Math.max(u.y + u.h, b.y + b.h) - Math.min(u.y, b.y) } : b; }
  if (!u) return toast('Nothing to crop: the canvas is empty.', 'error'); applyFloat(); store.commit('Crop canvas'); const b = u; mapAllCels((i) => cropImg(i, b.x, b.y, b.w, b.h), b.w, b.h); store.touch();
}
const compositeAny = (f: Frame) => { const out = newData(store.p.w, store.p.h); for (const k of Object.keys(f.cels)) blit(out, store.p.w, store.p.h, f.cels[k], store.p.w, store.p.h, 0, 0); return out; };
export function cropToSelection() {
  const s = ui.get(); if (!s.sel) return toast('Make a selection first.', 'error'); const p = store.p; const b = maskBBox(s.sel, p.w, p.h); if (!b) return; applyFloat(); store.commit('Crop to selection'); mapAllCels((i) => cropImg(i, b.x, b.y, b.w, b.h), b.w, b.h); store.touch();
}
export function scaleCanvas(f: number) { if (store.p.w * f > 512 || store.p.h * f > 512) return toast('Maximum canvas size is 512px.', 'error'); applyFloat(); store.commit('Scale (nearest)'); mapAllCels((i) => scaleNN(i, f), store.p.w * f, store.p.h * f); store.touch(); }
export type Scope = 'cel' | 'frame' | 'anim' | 'all';
function forCels(scope: Scope, fn: (cel: Uint8ClampedArray) => void) {
  const p = store.p; const l = curLayer(); const frames = scope === 'cel' || scope === 'frame' ? [curFrame()] : scope === 'anim' ? curAnim().frames : p.anims.flatMap((a) => a.frames);
  for (const f of frames) for (const lay of p.layers) { if (lay.kind === 'group' || lay.kind === 'reference' || lay.locked) continue; if (scope === 'cel' && lay.id !== l?.id) continue; fn(store.own(f.cels, lay.id)); }
}
export function outlineOp(scope: Scope, diag: boolean) { applyFloat(); store.commit('Outline'); let n = 0; const c = hexToRgba(ui.get().color); forCels(scope, (cel) => { n += outline(cel, store.p.w, store.p.h, c, diag); }); store.touch(); toast(`Outline added (${n} pixels).`, 'ok'); }
export function cleanupOp(scope: Scope) { applyFloat(); store.commit('Cleanup'); let n = 0; forCels(scope, (cel) => { n += cleanupOrphans(cel, store.p.w, store.p.h); }); store.touch(); toast(`Removed ${n} orphan pixels.`, 'ok'); }
export function reduceOp(scope: Scope, n: number) { if (!confirmDo(`Reduce to the ${n} most used colours? Other colours snap to the nearest of them.`)) return; applyFloat(); store.commit('Reduce colours'); let keep: string[] = []; forCels(scope, (cel) => { keep = reduceCols(cel, n); }); if (keep.length) store.p.palette.colors = keep; store.touch(); }
export function snapOp(scope: Scope) { const pal = store.p.palette.colors.map(hexToRgba); if (!pal.length) return toast('Palette is empty.', 'error'); applyFloat(); store.commit('Snap to palette'); let n = 0; forCels(scope, (cel) => { n += mapToPalette(cel, pal); }); store.touch(); toast(`${n} pixels changed to palette colours.`, 'ok'); }
export function replaceOp(scope: Scope, from: string, to: string) { applyFloat(); store.commit('Replace colour'); let n = 0; const sel = ui.get().sel; forCels(scope, (cel) => { n += replaceColor(cel, hexToRgba(from), hexToRgba(to), scope === 'cel' ? sel : null); }); store.touch(); toast(`Replaced ${n} pixels.`, 'ok'); }

// ---------- palette ----------
export function paletteAdd(hex: string) { const pl = store.p.palette; if (pl.colors.includes(hex)) return; store.commit('Palette'); pl.colors.push(hex); store.touch(); emit('palette:add'); }
export function paletteRemove(i: number) { store.commit('Palette'); store.p.palette.colors.splice(i, 1); store.touch(); }
export function paletteSet(i: number, hex: string, inArt: boolean) { const old = store.p.palette.colors[i]; if (old === hex) return; store.commit('Palette'); if (inArt) { const sc = 'all'; forCels(sc, (cel) => replaceColor(cel, hexToRgba(old), hexToRgba(hex))); } store.p.palette.colors[i] = hex; store.touch(); }
export function paletteFromArt() { const m = new Map<string, number>(); for (const f of [curFrame()]) for (const l of store.p.layers) { const c = f.cels[l.id]; if (c) for (const [k, v] of countColors(c)) m.set(k.slice(0, 7), (m.get(k.slice(0, 7)) || 0) + v); } store.commit('Palette'); store.p.palette = { ...store.p.palette, name: 'From artwork', colors: [...m.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]) }; store.touch(); }
export function parsePalette(text: string): string[] {
  const out: string[] = []; for (const line of text.split(/\r?\n/)) { const t = line.trim(); if (!t || t.startsWith('#') && t.length !== 7 || /^(GIMP|Name|Columns|JASC|0100)/i.test(t)) continue; const h = t.match(/^#?([0-9a-f]{6})$/i); if (h) { out.push('#' + h[1].toLowerCase()); continue; } const g = t.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/); if (g) out.push(rgbaToHex([+g[1], +g[2], +g[3]])); } return [...new Set(out)];
}
export async function importPaletteFile(f: File) { const c = parsePalette(await f.text()); if (!c.length) return toast('No colours found. Supported: .gpl, .hex, JASC .pal', 'error'); store.commit('Import palette'); store.p.palette = { name: f.name.replace(/\.[^.]+$/, ''), colors: c, locked: false }; store.touch(); toast(`Imported ${c.length} colours.`, 'ok'); }
export function exportPalette(kind: 'gpl' | 'hex') {
  const pl = store.p.palette; const text = kind === 'hex' ? pl.colors.map((c) => c.slice(1)).join('\n') : `GIMP Palette\nName: ${pl.name}\nColumns: 8\n#\n` + pl.colors.map((c) => { const r = hexToRgba(c); return `${r[0]} ${r[1]} ${r[2]}\t${c}`; }).join('\n');
  downloadBlob(new Blob([text], { type: 'text/plain' }), `${pl.name}.${kind}`);
}
export function paletteAllowed(hex: string) { const pl = store.p.palette; if (pl.locked && !pl.colors.includes(hex.toLowerCase())) { toast('Palette is locked: this colour is not in the palette.', 'error'); return false; } return true; }

// ---------- project I/O ----------
export function newProjectNow(name: string, w: number, h: number) { store.load(newProject(name, clamp(w, 1, 512), clamp(h, 1, 512))); resetUIForProject(); ui.set({ modal: null }); emit('project:new'); }
export function confirmDiscard() { return !store.dirty || confirmDo('You have unsaved changes. Discard them?'); }
export function loadProject(p: Project, warnings: string[] = [], filename: string | null = null) { store.load(p, filename); resetUIForProject(); ui.set({ modal: null }); if (warnings.length) toast(`Opened with ${warnings.length} repair note(s): ${warnings[0]}`, 'info'); }
export async function openFile(file: File) {
  try { const { project, warnings } = deserialize(await file.text()); loadProject(project, warnings, file.name); emit('project:open'); toast(`Opened ${file.name}`, 'ok'); } catch (e) { toast(`Could not open file: ${(e as Error).message}`, 'error'); }
}
export function saveProject() { try { saveLocal(store.p); store.dirty = false; clearAutosave(); store.notify(); toast(`Saved "${store.p.name}" to browser storage.`, 'ok'); emit('project:save'); } catch (e) { toast(`Save failed: ${(e as Error).message}. Use Save As to download a file instead.`, 'error'); } }
export function saveAsFile() { downloadBlob(new Blob([serialize(store.p)], { type: 'application/json' }), `${store.p.name}.pmstudio.json`); store.dirty = false; store.notify(); emit('project:save'); toast('Project file downloaded.', 'ok'); }
export function loadSample(kind: 'knight' | 'mage' | 'practice') {
  if (!confirmDiscard()) return; store.load(kind === 'practice' ? newProject('Practice Canvas', 32, 32) : buildSampleProject(kind)); resetUIForProject(); ui.set({ modal: null }); emit('sample:load'); toast('Sample project loaded.', 'ok');
}
export const runAutosave = () => { if (store.dirty) autosave(store.p); };

// ---------- import ----------
export type ImportMode = 'project' | 'layer' | 'frames' | 'view';
export async function importImage(file: File, mode: ImportMode, o: { fw?: number; fh?: number; dir?: Dir } = {}) {
  let img: Img; try { img = await decodeImageFile(file); } catch { return toast('Unsupported or corrupt image file.', 'error'); }
  const p = store.p;
  if (mode === 'project') { store.load(newProject(file.name.replace(/\.[^.]+$/, ''), img.w, img.h)); const l = store.p.layers[0]; l.name = 'Character'; store.p.anims[0].frames[0].cels[l.id] = img.data.slice(); resetUIForProject(); emit('import:project'); }
  else if (mode === 'layer') {
    if (img.w > p.w || img.h > p.h) if (!confirmDo(`Image (${img.w}×${img.h}) is larger than the canvas (${p.w}×${p.h}); it will be cropped. Continue?`)) return;
    store.commit('Import image'); const l: Layer = { id: uid(), name: file.name.replace(/\.[^.]+$/, ''), visible: true, locked: false, alphaLock: false, opacity: 1, kind: 'normal', parent: null }; p.layers.push(l);
    for (const a of p.anims) for (const f of a.frames) f.cels[l.id] = newData(p.w, p.h); blit(curFrame().cels[l.id], p.w, p.h, img.data, img.w, img.h, 0, 0); store.touch(); ui.set({ layerId: l.id }); emit('import:layer');
  } else if (mode === 'frames') {
    const fw = o.fw || p.w, fh = o.fh || p.h; if (fw < 1 || fh < 1 || fw > img.w || fh > img.h) return toast('Frame size does not fit inside the image.', 'error'); if (fw !== p.w || fh !== p.h) { if (!confirmDo(`Canvas will be resized to ${fw}×${fh} to match the frame size. Continue?`)) return; }
    const cols = Math.floor(img.w / fw), rows = Math.floor(img.h / fh); const prog = cols * rows; ui.set({ busy: { label: 'Slicing sprite sheet', done: 0, total: prog } });
    const fresh = newProject(file.name.replace(/\.[^.]+$/, ''), fw, fh); fresh.palette = p.palette; const l = fresh.layers[0]; l.name = 'Character'; const a = fresh.anims[0]; a.frames = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const f = makeFrame(fresh, Math.round(1000 / a.fps)); f.cels[l.id] = cropImg(img, c * fw, r * fh, fw, fh).data; if (opaqueBBox(f.cels[l.id], fw, fh)) a.frames.push(f); ui.set({ busy: { label: 'Slicing sprite sheet', done: r * cols + c + 1, total: prog } }); }
    ui.set({ busy: null }); if (!a.frames.length) return toast('No non-empty frames found in the sheet.', 'error'); store.load(fresh); resetUIForProject(); emit('import:frames');
  } else if (mode === 'view') {
    const d = o.dir ?? 'front'; store.commit('Set reference'); const v = p.character.views[d]; v.img = img; v.ox = Math.max(0, Math.round((p.w - img.w) / 2)); v.oy = Math.max(0, p.h - img.h - 2); v.markers = {}; store.touch(); emit('ref:set');
  }
  ui.set({ modal: null }); toast(`Imported ${file.name} (${img.w}×${img.h}).`, 'ok');
}
export const imageDataToImgX = imageDataToImg; export const _r = rectMask; export const _d = DIRS;
