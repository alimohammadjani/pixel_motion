import { useRef, useState } from 'react';
import { store, useProject } from '../core/store';
import { DIRS, MARKERS, type Dir, type Part, type PartCat, type View } from '../core/types';
import { flipH, opaqueBBox, maskBBox, maskCount, polyMask, rectMask, type P } from '../core/pixels';
import { andNot, autoSegment, backgroundMask, claimedMask, colorRegion, componentMask, edgeMask, extractPart, opaqueMask, partName } from '../core/segment';
import { autoRig, defaultZ } from '../core/rig';
import { KNIGHT, MAGE, sampleViews } from '../core/sample';
import { confirmDo, importImage } from '../app/actions';
import { emit, toast, ui, useUI } from '../app/ui';
import Stage, { drawData, type PtrEvt } from '../ui/Stage';
import { Btn, Check, Empty, Icon, Num, Row, Section, Select, Slider, Tabs, TextIn } from '../ui/kit';

type Mode = 'marker' | 'wand' | 'component' | 'rect' | 'lasso' | 'selAdd' | 'selSub' | 'maskAdd' | 'maskDel' | 'pivot' | 'center' | 'ground';
const CATS: [PartCat, string][] = [['head', 'Head'], ['hair', 'Hair'], ['torso', 'Torso'], ['armUpper', 'Upper arm'], ['armLower', 'Lower arm'], ['legUpper', 'Thigh'], ['legLower', 'Shin / foot'], ['clothing', 'Clothing'], ['accessory', 'Accessory'], ['custom', 'Custom']];
const HUES = [0, 40, 80, 130, 170, 200, 240, 280, 320, 20, 100, 260];
const MCOL: Record<string, string> = { head: '#ffd34d', body: '#ffffff', shoulderL: '#22d3ee', shoulderR: '#f472b6', handL: '#22d3ee', handR: '#f472b6', hipL: '#22d3ee', hipR: '#f472b6', footL: '#22d3ee', footR: '#f472b6' };

export function bboxOfView(v: View) { return v.img ? opaqueBBox(v.img.data, v.img.w, v.img.h) : null; }
export function mirrorView(p: ReturnType<typeof useProject>, from: Dir, to: Dir) {
  const src = p.character.views[from]; if (!src.img) return toast(`The ${from} view is empty.`, 'error'); store.commit('Mirror reference');
  const v = p.character.views[to]; v.img = flipH(src.img); v.ox = src.ox; v.oy = src.oy; v.centerX = src.centerX === null ? null : src.img.w - src.centerX; v.groundY = src.groundY;
  v.markers = Object.fromEntries(Object.entries(src.markers).map(([k, m]) => [k.replace(/L$/, '#').replace(/R$/, 'L').replace(/#$/, 'R'), { x: src.img!.w - m.x, y: m.y }])); store.touch(); toast(`Created ${to} view by mirroring ${from}.`, 'ok');
}

export default function CharacterSetup() {
  const p = useProject(); const s = useUI(); const dir = s.dir; const view = p.character.views[dir]; const rig = p.character.rigs[dir];
  const [tab, setTab] = useState('refs'); const [compare, setCompare] = useState(true); const [overlayAll, setOverlayAll] = useState(false); const [mode, setMode] = useState<Mode>('marker'); const [marker, setMarker] = useState<string>('head');
  const [segSel, setSegSel] = useState<Uint8Array | null>(null); const [showEdges, setShowEdges] = useState(false); const [showParts, setShowParts] = useState(true); const [brush, setBrush] = useState(1); const [hairMask, setHairMask] = useState<Uint8Array | null>(null);
  const lasso = useRef<P[] | null>(null); const rectStart = useRef<[number, number] | null>(null); const dragging = useRef(false); const redraw = useRef<(() => void) | null>(null); const files = useRef<HTMLInputElement>(null); const loadDir = useRef<Dir>('front');
  const [cat, setCat] = useState<PartCat>('torso'); const [side, setSide] = useState<'' | 'L' | 'R'>(''); const [pname, setPname] = useState(''); const [exclusive, setExclusive] = useState(true); const [torsoHalf, setTorsoHalf] = useState(0); const [armHalf, setArmHalf] = useState(2);
  const sel = rig.parts.find((x) => x.id === s.selPart) ?? null; const loaded = DIRS.filter((d) => p.character.views[d].img);
  const maxW = Math.max(1, ...loaded.map((d) => p.character.views[d].img!.w)), maxH = Math.max(1, ...loaded.map((d) => p.character.views[d].img!.h));
  const cw = compare ? (overlayAll ? maxW : loaded.length * (maxW + 6)) : view.img?.w ?? 32, ch = compare ? maxH : view.img?.h ?? 32;
  const upd = (patch: Partial<View>, label = 'Reference') => { store.commit(label); Object.assign(view, patch); store.touch(); };
  const bbs = Object.fromEntries(DIRS.map((d) => [d, bboxOfView(p.character.views[d])]));

  const draw = (ctx: CanvasRenderingContext2D) => {
    if (compare) {
      loaded.forEach((d, i) => { const v = p.character.views[d]; if (!v.visible) return; const [x, y] = overlayAll ? [v.ox, v.oy] : [i * (maxW + 6), 0]; const sc = overlayAll ? v.scale : 1; ctx.save(); ctx.translate(x, y); if (sc > 1) ctx.scale(sc, sc); drawData(ctx, v.img!.data, v.img!.w, v.img!.h, 0, 0, overlayAll ? Math.min(0.6, v.opacity) : v.opacity); ctx.restore(); });
      return;
    }
    if (!view.img) return; drawData(ctx, view.img.data, view.img.w, view.img.h, 0, 0, view.opacity);
    if (showParts) rig.parts.forEach((pt, i) => { if (!pt.visible) return; const c = document.createElement('canvas'); c.width = pt.w; c.height = pt.h; const g = c.getContext('2d')!; g.fillStyle = `hsla(${HUES[i % 12]},80%,55%,${pt.id === s.selPart ? 0.6 : 0.3})`; for (let y = 0; y < pt.h; y++) for (let x = 0; x < pt.w; x++) if (pt.mask[y * pt.w + x]) g.fillRect(x, y, 1, 1); ctx.drawImage(c, pt.x, pt.y); });
    if (showEdges) { const m = edgeMask(view.img); ctx.fillStyle = 'rgba(255,60,60,0.7)'; for (let i = 0; i < m.length; i++) if (m[i]) ctx.fillRect(i % view.img.w, (i / view.img.w) | 0, 1, 1); }
    if (segSel) { ctx.fillStyle = 'rgba(34,211,238,0.5)'; const w = view.img.w; for (let i = 0; i < segSel.length; i++) if (segSel[i]) ctx.fillRect(i % w, (i / w) | 0, 1, 1); }
  };
  const overlay = (ctx: CanvasRenderingContext2D, zoom: number) => {
    const lw = 1.2 / zoom; ctx.lineWidth = lw; ctx.font = `${10 / zoom}px sans-serif`;
    const guides = (d: Dir, ox: number, oy: number) => {
      const v = p.character.views[d]; const bb = bbs[d]; if (!v.img || !bb) return; const cx = v.centerX ?? bb.x + bb.w / 2, gy = v.groundY ?? bb.y + bb.h;
      ctx.setLineDash([3 / zoom, 3 / zoom]); ctx.strokeStyle = 'rgba(0,255,255,0.7)'; ctx.beginPath(); ctx.moveTo(ox + cx, oy); ctx.lineTo(ox + cx, oy + v.img.h); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,200,0,0.8)'; ctx.beginPath(); ctx.moveTo(ox, oy + gy); ctx.lineTo(ox + v.img.w, oy + gy); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.moveTo(ox, oy + bb.y); ctx.lineTo(ox + v.img.w, oy + bb.y); ctx.stroke();
      const mk = v.markers; const ys = (k1: string, k2: string) => { const a = mk[k1]?.y, b = mk[k2]?.y; return a !== undefined && b !== undefined ? (a + b) / 2 : a ?? b; };
      for (const [k, c] of [['shoulderL', 'shoulderR', '#22d3ee'], ['hipL', 'hipR', '#a78bfa'], ['footL', 'footR', '#f472b6']] as const) { const y = ys(k, c); if (y !== undefined) { ctx.strokeStyle = (c === 'shoulderR' ? '#22d3ee' : c === 'hipR' ? '#a78bfa' : '#f472b6') + '99'; ctx.beginPath(); ctx.moveTo(ox, oy + y); ctx.lineTo(ox + v.img.w, oy + y); ctx.stroke(); } }
      ctx.setLineDash([]);
      for (const [k, m] of Object.entries(mk)) { ctx.strokeStyle = MCOL[k] ?? '#fff'; ctx.beginPath(); ctx.moveTo(ox + m.x - 1.5, oy + m.y); ctx.lineTo(ox + m.x + 1.5, oy + m.y); ctx.moveTo(ox + m.x, oy + m.y - 1.5); ctx.lineTo(ox + m.x, oy + m.y + 1.5); ctx.stroke(); if (!compare || zoom > 5) { ctx.fillStyle = MCOL[k] ?? '#fff'; ctx.fillText(k, ox + m.x + 2, oy + m.y - 1); } }
    };
    if (compare) { loaded.forEach((d, i) => guides(d, overlayAll ? p.character.views[d].ox : i * (maxW + 6), overlayAll ? p.character.views[d].oy : 0)); return; }
    guides(dir, 0, 0);
    if (sel) { ctx.strokeStyle = '#ffd34d'; ctx.beginPath(); ctx.arc(sel.pivot.x, sel.pivot.y, 1.2, 0, 7); ctx.moveTo(sel.pivot.x - 3, sel.pivot.y); ctx.lineTo(sel.pivot.x + 3, sel.pivot.y); ctx.moveTo(sel.pivot.x, sel.pivot.y - 3); ctx.lineTo(sel.pivot.x, sel.pivot.y + 3); ctx.stroke(); }
    if (lasso.current) { ctx.strokeStyle = '#22d3ee'; ctx.beginPath(); lasso.current.forEach(([x, y], k) => (k ? ctx.lineTo(x + 0.5, y + 0.5) : ctx.moveTo(x + 0.5, y + 0.5))); ctx.stroke(); }
  };
  const brushPts = (x: number, y: number) => { const o: P[] = []; for (let dy = 0; dy < brush; dy++) for (let dx = 0; dx < brush; dx++) o.push([x + dx - Math.floor(brush / 2), y + dy - Math.floor(brush / 2)]); return o; };
  const onPointer = (e: PtrEvt) => {
    if (compare || !view.img) return; const img = view.img; const w = img.w, h = img.h; const inb = e.ix >= 0 && e.iy >= 0 && e.ix < w && e.iy < h;
    const setSel = (m: Uint8Array) => { const base = segSel; let out = m; if (base && (e.shift || e.alt)) { out = base.slice(); for (let i = 0; i < m.length; i++) if (m[i]) out[i] = e.alt ? 0 : 1; } setSegSel(maskCount(out) ? out : null); };
    if (mode === 'wand' || mode === 'component') { if (e.type === 'down' && inb) setSel(mode === 'wand' ? colorRegion(img, e.ix, e.iy, s.contiguous, 0) : componentMask(img, e.ix, e.iy)); return; }
    if (mode === 'rect') { if (e.type === 'down') rectStart.current = [e.ix, e.iy]; else if (rectStart.current && (e.type === 'move' || e.type === 'up')) { const m = rectMask(w, h, rectStart.current[0], rectStart.current[1], e.ix, e.iy); const op = opaqueMask(img); for (let i = 0; i < m.length; i++) m[i] = m[i] && op[i] ? 1 : 0; if (e.type === 'up') { setSel(m); rectStart.current = null; } else setSegSel(m); } return; }
    if (mode === 'lasso') { if (e.type === 'down') lasso.current = [[e.ix, e.iy]]; else if (lasso.current && e.type === 'move') { lasso.current.push([e.ix, e.iy]); redraw.current?.(); } else if (lasso.current && e.type === 'up') { const m = polyMask(w, h, lasso.current); const op = opaqueMask(img); for (let i = 0; i < m.length; i++) m[i] = m[i] && op[i] ? 1 : 0; lasso.current = null; setSel(m); } return; }
    if (mode === 'selAdd' || mode === 'selSub') { if (e.type === 'down') dragging.current = true; if (dragging.current && e.type !== 'up' && inb) { const m = (segSel ?? new Uint8Array(w * h)).slice(); const op = opaqueMask(img); for (const [x, y] of brushPts(e.ix, e.iy)) if (x >= 0 && y >= 0 && x < w && y < h && (mode === 'selSub' || op[y * w + x])) m[y * w + x] = mode === 'selAdd' ? 1 : 0; setSegSel(m); } if (e.type === 'up') dragging.current = false; return; }
    if (mode === 'marker') { if ((e.type === 'down' || (e.type === 'move' && dragging.current)) && inb) { if (e.type === 'down') { store.commit('Place marker'); dragging.current = true; } view.markers[marker] = { x: Math.round(e.x * 2) / 2, y: Math.round(e.y * 2) / 2 }; store.soft(); } if (e.type === 'up' && dragging.current) { dragging.current = false; store.notify(); emit('marker:set'); } return; }
    if (mode === 'center' || mode === 'ground') { if (e.type === 'down' && inb) { store.commit('Guide'); if (mode === 'center') view.centerX = Math.round(e.x * 2) / 2; else view.groundY = Math.round(e.y); store.touch(); } return; }
    if (mode === 'pivot') { if (sel && e.type === 'down' && inb) { store.commit('Set pivot'); sel.pivot = { x: Math.round(e.x * 2) / 2, y: Math.round(e.y * 2) / 2 }; store.touch(); emit('pivot:set'); } return; }
    if ((mode === 'maskAdd' || mode === 'maskDel') && sel) {
      if (e.type === 'down') { store.commit('Edit mask'); dragging.current = true; }
      if (dragging.current && e.type !== 'up') { const m = store.own<Uint8Array>(sel as unknown as Record<string, unknown>, 'mask'); for (const [x, y] of brushPts(e.ix, e.iy)) { const lx = x - sel.x, ly = y - sel.y; if (lx < 0 || ly < 0 || lx >= sel.w || ly >= sel.h) continue; const i = ly * sel.w + lx; if (mode === 'maskAdd') { if (sel.px[i * 4 + 3]) m[i] = 1; } else m[i] = 0; } store.soft(); }
      if (e.type === 'up') { dragging.current = false; store.notify(); emit('mask:edit'); }
    }
  };
  const extract = (m: Uint8Array | null = segSel) => {
    if (!view.img || !m) return toast('Select pixels first (wand, component, rect or lasso).', 'error'); let mask = m; if (exclusive) mask = andNot(m, claimedMask(rig.parts, view.img.w, view.img.h));
    const part = extractPart(view.img, mask, cat, side, pname || undefined); if (!part) return toast('Nothing to extract (pixels may already belong to other parts).', 'error');
    store.commit('Extract part'); rig.parts.push(part); store.touch(); ui.set({ selPart: part.id }); setSegSel(null); setPname(''); emit('part:extract'); toast(`Extracted "${part.name}" (${part.w}×${part.h}). Source image unchanged.`, 'ok');
  };
  const autoSplit = () => {
    if (!view.img) return; if (rig.parts.length && !confirmDo('Replace the existing parts of this direction with the automatic split?')) return;
    const segs = autoSegment(view.img, view.markers, dir, view.centerX, { torsoHalf: torsoHalf || undefined, armHalf, hairMask }); if (!segs.length) return toast('Nothing found to segment.', 'error');
    store.commit('Auto-split'); rig.bones = []; rig.parts = segs.map((g) => extractPart(view.img!, g.mask, g.cat, g.side)).filter((x): x is Part => !!x); store.touch(); setHairMask(null); emit('part:extract');
    toast(`Suggested ${rig.parts.length} parts from your markers. This is a heuristic: review masks and pivots.`, 'info');
  };
  const loadFile = (f: File) => importImage(f, 'view', { dir: loadDir.current });
  const selBg = () => view.img && setSegSel(andNot(opaqueMask(view.img).map((v) => 1 - v) as unknown as Uint8Array, null));
  const stats = DIRS.map((d) => { const v = p.character.views[d]; const bb = bbs[d]; const m = v.markers; const dist = (a?: { x: number; y: number }, b?: { x: number; y: number }) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : null); return { d, bb, arm: [dist(m.shoulderL, m.handL), dist(m.shoulderR, m.handR)], leg: [dist(m.hipL, m.footL), dist(m.hipR, m.footR)], sh: m.shoulderL?.y ?? m.shoulderR?.y, v }; });
  const ref = stats.find((x) => x.bb && x.d === 'front') ?? stats.find((x) => x.bb);
  const warn: string[] = []; if (ref?.bb) for (const x of stats) if (x.bb && x !== ref) { const dh = Math.abs(x.bb.h - ref.bb.h) / ref.bb.h; if (dh > 0.04) warn.push(`${x.d}: height ${x.bb.h}px vs ${ref.bb.h}px (${(dh * 100).toFixed(0)}% off).`); const fy = x.bb.y + x.bb.h, ry = ref.bb.y + ref.bb.h; if (Math.abs(fy - ry) >= 1 && x.v.groundY === null) warn.push(`${x.d}: feet at y=${fy}, ${ref.d} at y=${ry}.`); }
  if (stats[0].bb && stats[1].bb && Math.abs(stats[0].bb.w - stats[1].bb.w) / stats[0].bb.w > 0.1) warn.push('front/back widths differ by more than 10%.');

  return (
    <div className="flex flex-1 min-h-0">
      <div className="w-64 shrink-0 border-r border-white/10 bg-[#1a1b20] overflow-y-auto">
        <Section title="Reference views">
          {DIRS.map((d) => { const v = p.character.views[d]; return (
            <div key={d} className={`rounded border p-2 space-y-1.5 ${d === dir ? 'border-cyan-500/50 bg-cyan-500/5' : 'border-white/10'}`}>
              <div className="flex items-center gap-1"><button className="flex-1 text-left text-[12px] font-medium capitalize text-zinc-200" onClick={() => { ui.set({ dir: d, selPart: null }); setCompare(false); setSegSel(null); }}>{v.name} {v.img ? <span className="text-zinc-500 font-normal">{v.img.w}×{v.img.h}</span> : <span className="text-zinc-600 font-normal">empty</span>}</button>
                <button title="Visible" className={v.visible ? 'text-zinc-200' : 'text-zinc-600'} onClick={() => { store.commit('Reference'); v.visible = !v.visible; store.touch(); }}><Icon n={v.visible ? 'eye' : 'eyeoff'} s={14} /></button></div>
              <div className="flex flex-wrap gap-1"><Btn small icon="import" onClick={() => { loadDir.current = d; files.current?.click(); }}>Load PNG</Btn>
                {v.img && <Btn small icon="trash" danger onClick={() => { if (confirmDo(`Clear the ${d} reference, its markers and parts?`)) { store.commit('Clear reference'); v.img = null; v.markers = {}; p.character.rigs[d] = { bones: [], parts: [] }; store.touch(); } }} />}
                {(d === 'left' || d === 'right') && <Btn small icon="mirror" title={`Create from the ${d === 'left' ? 'right' : 'left'} view by mirroring`} onClick={() => mirrorView(p, d === 'left' ? 'right' : 'left', d)} />}</div>
              {v.img && <><Row label="Opacity"><Slider min={0.1} max={1} step={0.05} value={v.opacity} onChange={(o) => { v.opacity = o; store.touch(); }} /></Row>
                <Row label="Offset"><Num w="w-12" value={v.ox} onChange={(n) => { store.commit('Reference'); v.ox = Math.round(n); store.touch(); emit('ref:align'); }} /><Num w="w-12" value={v.oy} onChange={(n) => { store.commit('Reference'); v.oy = Math.round(n); store.touch(); emit('ref:align'); }} /></Row>
                <Row label="Scale"><Select value={String(v.scale)} onChange={(n) => { store.commit('Reference'); v.scale = +n; store.touch(); }} options={['1', '2', '3', '4']} /><span className="text-zinc-600">(overlay only)</span></Row></>}
            </div>); })}
          <input ref={files} type="file" accept="image/png,image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) loadFile(f); e.target.value = ''; }} />
        </Section>
        <Section title="Sample characters">
          <div className="text-[11px] text-zinc-500">Fills the four reference views with procedurally drawn pixel art (replaces current references).</div>
          <div className="flex gap-1"><Btn small onClick={() => { if (!confirmDo('Replace all four reference views?')) return; store.commit('Sample refs'); p.character.views = sampleViews(KNIGHT, Math.round((p.w - 32) / 2), Math.max(0, p.h - 50)); p.character.rigs = { front: { bones: [], parts: [] }, back: { bones: [], parts: [] }, left: { bones: [], parts: [] }, right: { bones: [], parts: [] } }; store.touch(); emit('ref:set'); }}>Knight</Btn><Btn small onClick={() => { if (!confirmDo('Replace all four reference views?')) return; store.commit('Sample refs'); p.character.views = sampleViews(MAGE, Math.round((p.w - 32) / 2), Math.max(0, p.h - 50)); p.character.rigs = { front: { bones: [], parts: [] }, back: { bones: [], parts: [] }, left: { bones: [], parts: [] }, right: { bones: [], parts: [] } }; store.touch(); emit('ref:set'); }}>Mage</Btn></div>
        </Section>
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex items-center gap-2 px-3 h-9 border-b border-white/10 bg-[#17181c] text-[12px]">
          <Btn small active={compare} onClick={() => setCompare(true)}>Compare all views</Btn><Btn small active={!compare} onClick={() => setCompare(false)}>Edit: {dir}</Btn>
          {compare && <Check checked={overlayAll} onChange={setOverlayAll} label="Overlay (use offset/scale)" />}
          {!compare && <><Check checked={showParts} onChange={setShowParts} label="Parts" /><Check checked={showEdges} onChange={setShowEdges} label="Edges" /></>}
          <span className="ml-auto text-zinc-500">Guides: <span className="text-cyan-300">centreline</span> · <span className="text-amber-300">ground</span> · head top · shoulders / hips / feet</span>
        </div>
        {(compare ? loaded.length === 0 : !view.img) ? <Empty icon="user" title="No reference images yet" text="Load a PNG for each direction (front, back, left, right) or use a sample character. Your source images are never modified.">
          <div className="flex gap-2"><Btn onClick={() => { loadDir.current = dir; files.current?.click(); }} icon="import">Load PNG for {dir}</Btn></div></Empty>
          : <Stage w={cw} h={ch} draw={draw} overlay={overlay} deps={[]} onPointer={onPointer} bg="checker" grid={!compare} cursor={compare ? 'default' : 'crosshair'} fitKey={`${compare}${overlayAll}${dir}${cw}x${ch}`} redrawRef={redraw} />}
      </div>
      <div className="w-72 shrink-0 border-l border-white/10 bg-[#1a1b20] flex flex-col min-h-0">
        <Tabs tabs={[['refs', 'Proportions'], ['seg', 'Segmentation'], ['parts', `Parts (${rig.parts.length})`]]} value={tab} onChange={(t) => { setTab(t); if (t !== 'refs') setCompare(false); }} />
        <div className="flex-1 overflow-y-auto">
          {tab === 'refs' && <>
            <Section title={`Markers – ${dir} view`}>
              <div className="text-[11px] text-zinc-500">Choose a marker, then click the {dir} image (edit mode). Drag to adjust. Used for proportions, segmentation and auto-rigging.</div>
              <div className="grid grid-cols-2 gap-1">{MARKERS.map(([k, l]) => <button key={k} onClick={() => { setMarker(k); setMode('marker'); setCompare(false); }} className={`text-left text-[11px] rounded border px-1.5 py-1 ${marker === k && mode === 'marker' ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200' : 'border-white/10 text-zinc-400 hover:bg-white/5'}`}><span className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: MCOL[k] }} />{l}{view.markers[k] ? ' ✓' : ''}</button>)}</div>
              <div className="flex gap-1"><Btn small active={mode === 'center'} onClick={() => { setMode('center'); setCompare(false); }}>Set centreline</Btn><Btn small active={mode === 'ground'} onClick={() => { setMode('ground'); setCompare(false); }}>Set ground line</Btn></div>
              <div className="flex gap-1"><Btn small onClick={() => upd({ centerX: null, groundY: null, markers: {} }, 'Clear markers')}>Clear all</Btn><Btn small onClick={() => { const b = bbs[dir]; if (b) upd({ centerX: b.x + b.w / 2, groundY: b.y + b.h }); }}>Auto guides</Btn></div>
            </Section>
            <Section title="Proportion report">
              <table className="w-full text-[11px] text-zinc-400"><thead><tr className="text-zinc-500"><td></td><td>W×H</td><td>Arms</td><td>Legs</td></tr></thead><tbody>
                {stats.map((x) => <tr key={x.d}><td className="capitalize text-zinc-300">{x.d}</td><td>{x.bb ? `${x.bb.w}×${x.bb.h}` : '—'}</td><td>{x.arm.map((a) => (a ? a.toFixed(1) : '–')).join(' / ')}</td><td>{x.leg.map((a) => (a ? a.toFixed(1) : '–')).join(' / ')}</td></tr>)}</tbody></table>
              {ref?.bb && ref.sh !== undefined && <div className="text-[11px] text-zinc-500">≈ {(ref.bb.h / Math.max(1, ref.sh - ref.bb.y)).toFixed(1)} heads tall (head = top to shoulder line)</div>}
              {warn.length ? warn.map((w) => <div key={w} className="text-[11px] text-amber-400">⚠ {w}</div>) : loaded.length > 1 ? <div className="text-[11px] text-emerald-400">Views look consistent in height, feet and width.</div> : <div className="text-[11px] text-zinc-500">Load at least two views to compare proportions.</div>}
            </Section>
          </>}
          {tab === 'seg' && <>
            <Section title="Select pixels (never edits the source)">
              <div className="grid grid-cols-3 gap-1">{([['wand', 'Colour region'], ['component', 'Component'], ['rect', 'Rectangle'], ['lasso', 'Lasso'], ['selAdd', 'Brush +'], ['selSub', 'Brush −']] as [Mode, string][]).map(([m, l]) => <Btn key={m} small active={mode === m} onClick={() => { setMode(m); setCompare(false); }}>{l}</Btn>)}</div>
              <Row label="Brush"><Num value={brush} min={1} max={6} onChange={(v) => setBrush(Math.round(v))} /></Row>
              <div className="flex flex-wrap gap-1"><Btn small onClick={selBg} title="Selects everything that is not character (background/transparent)">Select background</Btn><Btn small onClick={() => view.img && setSegSel(opaqueMask(view.img))}>All opaque</Btn><Btn small onClick={() => segSel && setSegSel(segSel.map((v) => 1 - v) as Uint8Array)}>Invert</Btn><Btn small onClick={() => setSegSel(null)}>Clear</Btn></div>
              <div className="text-[11px] text-zinc-500">{segSel ? `${maskCount(segSel)} px selected` : 'No selection'} · Shift = add, Alt = subtract</div>
            </Section>
            <Section title="Extract as part">
              <Row label="Category"><Select value={cat} onChange={(v) => setCat(v as PartCat)} options={CATS.map(([k, l]) => [k, l] as [string, string])} /></Row>
              <Row label="Side"><Select value={side} onChange={(v) => setSide(v as '' | 'L' | 'R')} options={[['', 'Centre'], ['L', 'Left'], ['R', 'Right']]} /></Row>
              <Row label="Name"><TextIn value={pname} onChange={setPname} placeholder={partName(cat, side)} /></Row>
              <Check checked={exclusive} onChange={setExclusive} label="Skip pixels already in other parts" />
              <div className="flex gap-1"><Btn icon="plus" onClick={() => extract()} disabled={!segSel}>Extract selection</Btn><Btn small onClick={() => segSel && setHairMask(segSel)} disabled={!segSel} title="Remember selection as hair for the next automatic split">Mark as hair {hairMask ? '✓' : ''}</Btn></div>
            </Section>
            <Section title="Assisted humanoid split">
              <div className="text-[11px] text-zinc-500">Heuristic suggestion driven by your markers (head, shoulders, hands, hips, feet). It is not AI — review every part afterwards.</div>
              <Row label="Torso half-w"><Num value={torsoHalf} min={0} step={0.5} onChange={setTorsoHalf} /><span className="text-zinc-600">0 = auto</span></Row><Row label="Arm half-w"><Num value={armHalf} min={1} step={0.5} onChange={setArmHalf} /><span className="text-zinc-600">side views</span></Row>
              <div className="flex gap-1"><Btn icon="wand" onClick={autoSplit} disabled={!view.img}>Suggest parts</Btn><Btn small onClick={() => { if (view.img) { const bg = backgroundMask(view.img); setSegSel(bg); toast(`Background detected: ${maskCount(bg)} px (selected).`, 'info'); } }}>Detect background</Btn></div>
            </Section>
          </>}
          {tab === 'parts' && <>
            <Section title={`Parts – ${dir}`} right={<Btn small icon="bone" title="Create a humanoid skeleton from these parts (uses pivots as joints)" onClick={() => { if (!rig.parts.length) return toast('Extract parts first.', 'error'); if (rig.bones.length && !confirmDo('Replace existing bones?')) return; store.commit('Auto rig'); const log = autoRig(rig); store.touch(); emit('rig:auto'); toast(log[log.length - 1], 'ok'); }}>Auto-rig</Btn>}>
              {!rig.parts.length && <div className="text-[11px] text-zinc-500">No parts yet. Use Segmentation to extract head, torso, limbs, hair…</div>}
              {rig.parts.map((pt, i) => <div key={pt.id} onClick={() => ui.set({ selPart: pt.id })} className={`flex items-center gap-1.5 rounded px-1.5 h-6 text-[12px] cursor-pointer ${pt.id === s.selPart ? 'bg-cyan-500/20' : 'hover:bg-white/5'}`}><span className="w-2.5 h-2.5 rounded-sm" style={{ background: `hsl(${HUES[i % 12]},80%,55%)` }} /><span className="flex-1 truncate">{pt.name}</span>{pt.bone && <Icon n="link" s={11} />}<button onClick={(e) => { e.stopPropagation(); store.commit('Part'); pt.visible = !pt.visible; store.touch(); }} className={pt.visible ? '' : 'text-zinc-600'}><Icon n={pt.visible ? 'eye' : 'eyeoff'} s={13} /></button></div>)}
            </Section>
            {sel && <Section title="Selected part">
              <Row label="Name"><TextIn value={sel.name} onChange={(v) => { store.commit('Rename part'); sel.name = v; store.touch(); }} /></Row>
              <Row label="Category"><Select value={sel.cat} onChange={(v) => { store.commit('Part'); sel.cat = v as PartCat; sel.z = defaultZ(v); store.touch(); }} options={CATS.map(([k, l]) => [k, l] as [string, string])} /></Row>
              <Row label="Side"><Select value={sel.side} onChange={(v) => { store.commit('Part'); sel.side = v as '' | 'L' | 'R'; store.touch(); }} options={[['', 'Centre'], ['L', 'Left'], ['R', 'Right']]} /></Row>
              <Row label="Pivot"><Num w="w-14" step={0.5} value={sel.pivot.x} onChange={(v) => { store.commit('Pivot'); sel.pivot.x = v; store.touch(); }} /><Num w="w-14" step={0.5} value={sel.pivot.y} onChange={(v) => { store.commit('Pivot'); sel.pivot.y = v; store.touch(); }} /></Row>
              <Row label="Draw order"><Num value={sel.z} onChange={(v) => { store.commit('Part order'); sel.z = v; store.touch(); }} /></Row>
              <div className="flex flex-wrap gap-1"><Btn small active={mode === 'pivot'} icon="key" onClick={() => { setMode('pivot'); setCompare(false); }}>Set pivot</Btn><Btn small active={mode === 'maskAdd'} onClick={() => { setMode('maskAdd'); setCompare(false); }}>Mask +</Btn><Btn small active={mode === 'maskDel'} onClick={() => { setMode('maskDel'); setCompare(false); }}>Mask −</Btn></div>
              <div className="flex flex-wrap gap-1"><Btn small onClick={() => { store.commit('Reset mask'); const m = store.own<Uint8Array>(sel as unknown as Record<string, unknown>, 'mask'); for (let i = 0; i < m.length; i++) m[i] = sel.px[i * 4 + 3] ? 1 : 0; store.touch(); }} title="Include every opaque source pixel inside the crop">Fill mask</Btn><Btn small danger icon="trash" onClick={() => { if (confirmDo(`Delete part "${sel.name}"?`)) { store.commit('Delete part'); rig.parts = rig.parts.filter((x) => x.id !== sel.id); store.touch(); ui.set({ selPart: null }); } }}>Delete</Btn></div>
              <div className="text-[11px] text-zinc-500">{maskCount(sel.mask)} px in mask · crop {sel.w}×{sel.h} · bone: {rig.bones.find((b) => b.id === sel.bone)?.name ?? 'none'}</div>
            </Section>}
          </>}
        </div>
      </div>
    </div>
  );
}
export const _u = [maskBBox, ui];
