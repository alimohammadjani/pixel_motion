// Project store: copy-on-write undo/redo, versioned serialization, autosave, validation.
import { useSyncExternalStore } from 'react';
import { DIRS, PROJECT_VERSION, uid, type Anim, type Dir, type Frame, type Layer, type Project, type Rig, type View } from './types';
import { newData } from './pixels';
import { defaultEffect, normalizeEffect } from './effects';

export const DEFAULT_PALETTE = ['#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8', '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa'];

/** Clone plain data, sharing typed arrays by reference (cels are copy-on-write). */
export function cl<T>(v: T): T {
  if (v === null || typeof v !== 'object') return v;
  if (ArrayBuffer.isView(v)) return v;
  if (Array.isArray(v)) return v.map(cl) as unknown as T;
  const o: Record<string, unknown> = {}; for (const k in v) o[k] = cl((v as Record<string, unknown>)[k]); return o as T;
}
const emptyView = (name: string): View => ({ img: null, name, visible: true, opacity: 1, ox: 0, oy: 0, scale: 1, markers: {}, centerX: null, groundY: null });
export const emptyRig = (): Rig => ({ bones: [], parts: [] });
export const makeFrame = (p: { w: number; h: number; layers: Layer[] }, duration = 100): Frame => ({
  id: uid(), duration, cels: Object.fromEntries(p.layers.filter((l) => l.kind !== 'group').map((l) => [l.id, newData(p.w, p.h)])),
});
export function newProject(name = 'Untitled', w = 32, h = 32): Project {
  const layer: Layer = { id: uid(), name: 'Layer 1', visible: true, locked: false, alphaLock: false, opacity: 1, kind: 'normal', parent: null };
  const p: Project = {
    version: PROJECT_VERSION, name, w, h, created: Date.now(),
    palette: { name: 'PICO-8', colors: [...DEFAULT_PALETTE], locked: false }, layers: [layer], anims: [],
    character: { name: 'Character', views: { front: emptyView('Front'), back: emptyView('Back'), left: emptyView('Left'), right: emptyView('Right') }, rigs: { front: emptyRig(), back: emptyRig(), left: emptyRig(), right: emptyRig() } },
    rigClips: [], effectPresets: [],
    export: { layout: 'horizontal', columns: 4, padding: 0, spacing: 0, scale: 1, bg: 'transparent', preset: 'generic', metadata: true, includeBackground: false },
    ref3d: { depthHead: 1, depthTorso: 1, depthLegs: 1, round: true },
    assist: { provider: 'none', endpoint: 'http://localhost:11434', model: 'llama3.2' },
  };
  p.anims.push(newAnim(p, 'Animation 1'));
  return p;
}
export function newAnim(p: { w: number; h: number; layers: Layer[] }, name: string, dir: Dir | 'none' = 'none', fps = 10): Anim {
  return { id: uid(), name, fps, mode: 'loop', dir, frames: [makeFrame(p, Math.round(1000 / fps))], tags: [] };
}

// ---------- binary packing ----------
function toB64(u8: Uint8Array) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
function fromB64(s: string) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
export function rleEncode(src: Uint8Array): string {
  const pad = new Uint8Array(Math.ceil(src.length / 4) * 4); pad.set(src); const u = new Uint32Array(pad.buffer);
  const runs: number[] = []; let i = 0;
  while (i < u.length) { let j = i + 1; while (j < u.length && u[j] === u[i]) j++; runs.push(j - i, u[i]); i = j; }
  return toB64(new Uint8Array(new Uint32Array(runs).buffer));
}
export function rleDecode(s: string, n: number): Uint8Array {
  const b = fromB64(s); const runs = new Uint32Array(b.buffer, b.byteOffset, b.length / 4); const out = new Uint32Array(Math.ceil(n / 4)); let o = 0;
  for (let i = 0; i < runs.length; i += 2) { out.fill(runs[i + 1], o, o + runs[i]); o += runs[i]; }
  return new Uint8Array(out.buffer, 0, n).slice();
}
export function serialize(p: Project): string {
  return JSON.stringify({ app: 'PixelMotion Studio', ...p, version: PROJECT_VERSION }, (_k, v) => {
    if (v instanceof Uint8ClampedArray) return { $t: 'c', n: v.length, d: rleEncode(new Uint8Array(v.buffer, v.byteOffset, v.length)) };
    if (v instanceof Uint8Array) return { $t: 'u', n: v.length, d: rleEncode(v) };
    return v;
  });
}
export function deserialize(json: string): { project: Project; warnings: string[] } {
  const raw = JSON.parse(json, (_k, v) => {
    if (v && typeof v === 'object' && v.$t === 'c') return new Uint8ClampedArray(rleDecode(v.d, v.n).buffer);
    if (v && typeof v === 'object' && v.$t === 'u') return rleDecode(v.d, v.n);
    return v;
  });
  if (!raw || typeof raw.version !== 'number') throw new Error('Not a PixelMotion project file.');
  if (raw.version > PROJECT_VERSION) throw new Error(`Project format v${raw.version} is newer than this app (v${PROJECT_VERSION}).`);
  delete raw.app;
  const base = newProject(raw.name, raw.w, raw.h);
  const project: Project = {
    ...base, ...raw,
    character: { ...base.character, ...raw.character, views: { ...base.character.views, ...raw.character?.views }, rigs: { ...base.character.rigs, ...raw.character?.rigs } },
    export: { ...base.export, ...raw.export }, ref3d: { ...base.ref3d, ...raw.ref3d }, assist: { ...base.assist, ...raw.assist },
    effectPresets: Array.isArray(raw.effectPresets) ? raw.effectPresets : [],
  };
  return { project, warnings: validateProject(project) };
}
/** Detects missing assets / dangling references and repairs them. Returns human-readable warnings. */
export function validateProject(p: Project): string[] {
  const w: string[] = []; const layerIds = new Set(p.layers.map((l) => l.id));
  p.effectPresets = (p.effectPresets ?? []).map((e) => normalizeEffect(e));
  for (const l of p.layers) if (l.kind === 'effect') l.effect = normalizeEffect(l.effect, l.effect ?? defaultEffect());
  for (const a of p.anims) {
    if (!a.frames.length) { a.frames.push(makeFrame(p, Math.round(1000 / a.fps))); w.push(`Animation "${a.name}" had no frames; added an empty frame.`); }
    for (const f of a.frames) {
      for (const k of Object.keys(f.cels)) if (!layerIds.has(k)) { delete f.cels[k]; w.push(`Removed cel of missing layer in "${a.name}".`); }
      for (const l of p.layers) if (l.kind !== 'group') { const c = f.cels[l.id]; if (!c || c.length !== p.w * p.h * 4) { f.cels[l.id] = newData(p.w, p.h); if (c) w.push(`A cel in "${a.name}" had wrong dimensions and was reset.`); } }
      if (f.effects) for (const [id, settings] of Object.entries(f.effects)) {
        const layer = p.layers.find((l) => l.id === id);
        if (!layer || layer.kind !== 'effect') { delete f.effects[id]; w.push(`Removed orphan effect settings in "${a.name}".`); }
        else f.effects[id] = normalizeEffect(settings, layer.effect);
      }
    }
  }
  for (const c of p.rigClips) {
    const ids = new Set<string>();
    const savedEffects = (Array.isArray(c.effects) ? c.effects : []).filter((e) => e && typeof e === 'object' && e.settings);
    c.effects = savedEffects.map((e) => {
      let id = typeof e.id === 'string' && e.id ? e.id : uid();
      if (ids.has(id)) { id = uid(); w.push(`Duplicated effect id in clip "${c.name}" was replaced.`); } ids.add(id);
      return { id, enabled: e.enabled !== false, settings: normalizeEffect(e.settings) };
    });
  }
  for (const d of DIRS) {
    const v = p.character.views[d] ??= emptyView(d);
    if (v.img && v.img.data.length !== v.img.w * v.img.h * 4) { w.push(`Reference image for ${d} view is missing or corrupt.`); v.img = null; }
    const rig = p.character.rigs[d] ??= emptyRig(); rig.bones ??= []; rig.parts ??= [];
    const bones = new Set(rig.bones.map((b) => b.id));
    for (const part of rig.parts) if (part.bone && !bones.has(part.bone)) { part.bone = null; w.push(`Part "${part.name}" (${d}) referenced a missing bone and was detached.`); }
    const binding = rig.imageBinding;
    if (binding) {
      const pixelsValid = binding.pixels === undefined || binding.pixels instanceof Uint8ClampedArray && binding.pixels.length === binding.width * binding.height * 4;
      const dimensionsValid = binding.width > 0 && binding.height > 0 && binding.labels instanceof Uint8Array && binding.labels.length === binding.width * binding.height && (!binding.pixels || pixelsValid) && (!!binding.pixels || !!v.img && binding.width === v.img.w && binding.height === v.img.h);
      const valid = dimensionsValid && pixelsValid && Array.isArray(binding.bones) && binding.bones.length > 0 && binding.bones.length <= 255 && binding.bones.every((id) => bones.has(id));
      if (!valid) { rig.imageBinding = null; if (rig.source === 'image') rig.source = rig.parts.length ? 'parts' : undefined; w.push(`Image binding for ${d} view was invalid and has been removed; the source image and bones were kept.`); }
      else {
        binding.mode = binding.mode === 'rigid' ? 'rigid' : 'regions';
        let fixed = false; for (let i = 0; i < binding.labels.length; i++) if (binding.labels[i] > binding.bones.length) { binding.labels[i] = 0; fixed = true; }
        if (fixed) w.push(`Removed invalid region labels in the ${d} image binding.`);
      }
    }
    if (rig.source === 'image' && !rig.imageBinding) rig.source = rig.parts.length ? 'parts' : undefined;
    if (rig.source && rig.source !== 'image' && rig.source !== 'parts') rig.source = undefined;
    for (const c of p.rigClips) for (const k of Object.keys(c.tracks[d] || {})) {
      const id = k.startsWith('part:') ? k.slice(5) : k.split('.')[0];
      if (k.startsWith('part:') ? !rig.parts.some((x) => x.id === id) : !bones.has(id)) { delete c.tracks[d][k]; w.push(`Removed orphan track in clip "${c.name}" (${d}).`); }
    }
  }
  return w;
}

// ---------- the store ----------
export class Store {
  p: Project; version = 0; dirty = false; filename: string | null = null;
  undoStack: { p: Project; label: string }[] = []; redoStack: { p: Project; label: string }[] = [];
  private fresh = new WeakSet<object>(); private ls = new Set<() => void>();
  constructor(p: Project) { this.p = p; }
  subscribe = (f: () => void) => { this.ls.add(f); return () => { this.ls.delete(f); }; };
  getVersion = () => this.version;
  notify() { this.version++; this.ls.forEach((f) => f()); }
  private raf = false;
  /** Coalesces rapid notifications (pointer-move strokes) into one per animation frame. */
  soft() { this.dirty = true; if (this.raf) return; this.raf = true; const run = () => { this.raf = false; this.notify(); }; if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else run(); }
  /** Call BEFORE mutating. Snapshots structure (cels are shared copy-on-write). */
  commit(label = 'Edit') {
    this.undoStack.push({ p: cl(this.p), label }); if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = []; this.fresh = new WeakSet(); this.dirty = true;
  }
  touch() { this.dirty = true; this.notify(); }
  /** Returns a writable typed array for owner[key], copying it if it is shared with an undo snapshot. */
  own<T extends Uint8Array | Uint8ClampedArray = Uint8ClampedArray>(owner: Record<string, unknown>, key: string): T {
    let a = owner[key] as T; if (!this.fresh.has(a)) { a = a.slice() as T; owner[key] = a; this.fresh.add(a); } return a;
  }
  undo() { const s = this.undoStack.pop(); if (!s) return null; this.redoStack.push({ p: cl(this.p), label: s.label }); this.p = s.p; this.fresh = new WeakSet(); this.dirty = true; this.notify(); return s.label; }
  redo() { const s = this.redoStack.pop(); if (!s) return null; this.undoStack.push({ p: cl(this.p), label: s.label }); this.p = s.p; this.fresh = new WeakSet(); this.dirty = true; this.notify(); return s.label; }
  load(p: Project, filename: string | null = null) { this.p = p; this.undoStack = []; this.redoStack = []; this.dirty = false; this.filename = filename; this.fresh = new WeakSet(); this.notify(); }
}
export const store = new Store(newProject());
export function useProject(): Project { useSyncExternalStore(store.subscribe, store.getVersion); return store.p; }
export function useStoreMeta() { useSyncExternalStore(store.subscribe, store.getVersion); return { dirty: store.dirty, canUndo: store.undoStack.length > 0, canRedo: store.redoStack.length > 0, undoLabel: store.undoStack.at(-1)?.label, redoLabel: store.redoStack.at(-1)?.label }; }

// ---------- local persistence ----------
interface IndexEntry { name: string; ts: number }
const readIndex = (): IndexEntry[] => { try { return JSON.parse(localStorage.getItem('pm.index') || '[]'); } catch { return []; } };
export const listProjects = readIndex;
export function saveLocal(p: Project): void {
  const key = 'pm.proj.' + p.name; const prev = localStorage.getItem(key);
  if (prev) { try { localStorage.setItem('pm.bak.' + p.name, prev); } catch { /* backup is best-effort */ } }
  localStorage.setItem(key, serialize(p));
  const idx = readIndex().filter((e) => e.name !== p.name); idx.unshift({ name: p.name, ts: Date.now() });
  localStorage.setItem('pm.index', JSON.stringify(idx.slice(0, 20)));
}
export function loadLocal(name: string, backup = false) {
  const s = localStorage.getItem((backup ? 'pm.bak.' : 'pm.proj.') + name); if (!s) throw new Error(`Project "${name}" was not found in browser storage.`); return deserialize(s);
}
export const hasBackup = (name: string) => !!localStorage.getItem('pm.bak.' + name);
export function deleteLocal(name: string) { localStorage.removeItem('pm.proj.' + name); localStorage.removeItem('pm.bak.' + name); localStorage.setItem('pm.index', JSON.stringify(readIndex().filter((e) => e.name !== name))); }
export function autosave(p: Project) { try { localStorage.setItem('pm.auto', JSON.stringify({ ts: Date.now(), json: serialize(p) })); return true; } catch { return false; } }
export function readAutosave(): { ts: number; json: string } | null { try { const s = localStorage.getItem('pm.auto'); return s ? JSON.parse(s) : null; } catch { return null; } }
export const clearAutosave = () => localStorage.removeItem('pm.auto');
