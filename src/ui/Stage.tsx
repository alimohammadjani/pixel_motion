// Zoom/pan canvas with integer zoom, checkerboard, pixel grid, rulers. Draw callbacks work in image space.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Btn } from './kit';
import { hoverInfo } from '../app/ui';

export interface PtrEvt { type: 'down' | 'move' | 'up' | 'dbl'; x: number; y: number; ix: number; iy: number; button: number; shift: boolean; ctrl: boolean; alt: boolean }
export const LEVELS = [0.25, 0.5, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48, 64];
const pool = new Map<string, HTMLCanvasElement>();
/** Draws RGBA data with nearest-neighbour (no smoothing) at (x,y) in the current transform. */
export function drawData(ctx: CanvasRenderingContext2D, data: Uint8ClampedArray, w: number, h: number, x = 0, y = 0, alpha = 1) {
  const key = w + 'x' + h; let c = pool.get(key); if (!c) { c = document.createElement('canvas'); c.width = w; c.height = h; pool.set(key, c); }
  c.getContext('2d')!.putImageData(new ImageData(data as unknown as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  const a = ctx.globalAlpha; ctx.globalAlpha = a * alpha; ctx.imageSmoothingEnabled = false; ctx.drawImage(c, x, y); ctx.globalAlpha = a;
}
export const activeStage: { api: { zoomIn(): void; zoomOut(): void; fit(): void; actual(): void } | null } = { api: null };
const BG = { checker: '', dark: '#16171a', light: '#e8e8ec', green: '#2c6b4a' };
interface Props {
  w: number; h: number; draw: (ctx: CanvasRenderingContext2D, zoom: number) => void; overlay?: (ctx: CanvasRenderingContext2D, zoom: number) => void; deps: unknown[];
  onPointer?: (e: PtrEvt) => void; bg?: keyof typeof BG; grid?: boolean; rulers?: boolean; tile?: boolean; cursor?: string; fitKey?: string; children?: ReactNode; noBg?: boolean;
  redrawRef?: { current: (() => void) | null };
}
export default function Stage({ w, h, draw, overlay, deps, onPointer, bg = 'checker', grid = false, rulers = false, tile = false, cursor = 'crosshair', fitKey, children, noBg, redrawRef }: Props) {
  const wrap = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 400, h: 300 }); const [measured, setMeasured] = useState(false); const view = useRef({ zoom: 4, ox: 0, oy: 0, fitted: '' }); const [, bump] = useState(0);
  const space = useRef(false); const pan = useRef<{ x: number; y: number } | null>(null);
  if (redrawRef) redrawRef.current = () => bump((n) => n + 1);
  useLayoutEffect(() => { const el = wrap.current!; const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight }); setMeasured(true); return () => ro.disconnect(); }, []);
  const fit = useCallback(() => {
    const z = Math.min((size.w - 40) / w, (size.h - 40) / h); const lv = [...LEVELS].reverse().find((l) => l <= z) ?? LEVELS[0]; const v = view.current;
    v.zoom = lv; v.ox = Math.round((size.w - w * lv) / 2); v.oy = Math.round((size.h - h * lv) / 2); bump((n) => n + 1);
  }, [size.w, size.h, w, h]);
  useEffect(() => { const key = fitKey ?? `${w}x${h}`; if (measured && view.current.fitted !== key && size.w > 50) { view.current.fitted = key; fit(); } }, [fit, w, h, fitKey, size.w, measured]);
  const zoomAt = useCallback((dir: number, cx = size.w / 2, cy = size.h / 2) => {
    const v = view.current; let i = LEVELS.findIndex((l) => l >= v.zoom - 1e-6); if (i < 0) i = LEVELS.length - 1; i = Math.max(0, Math.min(LEVELS.length - 1, i + dir)); const nz = LEVELS[i];
    const ix = (cx - v.ox) / v.zoom, iy = (cy - v.oy) / v.zoom; v.zoom = nz; v.ox = Math.round(cx - ix * nz); v.oy = Math.round(cy - iy * nz); bump((n) => n + 1);
  }, [size.w, size.h]);
  const api = useCallback(() => ({ zoomIn: () => zoomAt(1), zoomOut: () => zoomAt(-1), fit, actual: () => { const v = view.current; v.zoom = 1; v.ox = Math.round((size.w - w) / 2); v.oy = Math.round((size.h - h) / 2); bump((n) => n + 1); } }), [zoomAt, fit, size.w, size.h, w, h]);
  useEffect(() => { activeStage.api = api(); }, [api]);
  useEffect(() => {
    const dn = (e: KeyboardEvent) => { if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) { space.current = true; e.preventDefault(); } }; const up = (e: KeyboardEvent) => { if (e.code === 'Space') space.current = false; };
    window.addEventListener('keydown', dn); window.addEventListener('keyup', up); return () => { window.removeEventListener('keydown', dn); window.removeEventListener('keyup', up); };
  }, []);
  // ---- render ----
  useEffect(() => {
    const c = cv.current!; const dpr = window.devicePixelRatio || 1; c.width = size.w * dpr; c.height = size.h * dpr; const ctx = c.getContext('2d')!; const v = view.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#131417'; ctx.fillRect(0, 0, size.w, size.h);
    if (!noBg) {
      if (bg === 'checker') { const t = document.createElement('canvas'); t.width = t.height = 16; const tc = t.getContext('2d')!; tc.fillStyle = '#3a3b42'; tc.fillRect(0, 0, 16, 16); tc.fillStyle = '#2d2e34'; tc.fillRect(0, 0, 8, 8); tc.fillRect(8, 8, 8, 8); ctx.fillStyle = ctx.createPattern(t, 'repeat')!; }
      else ctx.fillStyle = BG[bg];
      ctx.fillRect(v.ox, v.oy, w * v.zoom, h * v.zoom);
    }
    ctx.save(); ctx.translate(v.ox, v.oy); ctx.scale(v.zoom, v.zoom); ctx.imageSmoothingEnabled = false;
    if (tile) { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { ctx.save(); ctx.translate(i * w, j * h); if (i || j) ctx.globalAlpha = 0.45; draw(ctx, v.zoom); ctx.restore(); } } else draw(ctx, v.zoom);
    overlay?.(ctx, v.zoom); ctx.restore();
    if (grid && v.zoom >= 6) { ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; ctx.beginPath(); for (let x = 0; x <= w; x++) { const X = Math.round(v.ox + x * v.zoom) + 0.5; ctx.moveTo(X, v.oy); ctx.lineTo(X, v.oy + h * v.zoom); } for (let y = 0; y <= h; y++) { const Y = Math.round(v.oy + y * v.zoom) + 0.5; ctx.moveTo(v.ox, Y); ctx.lineTo(v.ox + w * v.zoom, Y); } ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.strokeRect(v.ox - 0.5, v.oy - 0.5, w * v.zoom + 1, h * v.zoom + 1);
    if (rulers) {
      ctx.fillStyle = 'rgba(20,21,24,0.92)'; ctx.fillRect(0, 0, size.w, 16); ctx.fillRect(0, 0, 16, size.h); ctx.fillStyle = '#9a9ca6'; ctx.strokeStyle = '#555'; ctx.font = '9px monospace';
      const step = [1, 2, 4, 8, 16, 32, 64, 128].find((s) => s * v.zoom >= 36) ?? 128;
      for (let x = 0; x <= w; x += step) { const X = Math.round(v.ox + x * v.zoom) + 0.5; ctx.beginPath(); ctx.moveTo(X, 10); ctx.lineTo(X, 16); ctx.stroke(); ctx.fillText(String(x), X + 2, 9); }
      for (let y = 0; y <= h; y += step) { const Y = Math.round(v.oy + y * v.zoom) + 0.5; ctx.beginPath(); ctx.moveTo(10, Y); ctx.lineTo(16, Y); ctx.stroke(); ctx.fillText(String(y), 1, Y - 2); }
    }
  });
  // deps intentionally drive redraw through the effect above (no dependency array) -> cheap scheduling guard:
  void deps;
  // ---- pointer ----
  const toImg = (e: React.PointerEvent | React.WheelEvent) => { const r = cv.current!.getBoundingClientRect(); const v = view.current; const x = (e.clientX - r.left - v.ox) / v.zoom, y = (e.clientY - r.top - v.oy) / v.zoom; return { x, y, ix: Math.floor(x), iy: Math.floor(y) }; };
  const mk = (type: PtrEvt['type'], e: React.PointerEvent | React.MouseEvent): PtrEvt => ({ type, ...toImg(e as React.PointerEvent), button: (e as React.PointerEvent).button, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });
  const onDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    if (e.button === 1 || space.current || (e.altKey && e.button === 0 && !onPointer)) { pan.current = { x: e.clientX, y: e.clientY }; return; }
    onPointer?.(mk('down', e));
  };
  const onMove = (e: React.PointerEvent) => {
    if (pan.current) { const v = view.current; v.ox += e.clientX - pan.current.x; v.oy += e.clientY - pan.current.y; pan.current = { x: e.clientX, y: e.clientY }; bump((n) => n + 1); return; }
    const p = toImg(e); hoverInfo.x = p.ix; hoverInfo.y = p.iy; hoverInfo.subs.forEach((f) => f()); onPointer?.(mk('move', e));
  };
  const onUp = (e: React.PointerEvent) => { if (pan.current) { pan.current = null; return; } onPointer?.(mk('up', e)); };
  useEffect(() => {
    const el = cv.current!; const wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top); }; el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
  }, [zoomAt]);
  const z = view.current.zoom;
  return (
    <div ref={wrap} className="relative flex-1 min-h-0 min-w-0 overflow-hidden" onPointerEnter={() => (activeStage.api = api())}>
      <canvas ref={cv} style={{ width: size.w, height: size.h, cursor: pan.current || space.current ? 'grab' : cursor, touchAction: 'none' }} className="block"
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onDoubleClick={(e) => onPointer?.(mk('dbl', e))} onContextMenu={(e) => e.preventDefault()} />
      <div className="absolute right-2 bottom-2 flex items-center gap-1 rounded bg-black/60 border border-white/10 p-1">
        <Btn small icon="minus" title="Zoom out (-)" onClick={() => zoomAt(-1)} /><span className="text-[11px] text-zinc-300 w-12 text-center tabular-nums">{Math.round(z * 100)}%</span>
        <Btn small icon="plus" title="Zoom in (=)" onClick={() => zoomAt(1)} /><Btn small icon="fit" title="Fit to screen (0)" onClick={fit} /><Btn small title="Actual pixel size 1:1 (1)" onClick={() => api().actual()}>1:1</Btn>
      </div>
      {children}
    </div>
  );
}
