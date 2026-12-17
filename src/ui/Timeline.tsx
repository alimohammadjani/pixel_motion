import { useEffect, useRef } from 'react';
import { useProject } from '../core/store';
import { frameAtTime } from '../core/anim';
import { compositeFrame } from '../core/pixels';
import { addAnim, addFrame, copyFrame, curAnim, curFrameIdx, deleteAnim, deleteFrame, dupAnim, dupFrame, goFrame, moveFrame, pasteFrame, setDuration, setFps, toggleOnion, togglePlay, updateAnim } from '../app/actions';
import { ui, useUI } from '../app/ui';
import { store } from '../core/store';
import { Btn, Check, Icon, Num, Resizer, Select, Slider, TextIn } from './kit';
import type { Frame } from '../core/types';

const nonEmpty = new WeakMap<Uint8ClampedArray, boolean>();
const hasPixels = (c: Uint8ClampedArray) => { let v = nonEmpty.get(c); if (v === undefined) { v = false; for (let i = 3; i < c.length; i += 4) if (c[i]) { v = true; break; } nonEmpty.set(c, v); } return v; };
const TAGCOL = ['#f59e0b', '#22d3ee', '#a78bfa', '#34d399', '#f472b6'];

export function Thumb({ frame, scale, active }: { frame: Frame; scale: number; active?: boolean }) {
  const p = useProject(); const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!; const g = c.getContext('2d')!; const t = document.createElement('canvas'); t.width = p.w; t.height = p.h;
    t.getContext('2d')!.putImageData(new ImageData(compositeFrame(p, frame, { includeBackground: true }) as unknown as Uint8ClampedArray<ArrayBuffer>, p.w, p.h), 0, 0);
    g.clearRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = false; g.drawImage(t, 0, 0, p.w * scale, p.h * scale);
  });
  return <canvas ref={ref} width={p.w * scale} height={p.h * scale} className={`block bg-[repeating-conic-gradient(#3a3b42_0%_25%,#2d2e34_0%_50%)] [background-size:8px_8px] ${active ? 'ring-2 ring-cyan-400' : ''}`} />;
}

export default function Timeline() {
  const p = useProject(); const s = useUI(); const a = curAnim(); const fi = curFrameIdx(); const tagName = useRef('tag');
  useEffect(() => {
    if (!s.playing) return; const an = curAnim(); const dur = an.frames.map((f) => f.duration); const cur = curFrameIdx();
    const ms0 = an.mode === 'pingpong' ? 0 : s.reverse ? dur.slice(cur + 1).reduce((x, y) => x + y, 0) : dur.slice(0, cur).reduce((x, y) => x + y, 0);
    const t0 = performance.now(); let raf = 0; let last = -1;
    const tick = (now: number) => { const { index, finished } = frameAtTime(dur, ms0 + now - t0, an.mode, s.reverse); if (index !== last) { last = index; ui.set({ frameIdx: index }); } if (finished) { ui.set({ playing: false }); return; } raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [s.playing, s.reverse, s.animId]);
  const total = a.frames.reduce((x, f) => x + f.duration, 0);
  const sel = (i: number, e: React.MouseEvent, layerId?: string) => { if (layerId) ui.set({ layerId }); if (e.shiftKey) { const [r0] = s.range; ui.set({ frameIdx: i, range: [Math.min(r0, i), Math.max(r0, i)] }); } else goFrame(i); };
  const addTag = () => { const [f, t] = s.range; store.commit('Add tag'); a.tags.push({ name: tagName.current, from: f, to: t }); store.touch(); };
  return (
    <div style={{ height: s.timelineH }} className="shrink-0 flex flex-col border-t border-white/10 bg-[#17181c]">
      <Resizer vertical onDrag={(d) => ui.set({ timelineH: Math.max(110, Math.min(500, s.timelineH - d)) })} />
      <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 border-b border-white/5 text-[12px]">
        <Select value={a.id} onChange={(v) => ui.set({ animId: v, frameIdx: 0 })} options={p.anims.map((x) => [x.id, x.name + (x.dir !== 'none' ? ` (${x.dir})` : '')])} w="w-44" />
        <Btn small icon="plus" title="New animation" onClick={() => addAnim()} /><Btn small icon="copy" title="Duplicate animation" onClick={dupAnim} /><Btn small icon="trash" title="Delete animation" onClick={deleteAnim} />
        <span className="w-px h-5 bg-white/10 mx-1" />
        <Btn small icon="left" title="Previous frame (,)" onClick={() => goFrame(fi - 1)} />
        <Btn small icon={s.playing && !s.reverse ? 'pause' : 'play'} active={s.playing && !s.reverse} title="Play / pause (Enter)" onClick={() => togglePlay(false)} />
        <Btn small icon={s.playing && s.reverse ? 'pause' : 'rplay'} active={s.playing && s.reverse} title="Play reverse (Shift+Enter)" onClick={() => togglePlay(true)} />
        <Btn small icon="stop" title="Stop and go to first frame" onClick={() => { ui.set({ playing: false }); goFrame(0); }} />
        <Btn small icon="right" title="Next frame (.)" onClick={() => goFrame(fi + 1)} />
        <Select value={a.mode} onChange={(v) => updateAnim({ mode: v as 'loop' | 'once' | 'pingpong' })} options={[['loop', 'Loop'], ['once', 'Play once'], ['pingpong', 'Ping-pong']]} w="w-24" />
        <span className="w-px h-5 bg-white/10 mx-1" />
        <span className="text-zinc-400">FPS</span><Num value={a.fps} min={1} max={60} onChange={setFps} w="w-12" />
        <span className="w-px h-5 bg-white/10 mx-1" />
        <Btn small icon="plus" title="New frame (Alt+N)" onClick={addFrame}>Frame</Btn><Btn small icon="copy" title="Duplicate frame (Alt+D)" onClick={dupFrame} /><Btn small icon="trash" title="Delete frame (Alt+Backspace)" onClick={deleteFrame} />
        <Btn small icon="left" title="Move frame left" onClick={() => moveFrame(-1)} /><Btn small icon="right" title="Move frame right" onClick={() => moveFrame(1)} />
        <Btn small title="Copy frame" onClick={copyFrame}>Copy</Btn><Btn small title="Paste frame after current" onClick={pasteFrame}>Paste</Btn>
        <span className="w-px h-5 bg-white/10 mx-1" />
        <Btn small icon="onion" active={s.onion.on} title="Onion skin (Alt+O)" onClick={toggleOnion}>Onion</Btn>
        {s.onion.on && <><span className="text-zinc-500">prev</span><Num value={s.onion.prev} min={0} max={4} onChange={(v) => ui.set({ onion: { ...s.onion, prev: v } })} w="w-10" /><span className="text-zinc-500">next</span><Num value={s.onion.next} min={0} max={4} onChange={(v) => ui.set({ onion: { ...s.onion, next: v } })} w="w-10" /><span className="text-zinc-500">α</span><div className="w-16 flex"><Slider min={0.1} max={0.9} step={0.05} value={s.onion.opacity} onChange={(v) => ui.set({ onion: { ...s.onion, opacity: v } })} /></div></>}
        <span className="ml-auto flex items-center gap-2 text-zinc-500"><Icon n="grid" s={12} /><div className="w-16 flex"><Slider min={1} max={6} value={s.thumb} onChange={(v) => ui.set({ thumb: v })} /></div><span title="Total duration">{(total / 1000).toFixed(2)}s</span></span>
      </div>
      <div className="flex-1 min-h-0 overflow-auto px-2 py-1.5">
        <div className="flex gap-1 mb-1 items-center text-[11px] text-zinc-500">
          <span>Tags:</span>{a.tags.map((t, i) => <span key={i} className="px-1.5 rounded text-black font-medium flex items-center gap-1" style={{ background: TAGCOL[i % 5] }}>{t.name} {t.from + 1}–{t.to + 1}<button onClick={() => { store.commit('Remove tag'); a.tags.splice(i, 1); store.touch(); }}>×</button></span>)}
          <TextIn value="tag" onChange={(v) => (tagName.current = v)} w="w-20" placeholder="tag name" /><Btn small icon="tag" title="Create a tag from the selected frame range (Shift+click frames to select a range)" onClick={addTag}>Tag range</Btn>
          <span className="ml-auto">Shift+click selects a range · selected: {s.range[0] + 1}–{s.range[1] + 1}</span>
        </div>
        <div className="flex gap-1.5 items-start">
          <div className="w-20 shrink-0 text-[11px] text-zinc-500 pt-1">{[...p.layers].reverse().filter((l) => l.kind !== 'group').map((l) => <div key={l.id} style={{ marginTop: 0 }} className="hidden" />)}</div>
          {a.frames.map((f, i) => (
            <div key={f.id} className={`shrink-0 rounded p-1 cursor-pointer ${i === fi ? 'bg-cyan-500/15' : i >= s.range[0] && i <= s.range[1] ? 'bg-white/10' : 'hover:bg-white/5'}`} onClick={(e) => sel(i, e)}>
              <Thumb frame={f} scale={s.thumb} active={i === fi} />
              <div className="flex items-center justify-between mt-0.5 text-[10px] text-zinc-400"><span className="tabular-nums">{i + 1}</span><input type="number" title="Frame duration (ms)" className="w-11 h-4 bg-black/30 rounded border border-white/10 text-right px-0.5 text-[10px] text-zinc-300" value={f.duration} onClick={(e) => e.stopPropagation()} onChange={(e) => setDuration(i, +e.target.value || 100)} /></div>
              <div className="mt-0.5 space-y-px">{[...p.layers].reverse().filter((l) => l.kind !== 'group').map((l) => <div key={l.id} title={l.name} onClick={(e) => { e.stopPropagation(); sel(i, e, l.id); }} className={`h-2 rounded-sm flex items-center justify-center ${l.id === s.layerId && i === fi ? 'bg-cyan-400/50' : 'bg-white/5'}`}>{f.cels[l.id] && hasPixels(f.cels[l.id]) && <span className="w-1 h-1 rounded-full bg-zinc-300" />}</div>)}</div>
            </div>
          ))}
        </div>
        <div className="text-[10px] text-zinc-600 mt-1 flex gap-3">{[...p.layers].reverse().filter((l) => l.kind !== 'group').map((l) => <span key={l.id} className={l.id === s.layerId ? 'text-cyan-400' : ''}>▭ {l.name}</span>)}<Check checked={s.showIssues} onChange={(v) => ui.set({ showIssues: v })} label="show check overlays" /></div>
      </div>
    </div>
  );
}
