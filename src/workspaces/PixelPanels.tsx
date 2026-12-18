import { useRef, useState } from 'react';
import { store, useProject } from '../core/store';
import { projectColorUsage, DITHERS, hexToRgba } from '../core/pixels';
import { runChecks, CHECK_LABEL, issueColor, type CheckKind } from '../core/checks';
import { cleanupSuggestions } from '../core/assist';
import { addLayer, cleanupOp, copySel, cropToContent, cropToSelection, curAnim, curFrameIdx, curLayer, cutSel, deleteLayer, deleteSel, dupLayer, dupSel, exportPalette, importPaletteFile, mergeDown, moveLayer, outlineOp, paletteAdd, paletteFromArt, paletteRemove, paletteSet, pasteSel, pickColor, reduceOp, replaceOp, resizeCanvasTo, scaleCanvas, selectAll, deselect, snapOp, transformCels, transformSel, updateAnim, updateLayer, type Scope, resetUIForProject } from '../app/actions';
import { emit, ui, useUI } from '../app/ui';
import { Btn, Check, Icon, Num, Resizer, Row, Section, Select, Slider, Swatch, Tabs, TextIn } from '../ui/kit';
import { Thumb } from '../ui/Timeline';
import { DIRS } from '../core/types';

const TABS: [string, string][] = [['tool', 'Tool'], ['layers', 'Layers'], ['palette', 'Palette'], ['canvas', 'Canvas'], ['checks', 'Checks'], ['anim', 'Animation'], ['export', 'Export'], ['project', 'Project']];

export default function RightPanel() {
  const s = useUI();
  return (
    <>
      <Resizer onDrag={(d) => ui.set({ panelW: Math.max(240, Math.min(520, s.panelW - d)) })} />
      <div style={{ width: s.panelW }} className="shrink-0 flex flex-col bg-[#1a1b20] min-h-0">
        <Tabs tabs={TABS} value={s.tab} onChange={(t) => ui.set({ tab: t })} />
        <div className="flex-1 overflow-y-auto">{s.tab === 'tool' ? <ToolTab /> : s.tab === 'layers' ? <LayersTab /> : s.tab === 'palette' ? <PaletteTab /> : s.tab === 'canvas' ? <CanvasTab /> : s.tab === 'checks' ? <ChecksTab /> : s.tab === 'anim' ? <AnimTab /> : s.tab === 'export' ? <ExportTab /> : <ProjectTab />}</div>
      </div>
    </>
  );
}
function ColorPick() {
  const s = useUI(); const p = useProject();
  return (
    <Section title="Colour">
      <div className="flex items-center gap-2">
        <input type="color" value={s.color} onChange={(e) => pickColor(e.target.value)} className="w-9 h-9 bg-transparent border border-white/20 rounded" title="Primary colour picker" />
        <TextIn value={s.color} onChange={(v) => /^#[0-9a-f]{6}$/i.test(v) && pickColor(v.toLowerCase())} w="w-24" />
        <input type="color" value={s.color2} onChange={(e) => pickColor(e.target.value, true)} className="w-7 h-7 bg-transparent border border-white/20 rounded" title="Secondary colour (right mouse button)" />
        <Btn small title="Swap primary/secondary" onClick={() => ui.set({ color: s.color2, color2: s.color })}>⇄</Btn>
        <Btn small icon="plus" title="Add primary colour to palette" onClick={() => paletteAdd(s.color)} />
      </div>
      <div className="text-[11px] text-zinc-500">Recent</div>
      <div className="flex flex-wrap gap-1">{s.recent.length ? s.recent.map((c) => <Swatch key={c} c={c} onClick={() => pickColor(c)} onContext={() => pickColor(c, true)} active={c === s.color} />) : <span className="text-[11px] text-zinc-600">Colours you use appear here.</span>}</div>
      <div className="text-[11px] text-zinc-500">Palette: {p.palette.name}{p.palette.locked ? ' (locked)' : ''}</div>
      <div className="flex flex-wrap gap-1">{p.palette.colors.map((c) => <Swatch key={c} c={c} onClick={() => pickColor(c)} onContext={() => pickColor(c, true)} active={c === s.color} />)}</div>
    </Section>
  );
}
function ToolTab() {
  const s = useUI(); const l = curLayer();
  return (
    <>
      <ColorPick />
      <Section title="Tool settings">
        <Row label="Brush size"><Num value={s.brush} min={1} max={16} onChange={(v) => ui.set({ brush: Math.round(v) })} /><span className="text-zinc-600">px (square)</span></Row>
        <Row label="Dithering"><Select value={String(s.dither)} onChange={(v) => ui.set({ dither: +v })} options={DITHERS.map((d, i) => [String(i), d])} /></Row>
        <div className="grid grid-cols-2 gap-1.5">
          <Check checked={s.symX} onChange={(v) => ui.set({ symX: v })} label="Mirror X" title="Symmetry drawing across the vertical centre" /><Check checked={s.symY} onChange={(v) => ui.set({ symY: v })} label="Mirror Y" />
          <Check checked={s.tile} onChange={(v) => ui.set({ tile: v })} label="Tile mode" title="Drawing wraps around the edges; neighbours are previewed" /><Check checked={s.pixelPerfect} onChange={(v) => ui.set({ pixelPerfect: v })} label="Pixel-perfect" title="Removes L-shaped corners from 1px strokes" />
          <Check checked={s.contiguous} onChange={(v) => ui.set({ contiguous: v })} label="Contiguous fill/wand" /><Check checked={s.replaceAllFrames} onChange={(v) => ui.set({ replaceAllFrames: v })} label="Replace in all frames" />
        </div>
        {l && <div className="flex items-center gap-2 text-[11px] text-zinc-500">Active layer: <b className="text-zinc-300">{l.name}</b> <Check checked={l.alphaLock} onChange={(v) => updateLayer(l.id, { alphaLock: v })} label="Alpha lock" title="Painting only affects already-opaque pixels" /></div>}
      </Section>
      <Section title="Selection">
        <div className="flex flex-wrap gap-1"><Btn small onClick={selectAll}>All</Btn><Btn small onClick={deselect}>Deselect</Btn><Btn small icon="copy" onClick={copySel}>Copy</Btn><Btn small onClick={cutSel}>Cut</Btn><Btn small icon="paste" onClick={pasteSel}>Paste</Btn><Btn small onClick={dupSel}>Duplicate</Btn><Btn small icon="trash" onClick={deleteSel}>Delete</Btn></div>
        <div className="flex flex-wrap gap-1"><Btn small icon="flipH" onClick={() => transformSel('flipH')}>Flip H</Btn><Btn small icon="flipV" onClick={() => transformSel('flipV')}>Flip V</Btn><Btn small icon="rot" onClick={() => transformSel('rot')}>Rotate 90°</Btn></div>
        <div className="text-[11px] text-zinc-500">Without a selection, transforms apply to the whole layer cel. Shift = add, Alt = subtract while selecting. Selections keep transparency.</div>
      </Section>
    </>
  );
}
function LayersTab() {
  const p = useProject(); const s = useUI(); const l = curLayer(); const [renaming, setRenaming] = useState<string | null>(null);
  const groups = p.layers.filter((x) => x.kind === 'group');
  return (
    <>
      <Section title="Layers" right={<div className="flex gap-1"><Btn small icon="plus" title="Add layer" onClick={() => addLayer('normal')} /><Btn small icon="layers" title="Add group" onClick={() => addLayer('group')} /><Btn small title="Add reference layer (never exported)" onClick={() => addLayer('reference')}>Ref</Btn><Btn small title="Add background layer (below everything)" onClick={() => addLayer('background')}>BG</Btn></div>}>
        <div className="space-y-0.5">
          {[...p.layers].reverse().map((x) => (
            <div key={x.id} onClick={() => x.kind !== 'group' && ui.set({ layerId: x.id })} className={`flex items-center gap-1 rounded px-1 h-7 text-[12px] cursor-pointer ${x.id === s.layerId ? 'bg-cyan-500/20 ring-1 ring-cyan-400/40' : 'hover:bg-white/5'}`} style={{ marginLeft: x.parent ? 14 : 0 }}>
              <button title="Show / hide" onClick={(e) => { e.stopPropagation(); updateLayer(x.id, { visible: !x.visible }); }} className={x.visible ? 'text-zinc-200' : 'text-zinc-600'}><Icon n={x.visible ? 'eye' : 'eyeoff'} s={14} /></button>
              <button title="Lock / unlock editing" onClick={(e) => { e.stopPropagation(); updateLayer(x.id, { locked: !x.locked }); }} className={x.locked ? 'text-amber-400' : 'text-zinc-600'}><Icon n={x.locked ? 'lock' : 'unlock'} s={14} /></button>
              {renaming === x.id ? <input autoFocus defaultValue={x.name} className="flex-1 min-w-0 h-5 bg-black/40 border border-cyan-500/50 rounded px-1 text-[12px]" onBlur={(e) => { updateLayer(x.id, { name: e.target.value || x.name }, 'Rename layer'); setRenaming(null); }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
                : <span className="flex-1 truncate" onDoubleClick={() => setRenaming(x.id)} title="Double-click to rename">{x.kind === 'group' ? '▾ ' : ''}{x.name}</span>}
              {x.kind !== 'normal' && <span className="text-[9px] uppercase px-1 rounded bg-white/10 text-zinc-400">{x.kind === 'reference' ? 'ref' : x.kind === 'background' ? 'bg' : x.kind === 'effect' ? 'fx' : 'grp'}</span>}
              <button title="Move up" onClick={(e) => { e.stopPropagation(); moveLayer(x.id, 1); }} className="text-zinc-500 hover:text-white"><Icon n="up" s={12} /></button>
              <button title="Move down" onClick={(e) => { e.stopPropagation(); moveLayer(x.id, -1); }} className="text-zinc-500 hover:text-white"><Icon n="down" s={12} /></button>
            </div>
          ))}
        </div>
      </Section>
      {l && <Section title={`Layer properties – ${l.name}`}>
        <Row label="Opacity"><Slider min={0} max={1} step={0.05} value={l.opacity} onChange={(v) => updateLayer(l.id, { opacity: v })} /><span className="w-8 text-right">{Math.round(l.opacity * 100)}%</span></Row>
        <Row label="Kind"><Select value={l.kind} onChange={(v) => updateLayer(l.id, { kind: v as typeof l.kind })} options={[['normal', 'Normal'], ['reference', 'Reference (not exported)'], ['background', 'Background (optional export)'], ...(l.kind === 'effect' ? [['effect', 'Effect (edit in Effects)'] as [string, string]] : [])]} /></Row>
        <Row label="Group"><Select value={l.parent ?? ''} onChange={(v) => updateLayer(l.id, { parent: v || null })} options={[['', '— none —'], ...groups.map((g) => [g.id, g.name] as [string, string])]} /></Row>
        <div className="flex flex-wrap gap-1"><Btn small icon="copy" onClick={() => dupLayer(l.id)}>Duplicate</Btn><Btn small onClick={() => mergeDown(l.id)}>Merge down</Btn><Btn small danger icon="trash" onClick={() => deleteLayer(l.id)}>Delete</Btn></div>
      </Section>}
      <Section title="Reference overlay">
        <Check checked={s.refGhost} onChange={(v) => ui.set({ refGhost: v })} label="Show character reference view behind canvas" title="Uses the Character Setup reference for this animation's direction. Display only; never exported." />
      </Section>
    </>
  );
}
function PaletteTab() {
  const p = useProject(); const s = useUI(); const file = useRef<HTMLInputElement>(null); const [selI, setSelI] = useState<number | null>(null); const [inArt, setInArt] = useState(true);
  const usage = projectColorUsage(p, curAnim()); const pal = new Set(p.palette.colors.map((c) => c.toLowerCase())); const total = [...usage.values()].reduce((a, b) => a + b, 0);
  const off = [...usage.entries()].filter(([c]) => !pal.has(c.slice(0, 7))).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <Section title={`Palette – ${p.palette.name}`} right={<Btn small icon={p.palette.locked ? 'lock' : 'unlock'} active={p.palette.locked} title="Palette lock: drawing with colours outside the palette is blocked" onClick={() => { store.commit('Palette lock'); p.palette.locked = !p.palette.locked; store.touch(); }}>Lock</Btn>}>
        <div className="flex flex-wrap gap-1">{p.palette.colors.map((c, i) => <Swatch key={c + i} c={c} size={20} active={i === selI} onClick={() => { setSelI(i); pickColor(c); }} onContext={() => pickColor(c, true)} />)}</div>
        <div className="text-[11px] text-zinc-500">Click = primary · right-click = secondary · select a swatch to edit it.</div>
        {selI !== null && p.palette.colors[selI] && <div className="flex items-center gap-1.5">
          <input type="color" value={p.palette.colors[selI]} onChange={(e) => paletteSet(selI, e.target.value, inArt)} className="w-8 h-7 bg-transparent" /><span className="text-[11px]">{p.palette.colors[selI]}</span>
          <Check checked={inArt} onChange={setInArt} label="update artwork" title="Replace this colour everywhere in the project" /><Btn small danger icon="trash" onClick={() => { paletteRemove(selI); setSelI(null); }} />
        </div>}
        <div className="flex flex-wrap gap-1"><Btn small icon="plus" onClick={() => paletteAdd(s.color)}>Add current</Btn><Btn small onClick={paletteFromArt} title="Replace palette by colours used in the current frame">From artwork</Btn><Btn small icon="import" onClick={() => file.current?.click()}>Import</Btn><Btn small icon="export" onClick={() => exportPalette('gpl')}>.gpl</Btn><Btn small onClick={() => exportPalette('hex')}>.hex</Btn></div>
        <input ref={file} type="file" accept=".gpl,.hex,.pal,.txt" hidden onChange={(e) => e.target.files?.[0] && importPaletteFile(e.target.files[0])} />
      </Section>
      <Section title={`Colour usage (${usage.size} colours, ${total}px)`}>
        <div className="max-h-48 overflow-auto space-y-0.5">{[...usage.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => <div key={c} className="flex items-center gap-2 text-[11px] text-zinc-400"><Swatch c={c.slice(0, 7)} size={12} /><span className="w-16">{c}</span><div className="flex-1 h-1.5 bg-white/5 rounded"><div className="h-full bg-cyan-500/60 rounded" style={{ width: `${(n / total) * 100}%` }} /></div><span className="w-10 text-right">{n}</span>{!pal.has(c.slice(0, 7)) && <span className="text-red-400" title="Not in palette">!</span>}</div>)}</div>
        {off.length > 0 && <div className="text-[11px] text-amber-400">{off.length} colour(s) are not in the palette.</div>}
      </Section>
      <Section title="Replace / reduce">
        <ReplaceBox />
      </Section>
    </>
  );
}
function ReplaceBox() {
  const p = useProject(); const s = useUI(); const [from, setFrom] = useState(s.color); const [scope, setScope] = useState<Scope>('frame'); const [n, setN] = useState(8);
  return (
    <>
      <Row label="Replace"><input type="color" value={from} onChange={(e) => setFrom(e.target.value)} className="w-7 h-6 bg-transparent" /><span>→</span><div className="w-6 h-6 rounded border border-white/20" style={{ background: s.color }} title="Primary colour" /><Btn small onClick={() => replaceOp(scope, from, s.color)}>Replace</Btn></Row>
      <Row label="Scope"><Select value={scope} onChange={(v) => setScope(v as Scope)} options={[['cel', 'Active layer cel'], ['frame', 'Current frame'], ['anim', 'Whole animation'], ['all', 'Whole project']]} /></Row>
      <Row label="Reduce to"><Num value={n} min={2} max={64} onChange={setN} /><Btn small onClick={() => reduceOp(scope, n)}>Reduce colours</Btn></Row>
      <Btn small onClick={() => snapOp(scope)} title="Maps every pixel to the nearest palette colour">Snap to palette ({p.palette.colors.length})</Btn>
    </>
  );
}
function CanvasTab() {
  const p = useProject(); const [w, setW] = useState(p.w), [h, setH] = useState(p.h), [ax, setAx] = useState(1), [ay, setAy] = useState(1); const [scope, setScope] = useState<Scope>('frame'); const [diag, setDiag] = useState(false);
  return (
    <>
      <Section title={`Canvas – ${p.w}×${p.h}`}>
        <Row label="Size"><Num value={w} min={1} max={512} onChange={setW} /><span>×</span><Num value={h} min={1} max={512} onChange={setH} /></Row>
        <div className="flex items-center gap-2"><span className="text-[11px] text-zinc-500">Anchor</span><div className="grid grid-cols-3 gap-0.5">{[0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => <button key={`${x}${y}`} onClick={() => { setAx(x); setAy(y); }} className={`w-4 h-4 rounded-sm border ${ax === x && ay === y ? 'bg-cyan-400 border-cyan-300' : 'bg-white/5 border-white/20'}`} />))}</div></div>
        <div className="flex flex-wrap gap-1"><Btn small onClick={() => resizeCanvasTo(w, h, ax / 2, ay / 2)}>Resize canvas</Btn><Btn small onClick={cropToContent}>Crop to content</Btn><Btn small onClick={cropToSelection}>Crop to selection</Btn></div>
        <div className="flex gap-1 items-center"><span className="text-[11px] text-zinc-500">Scale (nearest)</span>{[2, 3, 4].map((f) => <Btn key={f} small onClick={() => scaleCanvas(f)}>×{f}</Btn>)}</div>
        <div className="flex flex-wrap gap-1"><Btn small icon="flipH" onClick={() => transformCels('flipH', 'all')} title="Flip every layer of every frame">Flip canvas H</Btn><Btn small icon="flipV" onClick={() => transformCels('flipV', 'all')}>Flip V</Btn><Btn small icon="rot" onClick={() => transformCels('rot', 'all')}>Rotate 90°</Btn></div>
        <div className="text-[11px] text-zinc-500">All canvas operations are exact (nearest-neighbour) and apply to every frame and layer.</div>
      </Section>
      <Section title="Pixel utilities">
        <Row label="Scope"><Select value={scope} onChange={(v) => setScope(v as Scope)} options={[['cel', 'Active layer cel'], ['frame', 'Current frame'], ['anim', 'Whole animation'], ['all', 'Whole project']]} /></Row>
        <div className="flex flex-wrap items-center gap-1"><Btn small onClick={() => outlineOp(scope, diag)} title="Adds an outline in the primary colour around opaque pixels">Generate outline</Btn><Check checked={diag} onChange={setDiag} label="8-way" /><Btn small onClick={() => cleanupOp(scope)} title="Removes isolated single pixels">Outline cleanup</Btn></div>
      </Section>
    </>
  );
}
function ChecksTab() {
  const p = useProject(); const s = useUI(); const [on, setOn] = useState<Set<CheckKind>>(new Set(Object.keys(CHECK_LABEL) as CheckKind[]));
  const run = () => { ui.set({ issues: runChecks(p, curAnim(), on) }); emit('checks:run'); };
  const sug = s.issues ? cleanupSuggestions(s.issues) : [];
  return (
    <>
      <Section title="Pixel consistency checks">
        <div className="text-[11px] text-zinc-500">Checks only report problems. They never change your artwork.</div>
        <div className="grid grid-cols-1 gap-1">{(Object.keys(CHECK_LABEL) as CheckKind[]).map((k) => <Check key={k} checked={on.has(k)} onChange={(v) => { const n = new Set(on); v ? n.add(k) : n.delete(k); setOn(n); }} label={CHECK_LABEL[k]} />)}</div>
        <div className="flex gap-1"><Btn icon="check" onClick={run}>Run checks on "{curAnim().name}"</Btn>{s.issues && <Btn onClick={() => ui.set({ issues: null })}>Clear</Btn>}</div>
      </Section>
      {s.issues && <Section title={`Results (${s.issues.length})`}>
        {!s.issues.length && <div className="text-emerald-400 text-xs">No issues found with the selected checks.</div>}
        {s.issues.map((i, k) => <div key={k} onClick={() => ui.set({ frameIdx: i.frame })} className="flex items-start gap-2 text-[11px] cursor-pointer hover:bg-white/5 rounded p-1"><span className="w-2 h-2 mt-1 rounded-full shrink-0" style={{ background: issueColor(i.kind) }} /><span><b className="text-zinc-300">F{i.frame + 1}</b> {CHECK_LABEL[i.kind]}: {i.message}</span></div>)}
        {sug.length > 0 && <><div className="text-[11px] text-zinc-400 pt-1">Suggestions (rule-based, nothing applied):</div>{sug.map((t) => <div key={t} className="text-[11px] text-zinc-500">• {t}</div>)}</>}
      </Section>}
    </>
  );
}
function AnimTab() {
  const p = useProject(); const a = curAnim(); const fi = curFrameIdx();
  return (
    <>
      <Section title="Animation properties">
        <Row label="Name"><TextIn value={a.name} onChange={(v) => updateAnim({ name: v })} /></Row>
        <Row label="Direction"><Select value={a.dir} onChange={(v) => updateAnim({ dir: v as typeof a.dir })} options={[['none', 'None'], ...DIRS.map((d) => [d, d] as [string, string])]} /></Row>
        <Row label="Playback"><Select value={a.mode} onChange={(v) => updateAnim({ mode: v as typeof a.mode })} options={[['loop', 'Loop'], ['once', 'Play once'], ['pingpong', 'Ping-pong']]} /></Row>
        <div className="text-[11px] text-zinc-500">{a.frames.length} frames · {a.fps} FPS · {(a.frames.reduce((x, f) => x + f.duration, 0) / 1000).toFixed(2)}s{a.source ? ' · baked from a rig clip' : ''}</div>
      </Section>
      <Section title="Preview"><div className="flex justify-center p-2 bg-black/30 rounded"><Thumb frame={a.frames[fi]} scale={Math.max(1, Math.min(6, Math.floor(160 / Math.max(p.w, p.h))))} /></div></Section>
    </>
  );
}
function ExportTab() {
  const p = useProject(); const e = p.export; const set = (patch: Partial<typeof e>) => { store.commit('Export settings'); Object.assign(p.export, patch); store.touch(); };
  return (
    <Section title="Export settings (saved with the project)">
      <Row label="Layout"><Select value={e.layout} onChange={(v) => set({ layout: v as typeof e.layout })} options={['horizontal', 'vertical', 'grid']} /></Row>
      {e.layout === 'grid' && <Row label="Columns"><Num value={e.columns} min={1} max={64} onChange={(v) => set({ columns: Math.round(v) })} /></Row>}
      <Row label="Padding"><Num value={e.padding} min={0} max={32} onChange={(v) => set({ padding: Math.round(v) })} /></Row><Row label="Spacing"><Num value={e.spacing} min={0} max={32} onChange={(v) => set({ spacing: Math.round(v) })} /></Row>
      <Row label="Scale"><Select value={String(e.scale)} onChange={(v) => set({ scale: +v })} options={['1', '2', '3', '4', '8']} /><span className="text-zinc-600">integer</span></Row>
      <Row label="Preset"><Select value={e.preset} onChange={(v) => set({ preset: v as typeof e.preset })} options={[['generic', 'Generic JSON'], ['godot', 'Godot SpriteFrames (.tres)'], ['unity', 'Unity sprite JSON']]} /></Row>
      <Row label="Background"><Select value={e.bg === 'transparent' ? 'transparent' : 'color'} onChange={(v) => set({ bg: v === 'transparent' ? 'transparent' : '#202020' })} options={[['transparent', 'Transparent'], ['color', 'Solid colour']]} />{e.bg !== 'transparent' && <input type="color" value={e.bg} onChange={(ev) => set({ bg: ev.target.value })} className="w-7 h-6 bg-transparent" />}</Row>
      <Check checked={e.metadata} onChange={(v) => set({ metadata: v })} label="Write metadata (names, durations, frame rects)" /><Check checked={e.includeBackground} onChange={(v) => set({ includeBackground: v })} label="Include background layers" />
      <Btn icon="export" onClick={() => ui.set({ modal: 'export' })}>Open export dialog…</Btn>
    </Section>
  );
}
function ProjectTab() {
  const p = useProject();
  return (
    <>
      <Section title="Project settings">
        <Row label="Name"><TextIn value={p.name} onChange={(v) => { store.commit('Rename project'); p.name = v || 'Untitled'; store.touch(); }} /></Row>
        <div className="text-[11px] text-zinc-500 space-y-0.5"><div>Canvas {p.w}×{p.h}px · format v{p.version}</div><div>{p.anims.length} animations · {p.layers.length} layers · {p.rigClips.length} rig clips</div><div>Created {new Date(p.created).toLocaleString()}</div></div>
        <div className="flex gap-1"><Btn small icon="new" onClick={() => ui.set({ modal: 'new' })}>New…</Btn><Btn small icon="open" onClick={() => ui.set({ modal: 'open' })}>Open…</Btn><Btn small icon="settings" onClick={() => ui.set({ modal: 'settings' })}>Settings</Btn></div>
      </Section>
      <Section title="Undo history"><div className="text-[11px] text-zinc-500">{store.undoStack.length} undo steps available: {store.undoStack.slice(-6).reverse().map((u) => u.label).join(' · ') || '—'}</div></Section>
    </>
  );
}
export const _x = [hexToRgba, resetUIForProject];
