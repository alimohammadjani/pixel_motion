// Transient UI state (tools, selection, panels, language, progress) + event bus used by interactive lessons.
import { useSyncExternalStore } from 'react';
import type { Dir, Img, PoseVal } from '../core/types';
import type { Issue } from '../core/checks';

export type Tool = 'pencil' | 'eraser' | 'picker' | 'fill' | 'line' | 'rect' | 'rectFill' | 'ellipse' | 'ellipseFill' | 'selRect' | 'selPoly' | 'selLasso' | 'wand' | 'move' | 'replace';
export type WS = 'pixel' | 'character' | 'rigging' | 'animation' | 'effects' | 'ref3d' | 'learn';
export type Modal = null | 'new' | 'open' | 'export' | 'import' | 'settings' | 'search' | 'welcome' | 'shortcuts' | 'about';
export interface Floating { img: Img; x: number; y: number; src: Uint8Array | null }
export interface Toast { id: number; msg: string; kind: 'info' | 'ok' | 'error' }
export interface UIState {
  ws: WS; tool: Tool; color: string; color2: string; recent: string[]; brush: number; dither: number; symX: boolean; symY: boolean; tile: boolean; pixelPerfect: boolean; contiguous: boolean; replaceAllFrames: boolean;
  grid: boolean; bg: 'checker' | 'dark' | 'light' | 'green'; rulers: boolean; refGhost: boolean;
  animId: string; frameIdx: number; layerId: string; range: [number, number]; playing: boolean; reverse: boolean; thumb: number;
  onion: { on: boolean; prev: number; next: number; opacity: number };
  sel: Uint8Array | null; float: Floating | null;
  dir: Dir; clipId: string | null; clipT: number; clipPlaying: boolean; effectPlaying: boolean; effectClipId: string | null; selBone: string | null; selPart: string | null; tempPose: Record<string, PoseVal>;
  issues: Issue[] | null; showIssues: boolean; panelW: number; timelineH: number; tab: string;
  modal: Modal; toasts: Toast[]; busy: { label: string; done: number; total: number } | null;
  lang: 'fa' | 'en'; completed: string[]; lessonId: string | null; lessonStarts: Record<string, number>; lessonTicks: Record<string, boolean[]>; welcomed: boolean;
}
const PERSIST: (keyof UIState)[] = ['ws', 'color', 'color2', 'recent', 'brush', 'pixelPerfect', 'grid', 'bg', 'rulers', 'onion', 'panelW', 'timelineH', 'lang', 'completed', 'welcomed', 'thumb', 'tab'];
const initial: UIState = {
  ws: 'pixel', tool: 'pencil', color: '#ff004d', color2: '#000000', recent: [], brush: 1, dither: 0, symX: false, symY: false, tile: false, pixelPerfect: true, contiguous: true, replaceAllFrames: false,
  grid: true, bg: 'checker', rulers: false, refGhost: false, animId: '', frameIdx: 0, layerId: '', range: [0, 0], playing: false, reverse: false, thumb: 2,
  onion: { on: false, prev: 1, next: 1, opacity: 0.4 }, sel: null, float: null,
  dir: 'front', clipId: null, clipT: 0, clipPlaying: false, effectPlaying: false, effectClipId: null, selBone: null, selPart: null, tempPose: {},
  issues: null, showIssues: true, panelW: 300, timelineH: 270, tab: 'tool', modal: null, toasts: [], busy: null,
  lang: 'fa', completed: [], lessonId: null, lessonStarts: {}, lessonTicks: {}, welcomed: false,
};
let state: UIState = { ...initial };
try { const saved = JSON.parse(localStorage.getItem('pm.ui') || '{}'); for (const k of PERSIST) if (saved[k] !== undefined) (state as unknown as Record<string, unknown>)[k] = saved[k]; } catch { /* ignore corrupt prefs */ }
const subs = new Set<() => void>(); let saveT: ReturnType<typeof setTimeout> | undefined;
const flush = () => { try { localStorage.setItem('pm.ui', JSON.stringify(Object.fromEntries(PERSIST.map((k) => [k, state[k]])))); } catch { /* quota */ } };
if (typeof window !== 'undefined') { window.addEventListener('pagehide', flush); window.addEventListener('beforeunload', flush); }
export const ui = {
  get: () => state,
  set(patch: Partial<UIState>) {
    state = { ...state, ...patch }; subs.forEach((f) => f());
    clearTimeout(saveT); saveT = setTimeout(flush, 300);
  },
  sub: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
};
export const useUI = (): UIState => useSyncExternalStore(ui.sub, ui.get);

let tid = 1;
export function toast(msg: string, kind: Toast['kind'] = 'info') {
  const id = tid++; ui.set({ toasts: [...ui.get().toasts, { id, msg, kind }].slice(-4) });
  setTimeout(() => ui.set({ toasts: ui.get().toasts.filter((t) => t.id !== id) }), kind === 'error' ? 6000 : 3000);
}
// ---- event bus (lesson steps complete when the app emits the matching event) ----
const seen = new Map<string, number>(); let evVer = 0; const evSubs = new Set<() => void>();
export const emit = (name: string) => { seen.set(name, Date.now()); evVer++; evSubs.forEach((f) => f()); };
export function useEvents() { useSyncExternalStore((f) => { evSubs.add(f); return () => { evSubs.delete(f); }; }, () => evVer); return seen; }
export const hoverInfo = { x: 0, y: 0, subs: new Set<() => void>() };
