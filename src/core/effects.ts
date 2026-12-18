import { blit, compositeFrame, hexToRgba, newData } from './pixels';
import { uid, type Anim, type ClipEffect, type EffectKind, type EffectSettings, type Frame, type Img, type Layer, type Project } from './types';

export const EFFECT_KINDS: { id: EffectKind; name: string; description: string }[] = [
  { id: 'glow', name: 'Glow', description: 'A soft coloured halo around the visible artwork.' },
  { id: 'sparkles', name: 'Sparkles', description: 'Twinkling pixel stars around the character.' },
  { id: 'smoke', name: 'Smoke', description: 'Soft rising puffs with a gentle sideways drift.' },
  { id: 'flash', name: 'Hit Flash', description: 'A bright impact silhouette and radial flash.' },
  { id: 'speedLines', name: 'Speed Lines', description: 'Animated radial lines for movement and impact.' },
  { id: 'magic', name: 'Magic Burst', description: 'A rotating arcane ring, rays, and orbiting motes.' },
];

export const BUILTIN_EFFECTS: EffectSettings[] = [
  { id: 'builtin:glow', name: 'Soft Glow', kind: 'glow', color: '#70d6ff', secondary: '#ffffff', intensity: 0.75, speed: 0.5, density: 0.5, size: 5, seed: 11 },
  { id: 'builtin:sparkles', name: 'Sparkles', kind: 'sparkles', color: '#ffe66d', secondary: '#ffffff', intensity: 0.9, speed: 1, density: 0.55, size: 3, seed: 23 },
  { id: 'builtin:smoke', name: 'Smoke', kind: 'smoke', color: '#a8b0bd', secondary: '#e5e7eb', intensity: 0.55, speed: 0.65, density: 0.5, size: 8, seed: 37 },
  { id: 'builtin:flash', name: 'Hit Flash', kind: 'flash', color: '#ffffff', secondary: '#ff5964', intensity: 1, speed: 1.4, density: 0.5, size: 5, seed: 41 },
  { id: 'builtin:speedLines', name: 'Speed Lines', kind: 'speedLines', color: '#ffffff', secondary: '#70d6ff', intensity: 0.8, speed: 1.2, density: 0.6, size: 4, seed: 53 },
  { id: 'builtin:magic', name: 'Magic Burst', kind: 'magic', color: '#c77dff', secondary: '#70d6ff', intensity: 0.9, speed: 0.8, density: 0.65, size: 6, seed: 67 },
];

export function defaultEffect(kind: EffectKind = 'glow'): EffectSettings {
  const preset = BUILTIN_EFFECTS.find((e) => e.kind === kind) ?? BUILTIN_EFFECTS[0];
  return { ...preset, id: `effect:${Math.random().toString(36).slice(2, 10)}`, name: EFFECT_KINDS.find((e) => e.id === kind)?.name ?? 'Effect' };
}

/** Create a visibly distinct, unsaved draft; applying it remains a separate explicit action. */
export function freshEffectDraft(kind: EffectKind, usedNames: Iterable<string>, serial = 1): { draft: EffectSettings; nextSerial: number } {
  const draft = defaultEffect(kind), used = new Set(usedNames), base = draft.name;
  let n = Math.max(1, Math.floor(Number.isFinite(serial) ? serial : 1));
  do { draft.name = `${base} ${n++}`; } while (used.has(draft.name));
  return { draft, nextSerial: n };
}

export function normalizeEffect(e: Partial<EffectSettings> | undefined, fallback = defaultEffect()): EffectSettings {
  const kind = EFFECT_KINDS.some((k) => k.id === e?.kind) ? e!.kind as EffectKind : fallback.kind;
  const num = (v: unknown, d: number, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
  const color = (v: unknown, d: string) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d;
  return {
    id: typeof e?.id === 'string' && e.id ? e.id : fallback.id,
    name: typeof e?.name === 'string' && e.name.trim() ? e.name.slice(0, 80) : fallback.name,
    kind,
    color: color(e?.color, fallback.color), secondary: color(e?.secondary, fallback.secondary),
    intensity: num(e?.intensity, fallback.intensity, 0, 1), speed: num(e?.speed, fallback.speed, 0, 5),
    density: num(e?.density, fallback.density, 0, 1), size: num(e?.size, fallback.size, 1, 32),
    seed: Math.floor(num(e?.seed, fallback.seed, 0, 0x7fffffff)),
  };
}

/** Small deterministic PRNG: the same seed and time always produce the same pixels. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const fract = (v: number) => v - Math.floor(v);

function blend(data: Uint8ClampedArray, w: number, h: number, x: number, y: number, rgba: number[], alpha: number, additive = false) {
  x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= w || y >= h || alpha <= 0) return;
  const i = (y * w + x) * 4, a = clamp(alpha) * (rgba[3] ?? 255) / 255, da = data[i + 3] / 255;
  if (additive) {
    const oa = clamp(da + a); if (oa <= 0) return;
    for (let c = 0; c < 3; c++) data[i + c] = Math.round(Math.min(255, data[i + c] * da + rgba[c] * a) / oa);
    data[i + 3] = Math.round(oa * 255); return;
  }
  const oa = a + da * (1 - a); if (oa <= 0) return;
  for (let c = 0; c < 3; c++) data[i + c] = Math.round((rgba[c] * a + data[i + c] * da * (1 - a)) / oa);
  data[i + 3] = Math.round(oa * 255);
}
function disc(data: Uint8ClampedArray, w: number, h: number, cx: number, cy: number, r: number, rgba: number[], alpha: number, soft = false, additive = false) {
  const rr = Math.max(0.5, r), reach = Math.ceil(rr + (soft ? 2 : 0));
  for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++) for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy); if (d > rr + (soft ? 2 : 0)) continue;
    const fall = soft ? clamp(1 - d / (rr + 1)) ** 2 : d <= rr ? 1 : clamp(rr + 0.5 - d);
    blend(data, w, h, x, y, rgba, alpha * fall, additive);
  }
}
function line(data: Uint8ClampedArray, w: number, h: number, x0: number, y0: number, x1: number, y1: number, rgba: number[], alpha: number, width = 1, additive = false) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5));
  for (let i = 0; i <= steps; i++) { const t = i / steps; disc(data, w, h, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, width / 2, rgba, alpha, false, additive); }
}
function star(data: Uint8ClampedArray, w: number, h: number, x: number, y: number, r: number, rgba: number[], alpha: number) {
  disc(data, w, h, x, y, Math.max(0.7, r * 0.22), rgba, alpha, false, true);
  line(data, w, h, x - r, y, x + r, y, rgba, alpha * 0.85, 1, true); line(data, w, h, x, y - r, x, y + r, rgba, alpha * 0.85, 1, true);
  if (r >= 3) { line(data, w, h, x - r * 0.45, y - r * 0.45, x + r * 0.45, y + r * 0.45, rgba, alpha * 0.45, 1, true); line(data, w, h, x + r * 0.45, y - r * 0.45, x - r * 0.45, y + r * 0.45, rgba, alpha * 0.45, 1, true); }
}
function sourceBounds(source: Img | null, w: number, h: number) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, count = 0;
  if (source && source.w === w && source.h === h) for (let i = 0; i < w * h; i++) if (source.data[i * 4 + 3] > 20) {
    const x = i % w, y = Math.floor(i / w); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); count++;
  }
  return count ? { x0, y0, x1, y1, cx: (x0 + x1 + 1) / 2, cy: (y0 + y1 + 1) / 2, w: x1 - x0 + 1, h: y1 - y0 + 1 } : { x0: w * 0.2, y0: h * 0.15, x1: w * 0.8 - 1, y1: h * 0.85 - 1, cx: w / 2, cy: h / 2, w: w * 0.6, h: h * 0.7 };
}

/** Renders one transparent RGBA effect cel. time is in seconds; source is the artwork below the layer. */
export function renderEffect(settings: EffectSettings, w: number, h: number, time = 0, source: Img | null = null): Img {
  const e = normalizeEffect(settings), data = newData(w, h), out = { w, h, data };
  const primary = hexToRgba(e.color), secondary = hexToRgba(e.secondary), rnd = random(e.seed * 997 + 17);
  const b = sourceBounds(source, w, h), t = Math.max(0, time) * e.speed, intensity = e.intensity;
  if (intensity <= 0 || w <= 0 || h <= 0) return out;

  if (e.kind === 'glow') {
    const radius = Math.max(1, Math.round(e.size * (0.5 + e.density * 0.5)));
    const alpha = new Float32Array(w * h);
    if (source && source.w === w && source.h === h) for (let i = 0; i < w * h; i++) alpha[i] = source.data[i * 4 + 3] / 255;
    else disc(data, w, h, b.cx, b.cy, Math.min(b.w, b.h) * 0.22, primary, intensity * 0.35, true, true);
    // Two separable box passes approximate a soft Gaussian while remaining deterministic and fast.
    let a = alpha, c = new Float32Array(w * h);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let sum = 0, n = 0; for (let k = -radius; k <= radius; k++) { const xx = x + k; if (xx >= 0 && xx < w) { sum += a[y * w + xx]; n++; } } c[y * w + x] = sum / n;
      }
      [a, c] = [c, a];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let sum = 0, n = 0; for (let k = -radius; k <= radius; k++) { const yy = y + k; if (yy >= 0 && yy < h) { sum += a[yy * w + x]; n++; } } c[y * w + x] = sum / n;
      }
      [a, c] = [c, a];
    }
    const pulse = 0.88 + 0.12 * Math.sin(t * Math.PI * 2 + e.seed * 0.37);
    for (let i = 0; i < w * h; i++) { const core = source?.data[i * 4 + 3] ?? 0; const alphaValue = clamp(a[i] * 1.9 - core / 255 * 0.35) * intensity * pulse; if (alphaValue > 0.005) blend(data, w, h, i % w, Math.floor(i / w), primary, alphaValue, true); }
  } else if (e.kind === 'sparkles') {
    const count = Math.round(3 + e.density * 24);
    for (let i = 0; i < count; i++) {
      const px = b.x0 + rnd() * b.w, py = b.y0 + rnd() * b.h, phase = rnd(), twinkle = Math.max(0, Math.sin((t * 1.7 + phase) * Math.PI * 2));
      const r = (0.8 + rnd() * e.size * 0.65) * (0.35 + twinkle * 0.65);
      star(data, w, h, px, py - fract(t * 0.08 + phase) * 2, r, rnd() > 0.7 ? secondary : primary, intensity * twinkle);
    }
  } else if (e.kind === 'smoke') {
    const count = Math.round(4 + e.density * 18);
    for (let i = 0; i < count; i++) {
      const phase = rnd(), life = fract(t * (0.12 + rnd() * 0.08) + phase), spread = b.w * (0.25 + rnd() * 0.55);
      const x = b.cx + (rnd() - 0.5) * spread + Math.sin(life * 5 + phase * 8) * e.size * 0.35;
      const y = b.y1 - life * (b.h * 0.7 + e.size * 2), r = e.size * (0.35 + life * 0.9) * (0.65 + rnd() * 0.5);
      disc(data, w, h, x, y, r, i % 3 ? primary : secondary, intensity * Math.sin(life * Math.PI) * 0.32, true);
    }
  } else if (e.kind === 'flash') {
    const pulse = Math.max(0.15, 1 - fract(t * 0.7 + e.seed * 0.01));
    if (source && source.w === w && source.h === h) for (let i = 0; i < w * h; i++) {
      const a = source.data[i * 4 + 3] / 255; if (a > 0) blend(data, w, h, i % w, Math.floor(i / w), pulse > 0.55 ? primary : secondary, a * intensity * pulse, true);
    }
    const rays = Math.round(5 + e.density * 10);
    for (let i = 0; i < rays; i++) { const a = (i / rays) * Math.PI * 2 + rnd() * 0.15, r0 = Math.min(b.w, b.h) * 0.12, r1 = Math.max(w, h) * (0.25 + rnd() * 0.35); line(data, w, h, b.cx + Math.cos(a) * r0, b.cy + Math.sin(a) * r0, b.cx + Math.cos(a) * r1, b.cy + Math.sin(a) * r1, i % 2 ? primary : secondary, intensity * pulse * 0.65, 1 + e.size * 0.12, true); }
    disc(data, w, h, b.cx, b.cy, e.size * 1.4, primary, intensity * pulse * 0.65, true, true);
  } else if (e.kind === 'speedLines') {
    const count = Math.round(8 + e.density * 42), cx = b.cx, cy = b.cy;
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2, phase = fract(rnd() + t * (0.3 + rnd() * 0.25)), outer = Math.max(w, h) * 0.75;
      const r1 = outer * (0.45 + phase * 0.55), r0 = r1 - (w + h) * (0.08 + rnd() * 0.2);
      line(data, w, h, cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, i % 4 ? primary : secondary, intensity * Math.sin(phase * Math.PI) * 0.65, 0.7 + rnd() * Math.max(1, e.size * 0.25), true);
    }
  } else if (e.kind === 'magic') {
    const radius = Math.min(w, h) * (0.18 + e.size * 0.018), rot = t * 0.8 + e.seed;
    for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2; if (i % 3 !== 0) disc(data, w, h, b.cx + Math.cos(a + rot) * radius, b.cy + Math.sin(a + rot) * radius * 0.55, 0.8 + e.density, i % 2 ? primary : secondary, intensity * 0.8, false, true); }
    const rays = Math.round(4 + e.density * 8);
    for (let i = 0; i < rays; i++) { const a = i / rays * Math.PI * 2 - rot * 0.7, r = radius * (1.25 + 0.2 * Math.sin(t * 3 + i)); line(data, w, h, b.cx + Math.cos(a) * radius * 0.35, b.cy + Math.sin(a) * radius * 0.2, b.cx + Math.cos(a) * r, b.cy + Math.sin(a) * r * 0.6, i % 2 ? primary : secondary, intensity * 0.55, 1, true); }
    const count = Math.round(5 + e.density * 15);
    for (let i = 0; i < count; i++) { const a = rnd() * Math.PI * 2 + rot * (0.4 + rnd()), r = radius * (0.5 + rnd() * 0.9); star(data, w, h, b.cx + Math.cos(a) * r, b.cy + Math.sin(a) * r * 0.65, 1 + rnd() * e.size * 0.35, i % 2 ? primary : secondary, intensity * (0.45 + 0.55 * Math.sin(t * 4 + i) ** 2)); }
    disc(data, w, h, b.cx, b.cy, radius * 0.45, primary, intensity * 0.32, true, true);
  }
  return out;
}

/** Creates an independently editable effect instance on a rig clip's timeline. */
export function createClipEffect(settings: EffectSettings): ClipEffect {
  const e = normalizeEffect(settings);
  return { id: uid(), enabled: true, settings: { ...e, id: `effect:${uid()}` } };
}

/** Composites procedural clip effects over a posed rig on the exact same frame time. */
export function compositeEffectStack(base: Img, effects: readonly ClipEffect[] | undefined, time: number): Img {
  const out: Img = { w: base.w, h: base.h, data: base.data.slice() };
  for (const item of effects ?? []) {
    if (item.enabled === false) continue;
    const cel = renderEffect(item.settings, out.w, out.h, time, out);
    blit(out.data, out.w, out.h, cel.data, cel.w, cel.h, 0, 0);
  }
  return out;
}

/** Creates a real, topmost pixel layer and empty cels in every existing frame. */
export function createEffectLayer(p: Project, settings: EffectSettings): Layer {
  const e = normalizeEffect(settings);
  const layer: Layer = { id: uid(), name: e.name, visible: true, locked: false, alphaLock: false, opacity: 1, kind: 'effect', parent: null, effect: { ...e } };
  p.layers.push(layer);
  for (const a of p.anims) for (const f of a.frames) f.cels[layer.id] = newData(p.w, p.h);
  return layer;
}

/** Renders against artwork below the layer, avoiding feedback from the effect's previous cel. */
export function renderEffectCel(p: Project, f: Frame, layerId: string | null, settings: EffectSettings, time: number): Uint8ClampedArray {
  const exists = !!layerId && p.layers.some((l) => l.id === layerId);
  const base = compositeFrame(p, f, { beforeLayer: exists ? layerId! : undefined, includeBackground: true, includeReference: false });
  return renderEffect(settings, p.w, p.h, time, { w: p.w, h: p.h, data: base }).data;
}

/** Applies editable settings plus cached RGBA cels. Export/compositing needs no special effect code. */
export function applyEffect(p: Project, anim: Anim, layer: Layer, settings: EffectSettings, frameIndices: number[]): void {
  if (layer.kind !== 'effect') throw new Error('Effects can only be applied to an effect layer.');
  const e = normalizeEffect(settings); layer.effect = { ...e };
  const wanted = new Set(frameIndices.filter((i) => i >= 0 && i < anim.frames.length));
  anim.frames.forEach((f, i) => {
    if (!wanted.has(i)) return;
    f.effects ??= {}; f.effects[layer.id] = { ...e };
    f.cels[layer.id] = renderEffectCel(p, f, layer.id, e, i / Math.max(1, anim.fps));
  });
}

export function clearEffect(p: Project, anim: Anim, layerId: string, frameIndices: number[]): void {
  const wanted = new Set(frameIndices); anim.frames.forEach((f, i) => {
    if (!wanted.has(i)) return; f.cels[layerId] = newData(p.w, p.h);
    if (f.effects) { delete f.effects[layerId]; if (!Object.keys(f.effects).length) delete f.effects; }
  });
}

/** Non-mutating live preview, inserted at the same layer position as the eventual application. */
export function compositeEffectPreview(p: Project, f: Frame, layerId: string | null, settings: EffectSettings, time: number): Uint8ClampedArray {
  const existing = layerId ? p.layers.find((l) => l.id === layerId && l.kind === 'effect') : null;
  const id = existing?.id ?? '__effect_preview__';
  const cel = renderEffectCel(p, f, existing?.id ?? null, settings, time);
  const previewLayer: Layer = existing ?? { id, name: settings.name, visible: true, locked: false, alphaLock: false, opacity: 1, kind: 'effect', parent: null, effect: settings };
  const pp: Project = { ...p, layers: existing ? p.layers : [...p.layers, previewLayer] };
  const ff: Frame = { ...f, cels: { ...f.cels, [id]: cel } };
  return compositeFrame(pp, ff, { includeBackground: true, includeReference: false });
}
