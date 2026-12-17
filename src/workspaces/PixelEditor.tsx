import { useRef } from 'react';
import { store, useProject } from '../core/store';
import { applyPoints, compositeFrame, defaultPaint, ellipsePts, floodPts, getPx, hexToRgba, linePts, newImg, pixelPerfect, polyMask, rectMask, rectPts, replaceColor, rgbaToHex, tint, blit, type P, type PaintOpts } from '../core/pixels';
import { colorRegion } from '../core/segment';
import { applyFloat, curAnim, curFrame, curFrameIdx, curLayer, editableLayer, liftSelection, paletteAllowed, pickColor, setTool } from '../app/actions';
import { emit, toast, ui, useUI, type Tool } from '../app/ui';
import { pretty, keyFor } from '../app/shortcuts';
import Stage, { drawData, type PtrEvt } from '../ui/Stage';
import { Icon } from '../ui/kit';
import Timeline from '../ui/Timeline';
import RightPanel from './PixelPanels';
import { issueColor } from '../core/checks';

const TOOLS: [Tool, string, string, boolean?, boolean?][] = [
  ['pencil', 'pencil', 'Pencil'], ['eraser', 'eraser', 'Eraser'], ['picker', 'picker', 'Eyedropper'], ['fill', 'fill', 'Bucket fill'], ['line', 'line', 'Line'], ['rect', 'rect', 'Rectangle'], ['rectFill', 'rect', 'Filled rectangle', true],
  ['ellipse', 'ellipse', 'Ellipse'], ['ellipseFill', 'ellipse', 'Filled ellipse', true], ['selRect', 'select', 'Rectangle select', false, true], ['selPoly', 'poly', 'Polygon select', false, true], ['selLasso', 'lasso', 'Lasso select', false, true],
  ['wand', 'wand', 'Magic wand'], ['move', 'move', 'Move selection'], ['replace', 'replace', 'Color replace'],
];
interface Stroke { tool: Tool; base: Uint8ClampedArray; start: [number, number]; pts: P[]; lid: string; erase: boolean; color: [number, number, number, number]; changed: boolean; secondary: boolean }

export default function PixelEditor() {
  const p = useProject(); const s = useUI(); const stroke = useRef<Stroke | null>(null); const hov = useRef<[number, number] | null>(null); const redraw = useRef<(() => void) | null>(null);
  const poly = useRef<P[]>([]); const lasso = useRef<P[] | null>(null); const selBase = useRef<Uint8Array | null>(null); const selStart = useRef<[number, number] | null>(null); const drag = useRef<{ x: number; y: number } | null>(null);
  const anim = curAnim(), fi = curFrameIdx(), frame = curFrame();

  const draw = (ctx: CanvasRenderingContext2D) => {
    const st = ui.get(); const a = curAnim(), i = curFrameIdx(), f = a.frames[i];
    if (st.onion.on && !st.playing) {
      for (let k = st.onion.prev; k >= 1; k--) { const j = i - k; if (j >= 0) drawData(ctx, tint(compositeFrame(p, a.frames[j]), [255, 70, 90], 1), p.w, p.h, 0, 0, st.onion.opacity / (1 + (k - 1) * 0.6)); }
      for (let k = st.onion.next; k >= 1; k--) { const j = i + k; if (j < a.frames.length) drawData(ctx, tint(compositeFrame(p, a.frames[j]), [70, 220, 120], 1), p.w, p.h, 0, 0, st.onion.opacity / (1 + (k - 1) * 0.6)); }
    }
    let fr = f; const l = curLayer();
    if (st.float && l) { const tmp = f.cels[l.id].slice(); if (st.float.src) for (let q = 0; q < st.float.src.length; q++) if (st.float.src[q]) tmp[q * 4 + 3] = 0; blit(tmp, p.w, p.h, st.float.img.data, st.float.img.w, st.float.img.h, st.float.x, st.float.y); fr = { ...f, cels: { ...f.cels, [l.id]: tmp } }; }
    drawData(ctx, compositeFrame(p, fr, { includeReference: true, includeBackground: true }), p.w, p.h);
    if (st.refGhost) { const v = p.character.views[a.dir === 'none' ? 'front' : a.dir]; if (v.img) drawData(ctx, v.img.data, v.img.w, v.img.h, v.ox, v.oy, 0.35); }
  };
  const overlay = (ctx: CanvasRenderingContext2D, zoom: number) => {
    const st = ui.get(); const lw = 1.5 / zoom; ctx.lineWidth = lw;
    if (st.symX || st.symY) { ctx.strokeStyle = 'rgba(255,0,200,0.7)'; ctx.beginPath(); if (st.symX) { ctx.moveTo(p.w / 2, 0); ctx.lineTo(p.w / 2, p.h); } if (st.symY) { ctx.moveTo(0, p.h / 2); ctx.lineTo(p.w, p.h / 2); } ctx.stroke(); }
    const edges = (m: Uint8Array, dx: number, dy: number, w: number, h: number, W: number, color: string) => {
      ctx.strokeStyle = color; ctx.beginPath(); const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) { const X = x + dx, Y = y + dy; if (!at(x, y - 1)) { ctx.moveTo(X, Y); ctx.lineTo(X + 1, Y); } if (!at(x, y + 1)) { ctx.moveTo(X, Y + 1); ctx.lineTo(X + 1, Y + 1); } if (!at(x - 1, y)) { ctx.moveTo(X, Y); ctx.lineTo(X, Y + 1); } if (!at(x + 1, y)) { ctx.moveTo(X + 1, Y); ctx.lineTo(X + 1, Y + 1); } }
      ctx.stroke(); void W;
    };
    if (st.float) { const fl = st.float; const m = new Uint8Array(fl.img.w * fl.img.h); for (let q = 0; q < m.length; q++) m[q] = fl.img.data[q * 4 + 3] ? 1 : 0; edges(m, fl.x, fl.y, fl.img.w, fl.img.h, 0, '#ffd34d'); }
    else if (st.sel) edges(st.sel, 0, 0, p.w, p.h, 0, '#22d3ee');
    if (poly.current.length) { ctx.strokeStyle = '#22d3ee'; ctx.beginPath(); poly.current.forEach(([x, y], k) => (k ? ctx.lineTo(x + 0.5, y + 0.5) : ctx.moveTo(x + 0.5, y + 0.5))); if (hov.current) ctx.lineTo(hov.current[0] + 0.5, hov.current[1] + 0.5); ctx.stroke(); }
    if (lasso.current) { ctx.strokeStyle = '#22d3ee'; ctx.beginPath(); lasso.current.forEach(([x, y], k) => (k ? ctx.lineTo(x + 0.5, y + 0.5) : ctx.moveTo(x + 0.5, y + 0.5))); ctx.stroke(); }
    if (st.showIssues && st.issues) for (const is of st.issues) if (is.frame === fi && is.pixels.length) { ctx.fillStyle = issueColor(is.kind) + '88'; for (const [x, y] of is.pixels) ctx.fillRect(x, y, 1, 1); }
    if (hov.current && ['pencil', 'eraser', 'line', 'rect', 'rectFill', 'ellipse', 'ellipseFill'].includes(st.tool)) { const [x, y] = hov.current; const lo = -Math.floor((st.brush - 1) / 2); ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.strokeRect(x + lo, y + lo, st.brush, st.brush); }
  };
  const rd = () => redraw.current?.();

  const onPointer = (e: PtrEvt) => {
    const st = ui.get(); const tool = st.tool; const w = p.w, h = p.h; const inb = e.ix >= 0 && e.iy >= 0 && e.ix < w && e.iy < h;
    hov.current = [e.ix, e.iy];
    if (e.type === 'move' && !stroke.current && !selStart.current && !drag.current && !lasso.current) { if (poly.current.length || ['pencil', 'eraser', 'line', 'rect', 'rectFill', 'ellipse', 'ellipseFill'].includes(tool)) rd(); return; }
    // ----- selection tools -----
    const finishSel = (m: Uint8Array) => {
      const base = selBase.current; let out = m; if (base && (e.shift || e.alt)) { out = base.slice(); for (let q = 0; q < m.length; q++) if (m[q]) out[q] = e.alt ? 0 : 1; }
      ui.set({ sel: out.some((v) => v) ? out : null }); emit('select');
    };
    if (tool === 'selRect') {
      if (e.type === 'down' && e.button === 0) { applyFloat(); selStart.current = [e.ix, e.iy]; selBase.current = ui.get().sel; }
      else if (selStart.current && (e.type === 'move' || e.type === 'up')) { finishSel(rectMask(w, h, selStart.current[0], selStart.current[1], e.ix, e.iy)); if (e.type === 'up') { selStart.current = null; } }
      return;
    }
    if (tool === 'selLasso') {
      if (e.type === 'down' && e.button === 0) { applyFloat(); lasso.current = [[e.ix, e.iy]]; selBase.current = ui.get().sel; }
      else if (lasso.current && e.type === 'move') { lasso.current.push([e.ix, e.iy]); rd(); }
      else if (lasso.current && e.type === 'up') { finishSel(polyMask(w, h, lasso.current)); lasso.current = null; }
      return;
    }
    if (tool === 'selPoly') {
      if (e.type === 'down' && e.button === 0) { applyFloat(); const pts = poly.current; if (pts.length >= 3 && Math.hypot(e.ix - pts[0][0], e.iy - pts[0][1]) < 1.5) { selBase.current = ui.get().sel; finishSel(polyMask(w, h, pts)); poly.current = []; } else { if (!pts.length) selBase.current = ui.get().sel; pts.push([e.ix, e.iy]); } rd(); }
      else if (e.type === 'dbl' && poly.current.length >= 3) { finishSel(polyMask(w, h, poly.current)); poly.current = []; }
      return;
    }
    if (tool === 'wand') {
      if (e.type === 'down' && inb) { applyFloat(); const l = curLayer(); if (!l) return; const img = { w, h, data: frame.cels[l.id] }; const m = colorRegion(img, e.ix, e.iy, st.contiguous, 0); selBase.current = ui.get().sel; finishSel(m); }
      return;
    }
    if (tool === 'move') {
      if (e.type === 'down' && e.button === 0) { if (!ui.get().float && !liftSelection()) return; drag.current = { x: e.ix, y: e.iy }; }
      else if (drag.current && e.type === 'move') { const f = ui.get().float; if (f) { const dx = e.ix - drag.current.x, dy = e.iy - drag.current.y; if (dx || dy) { drag.current = { x: e.ix, y: e.iy }; ui.set({ float: { ...f, x: f.x + dx, y: f.y + dy } }); } } }
      else if (drag.current && e.type === 'up') drag.current = null;
      return;
    }
    if (tool === 'picker') {
      if (e.type === 'down' && inb) { const c = getPx(compositeFrame(p, frame, { includeReference: false }), w, e.ix, e.iy); if (!c[3]) return toast('That pixel is transparent. Use the Eraser to draw transparency.', 'info'); pickColor(rgbaToHex(c), e.button === 2); emit('picker'); }
      return;
    }
    // ----- painting tools -----
    const color2 = e.button === 2; const hex = color2 ? st.color2 : st.color; const erase = tool === 'eraser';
    const mkOpts = (l: { alphaLock: boolean }, c: [number, number, number, number], er: boolean, sel: Uint8Array | null): PaintOpts => ({ ...defaultPaint(c), erase: er, size: st.brush, symX: st.symX, symY: st.symY, wrap: st.tile, sel, alphaLock: l.alphaLock, dither: st.dither });
    if (e.type === 'down' && (e.button === 0 || e.button === 2)) {
      if (!inb && !st.tile) return; const l = editableLayer(); if (!l) return; if (!erase && !paletteAllowed(hex)) return; applyFloat();
      store.commit(TOOLS.find((t) => t[0] === tool)![2]); const cel = store.own(curFrame().cels, l.id); const c = hexToRgba(hex);
      stroke.current = { tool, base: cel.slice(), start: [e.ix, e.iy], pts: [[e.ix, e.iy]], lid: l.id, erase, color: c, changed: false, secondary: color2 };
      if (tool === 'fill') { const pts = floodPts(cel, w, h, e.ix, e.iy, st.contiguous); applyPoints(cel, w, h, pts, { ...mkOpts(l, c, false, ui.get().sel), size: 1, symX: false, symY: false, wrap: false }); stroke.current = null; store.notify(); emit('draw:fill'); return; }
      if (tool === 'replace') {
        const from = getPx(cel, w, e.ix, e.iy); if (!from[3]) { stroke.current = null; return toast('Click a coloured pixel to replace its colour.', 'info'); }
        let n = 0; const frames = st.replaceAllFrames ? curAnim().frames : [curFrame()]; for (const fr of frames) { const cc = fr === curFrame() ? cel : store.own(fr.cels, l.id); n += replaceColor(cc, from, c, ui.get().sel); }
        stroke.current = null; store.notify(); toast(`Replaced ${n} pixels.`, 'ok'); emit('draw:replace'); return;
      }
      applyPoints(cel, w, h, [[e.ix, e.iy]], mkOpts(l, c, erase, ui.get().sel)); store.soft(); return;
    }
    const sk = stroke.current; if (!sk) return;
    if (e.type === 'move') {
      const l = store.p.layers.find((x) => x.id === sk.lid)!; const cel = store.own(curFrame().cels, sk.lid); let pts: P[]; const [sx, sy] = sk.start; let ex = e.ix, ey = e.iy;
      if (sk.tool === 'pencil' || sk.tool === 'eraser') { const last = sk.pts[sk.pts.length - 1]; if (last[0] === ex && last[1] === ey) return; sk.pts.push(...linePts(last[0], last[1], ex, ey).slice(1)); pts = st.pixelPerfect && sk.tool === 'pencil' && st.brush === 1 ? pixelPerfect(sk.pts) : sk.pts; }
      else {
        if (e.shift) { if (sk.tool === 'line') { const dx = ex - sx, dy = ey - sy; if (Math.abs(dx) > 2 * Math.abs(dy)) ey = sy; else if (Math.abs(dy) > 2 * Math.abs(dx)) ex = sx; else { const m = Math.max(Math.abs(dx), Math.abs(dy)); ex = sx + Math.sign(dx) * m; ey = sy + Math.sign(dy) * m; } } else { const m = Math.max(Math.abs(ex - sx), Math.abs(ey - sy)); ex = sx + Math.sign(ex - sx || 1) * m; ey = sy + Math.sign(ey - sy || 1) * m; } }
        pts = sk.tool === 'line' ? linePts(sx, sy, ex, ey) : sk.tool === 'rect' ? rectPts(sx, sy, ex, ey, false) : sk.tool === 'rectFill' ? rectPts(sx, sy, ex, ey, true) : sk.tool === 'ellipse' ? ellipsePts(sx, sy, ex, ey, false) : ellipsePts(sx, sy, ex, ey, true);
      }
      cel.set(sk.base); applyPoints(cel, w, h, pts, mkOpts(l, sk.color, sk.erase, ui.get().sel)); sk.changed = true; store.soft();
    } else if (e.type === 'up') { stroke.current = null; if (!sk.secondary) pickColor(rgbaToHex(sk.color)); store.notify(); emit('draw:' + sk.tool); }
  };
  void newImg;
  return (
    <div className="flex flex-1 min-h-0">
      <div className="w-11 shrink-0 border-r border-white/10 bg-[#17181c] flex flex-col items-center py-1.5 gap-0.5 overflow-y-auto">
        {TOOLS.map(([t, ic, label, fill, dash]) => { const k = keyFor('tool.' + t); return (
          <button key={t} onClick={() => setTool(t)} title={`${label}${k ? ` (${pretty(k)})` : ''}`} className={`w-8 h-8 rounded flex items-center justify-center ${s.tool === t ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-400/50' : 'text-zinc-400 hover:bg-white/10 hover:text-white'}`}><Icon n={ic} s={17} fill={fill} dash={dash} /></button>); })}
        <div className="mt-auto pt-2 flex flex-col items-center gap-1">
          <div className="relative w-8 h-8" title="Primary / secondary colour (right click = secondary)"><div className="absolute right-0 bottom-0 w-5 h-5 border border-white/40 rounded-sm" style={{ background: s.color2 }} /><div className="absolute left-0 top-0 w-5 h-5 border border-white rounded-sm" style={{ background: s.color }} /></div>
        </div>
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex-1 min-h-0 flex flex-col">
          <Stage w={p.w} h={p.h} draw={draw} overlay={overlay} deps={[]} onPointer={onPointer} bg={s.bg} grid={s.grid} rulers={s.rulers} tile={s.tile} cursor={s.tool === 'move' ? 'move' : 'crosshair'} fitKey={`${p.w}x${p.h}`} redrawRef={redraw}>
            <div className="absolute left-2 top-2 text-[11px] text-zinc-300 bg-black/50 rounded px-2 py-1 pointer-events-none">{anim.name} · frame {fi + 1}/{anim.frames.length} · {p.w}×{p.h}{s.float ? ' · floating selection (Esc/Ctrl+D to apply)' : ''}</div>
          </Stage>
        </div>
        <Timeline />
      </div>
      <RightPanel />
    </div>
  );
}
