import { useEffect, useRef, useState } from 'react';
import { store, useProject, listProjects, loadLocal, deleteLocal, hasBackup, readAutosave, deserialize } from '../core/store';
import { runExport, downloadFiles, type ExportRequest } from '../core/exporter';
import { testConnection, CAPABILITIES, type ConnStatus } from '../core/assist';
import { confirmDiscard, confirmDo, curAnim, curFrameIdx, importImage, loadProject, loadSample, newProjectNow, openFile, type ImportMode } from '../app/actions';
import { COMMANDS } from '../app/commands';
import { SHORTCUTS, pretty } from '../app/shortcuts';
import { emit, toast, ui, useUI } from '../app/ui';
import { DIRS, type Dir } from '../core/types';
import { Btn, Check, Icon, Modal, Num, Row, Select, TextIn } from './kit';

export function ShortcutTable() {
  const groups = [...new Set(SHORTCUTS.map((s) => s.group))];
  return <div className="grid md:grid-cols-2 gap-x-8 gap-y-3 text-[12px]">{groups.map((g) => <div key={g}><div className="text-[11px] uppercase tracking-wider text-cyan-400/80 mb-1">{g}</div>{SHORTCUTS.filter((s) => s.group === g).map((s) => <div key={s.id} className="flex justify-between py-0.5 border-b border-white/5"><span className="text-zinc-300">{s.label}</span><kbd className="px-1.5 rounded bg-white/10 text-zinc-200 font-mono text-[11px]">{pretty(s.key)}</kbd></div>)}</div>)}</div>;
}
function NewDialog() {
  const [name, setName] = useState('My Character'); const [w, setW] = useState(48); const [h, setH] = useState(64);
  return (
    <Modal title="New project" onClose={() => ui.set({ modal: null })} w="w-[440px]">
      <div className="space-y-3"><Row label="Name"><TextIn value={name} onChange={setName} /></Row><Row label="Canvas"><Num value={w} min={1} max={512} onChange={setW} /><span>×</span><Num value={h} min={1} max={512} onChange={setH} /><span className="text-zinc-600">px</span></Row>
        <div className="flex flex-wrap gap-1">{[[16, 16], [32, 32], [32, 48], [48, 64], [64, 64], [128, 128]].map(([a, b]) => <Btn key={`${a}${b}`} small onClick={() => { setW(a); setH(b); }}>{a}×{b}</Btn>)}</div>
        <div className="flex justify-end gap-2"><Btn onClick={() => ui.set({ modal: null })}>Cancel</Btn><Btn active icon="check" onClick={() => confirmDiscard() && newProjectNow(name || 'Untitled', w, h)}>Create project</Btn></div></div>
    </Modal>
  );
}
function OpenDialog() {
  const list = listProjects(); const auto = readAutosave(); const file = useRef<HTMLInputElement>(null); const [, bump] = useState(0);
  const open = (n: string, bak = false) => { if (!confirmDiscard()) return; try { const r = loadLocal(n, bak); loadProject(r.project, r.warnings, n); emit('project:open'); toast(`Opened "${n}"${bak ? ' (backup)' : ''}.`, 'ok'); } catch (e) { toast((e as Error).message, 'error'); } };
  return (
    <Modal title="Open project" onClose={() => ui.set({ modal: null })} w="w-[560px]">
      <div className="space-y-4 text-[12px]">
        {auto && <div className="rounded border border-amber-500/40 bg-amber-500/10 p-3 flex items-center gap-2"><Icon n="warn" /><span className="flex-1">Autosave from {new Date(auto.ts).toLocaleString()} is available (crash recovery).</span><Btn small onClick={() => { try { const r = deserialize(auto.json); if (confirmDiscard()) { loadProject(r.project, r.warnings); toast('Recovered autosave. Save to keep it.', 'ok'); } } catch (e) { toast((e as Error).message, 'error'); } }}>Recover</Btn></div>}
        <div><div className="text-zinc-400 mb-1">Saved in this browser (recent first)</div>
          {!list.length && <div className="text-zinc-600 p-3 border border-dashed border-white/10 rounded">No saved projects yet. Use Save (Ctrl+S) or open a sample below.</div>}
          {list.map((e) => <div key={e.name} className="flex items-center gap-2 py-1 border-b border-white/5"><Icon n="film" s={14} /><span className="flex-1 truncate">{e.name}</span><span className="text-zinc-600">{new Date(e.ts).toLocaleString()}</span><Btn small onClick={() => open(e.name)}>Open</Btn>{hasBackup(e.name) && <Btn small title="Previous save" onClick={() => open(e.name, true)}>Backup</Btn>}<Btn small danger icon="trash" onClick={() => { if (confirmDo(`Delete "${e.name}" from browser storage?`)) { deleteLocal(e.name); bump((n) => n + 1); } }} /></div>)}
        </div>
        <div><div className="text-zinc-400 mb-1">From file</div><Btn icon="open" onClick={() => file.current?.click()}>Choose .pmstudio.json…</Btn><input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f && confirmDiscard()) openFile(f); }} /></div>
        <div><div className="text-zinc-400 mb-1">Sample projects</div><div className="flex flex-wrap gap-2"><Btn onClick={() => loadSample('knight')}>Knight (4 dirs, rigged)</Btn><Btn onClick={() => loadSample('mage')}>Mage (4 dirs, rigged)</Btn><Btn onClick={() => loadSample('practice')}>Blank practice canvas</Btn></div></div>
      </div>
    </Modal>
  );
}
function ExportDialog() {
  const p = useProject(); const s = useUI(); const a = curAnim(); const [kind, setKind] = useState<ExportRequest['kind']>('sheet'); const [scope, setScope] = useState<ExportRequest['scope']>('anim'); const [animId, setAnimId] = useState(a.id); const [err, setErr] = useState('');
  const an = p.anims.find((x) => x.id === animId) ?? a; const count = kind === 'png' ? 1 : scope === 'current' ? 1 : scope === 'selected' ? s.range[1] - s.range[0] + 1 : scope === 'all' ? p.anims.reduce((x, y) => x + y.frames.length, 0) : an.frames.length;
  const go = async () => {
    setErr(''); const sel = Array.from({ length: s.range[1] - s.range[0] + 1 }, (_, i) => s.range[0] + i);
    try {
      ui.set({ busy: { label: 'Preparing export', done: 0, total: count } });
      const files = await runExport(p, { kind, scope: kind === 'png' ? 'current' : scope, animId, frameIndex: curFrameIdx(), selected: sel }, (done, total, label) => ui.set({ busy: { label, done, total } }));
      await downloadFiles(files, `${p.name.replace(/\W+/g, '_')}_${kind}.zip`); emit(kind === 'sheet' ? 'export:sheet' : kind === 'gif' ? 'export:gif' : 'export:png'); toast(`Exported ${files.length} file(s).`, 'ok'); ui.set({ busy: null, modal: null });
    } catch (e) { ui.set({ busy: null }); setErr((e as Error).message); }
  };
  return (
    <Modal title="Export" onClose={() => !s.busy && ui.set({ modal: null })} w="w-[540px]">
      <div className="space-y-3 text-[12px]">
        <Row label="Format"><Select value={kind} onChange={(v) => setKind(v as ExportRequest['kind'])} options={[['png', 'PNG – current frame'], ['sequence', 'PNG frame sequence (zip)'], ['sheet', 'Sprite sheet + metadata'], ['gif', 'Animated GIF']]} /></Row>
        {kind !== 'png' && <Row label="Animation"><Select value={animId} onChange={setAnimId} options={p.anims.map((x) => [x.id, `${x.name} (${x.frames.length} frames)`] as [string, string])} /></Row>}
        {kind !== 'png' && <Row label="Frames"><Select value={scope} onChange={(v) => setScope(v as ExportRequest['scope'])} options={[['anim', 'All frames of the animation'], ['selected', `Selected range (${s.range[0] + 1}–${s.range[1] + 1})`], ['current', 'Current frame only'], ...(kind !== 'gif' ? [['all', 'ALL animations (one row each in a sheet)'] as [string, string]] : [])]} /></Row>}
        <div className="rounded bg-black/30 p-2 text-zinc-400 space-y-0.5"><div>{count} frame(s) · {p.w * p.export.scale}×{p.h * p.export.scale}px per frame (scale ×{p.export.scale}, nearest neighbour)</div>
          {kind === 'sheet' && <div>Layout {p.export.layout}{p.export.layout === 'grid' ? ` (${p.export.columns} cols)` : ''} · padding {p.export.padding} · spacing {p.export.spacing} · preset {p.export.preset}{p.export.metadata ? ' + metadata' : ''}</div>}
          <div>Transparency preserved · reference layers & onion skin never exported · background layers {p.export.includeBackground ? 'included' : 'excluded'}</div><div className="text-zinc-500">Change layout, padding, scale and presets in the right panel → Export tab.</div></div>
        {s.busy && <div><div className="flex justify-between text-zinc-400"><span>{s.busy.label}</span><span>{s.busy.done}/{s.busy.total}</span></div><div className="h-2 bg-white/10 rounded overflow-hidden"><div className="h-full bg-cyan-400 transition-all" style={{ width: `${(s.busy.done / Math.max(1, s.busy.total)) * 100}%` }} /></div></div>}
        {err && <div className="text-red-400">Export failed: {err}</div>}
        <div className="flex justify-end gap-2"><Btn disabled={!!s.busy} onClick={() => ui.set({ modal: null })}>Cancel</Btn><Btn active icon="export" disabled={!!s.busy} onClick={go}>Export</Btn></div>
      </div>
    </Modal>
  );
}
function ImportDialog() {
  const p = useProject(); const [mode, setMode] = useState<ImportMode>('layer'); const [fw, setFw] = useState(p.w); const [fh, setFh] = useState(p.h); const [dir, setDir] = useState<Dir>('front'); const file = useRef<HTMLInputElement>(null); const [f, setF] = useState<File | null>(null);
  return (
    <Modal title="Import image" onClose={() => ui.set({ modal: null })} w="w-[480px]">
      <div className="space-y-3 text-[12px]">
        <div className="flex items-center gap-2"><Btn icon="import" onClick={() => file.current?.click()}>Choose PNG…</Btn><span className="text-zinc-400 truncate">{f?.name ?? 'No file selected'}</span><input ref={file} type="file" accept="image/*" hidden onChange={(e) => setF(e.target.files?.[0] ?? null)} /></div>
        <Row label="Import as"><Select value={mode} onChange={(v) => setMode(v as ImportMode)} options={[['layer', 'New layer in this project'], ['project', 'New project sized to the image'], ['frames', 'Sprite sheet → animation frames'], ['view', 'Character reference view']]} /></Row>
        {mode === 'frames' && <Row label="Frame size"><Num value={fw} min={1} onChange={setFw} /><span>×</span><Num value={fh} min={1} onChange={setFh} /></Row>}
        {mode === 'view' && <Row label="Direction"><Select value={dir} onChange={(v) => setDir(v as Dir)} options={DIRS} /></Row>}
        <div className="text-zinc-500">Pixels are imported 1:1 with transparency preserved. Nothing is resampled.{mode === 'project' && ' This replaces the current project.'}</div>
        <div className="flex justify-end gap-2"><Btn onClick={() => ui.set({ modal: null })}>Cancel</Btn><Btn active disabled={!f} onClick={() => { if (!f) return; if (mode === 'project' && !confirmDiscard()) return; importImage(f, mode, { fw, fh, dir }); }}>Import</Btn></div>
      </div>
    </Modal>
  );
}
function SettingsDialog() {
  const p = useProject(); const [st, setSt] = useState<ConnStatus | null>(null); const a = p.assist; const set = (patch: Partial<typeof a>) => { store.commit('Assistant settings'); Object.assign(p.assist, patch); store.touch(); };
  return (
    <Modal title="Settings" onClose={() => ui.set({ modal: null })} w="w-[600px]">
      <div className="space-y-4 text-[12px]">
        <div><div className="text-zinc-300 font-medium mb-1">Optional assistant (off by default, no cloud required)</div>
          <Row label="Provider"><Select value={a.provider} onChange={(v) => set({ provider: v as typeof a.provider })} options={[['none', 'Disabled (offline)'], ['ollama', 'Local Ollama'], ['http', 'Custom local HTTP endpoint']]} /></Row>
          {a.provider !== 'none' && <><Row label="Endpoint"><TextIn value={a.endpoint} onChange={(v) => set({ endpoint: v })} /></Row><Row label="Model"><TextIn value={a.model} onChange={(v) => set({ model: v })} /></Row>
            <div className="flex items-center gap-2 mt-1"><Btn small onClick={async () => setSt(await testConnection(a))}>Test connection</Btn>{st && <span className={st.ok ? 'text-emerald-400' : 'text-red-400'}>{st.message}</span>}</div></>}
          <div className="mt-2 space-y-0.5">{CAPABILITIES.map((c) => <div key={c.id} className="text-[11px] text-zinc-500"><span className={c.status === 'built-in' ? 'text-emerald-400' : c.status === 'text-llm' ? 'text-amber-300' : 'text-zinc-600'}>● {c.status}</span> {c.label} — <i>{c.needs}</i></div>)}</div>
          <div className="text-[11px] text-zinc-500 mt-1">No models are downloaded automatically. A text model can only suggest motion parameters; it cannot segment images. Suggestions are always editable and need your confirmation.</div></div>
        <div><div className="text-zinc-300 font-medium mb-1">Layout</div><div className="flex gap-2"><Btn small onClick={() => ui.set({ panelW: 300, timelineH: 270 })}>Reset panel sizes</Btn><Btn small danger onClick={() => { if (confirmDo('Clear tutorial progress?')) ui.set({ completed: [], welcomed: false }); }}>Reset tutorial progress</Btn></div><div className="text-[11px] text-zinc-500 mt-1">Panel sizes, workspace, colours, onion settings and tutorial progress are remembered between sessions.</div></div>
      </div>
    </Modal>
  );
}
function SearchDialog() {
  const [q, setQ] = useState(''); const [i, setI] = useState(0); const ref = useRef<HTMLInputElement>(null); useEffect(() => ref.current?.focus(), []);
  const list = COMMANDS.filter((c) => (c.label + ' ' + c.group).toLowerCase().includes(q.toLowerCase())).slice(0, 14); const run = (k: number) => { const c = list[k]; if (!c) return; ui.set({ modal: null }); setTimeout(c.run, 0); };
  return (
    <Modal title="Search commands" onClose={() => ui.set({ modal: null })} w="w-[520px]">
      <input ref={ref} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} placeholder="Type a command… (e.g. flip, export, walk, sample)" className="w-full h-9 rounded bg-black/40 border border-white/15 px-3 text-sm outline-none focus:border-cyan-500/60"
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setI((i + 1) % Math.max(1, list.length)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setI((i - 1 + list.length) % Math.max(1, list.length)); } else if (e.key === 'Enter') run(i); }} />
      <div className="mt-2 max-h-80 overflow-auto">{list.map((c, k) => { const sc = SHORTCUTS.find((s) => s.id === c.id); return <div key={c.id} onClick={() => run(k)} onMouseEnter={() => setI(k)} className={`flex items-center justify-between px-2 h-8 rounded cursor-pointer text-[12px] ${k === i ? 'bg-cyan-500/20' : ''}`}><span><span className="text-zinc-500 mr-2">{c.group}</span>{c.label}</span>{sc && <kbd className="px-1.5 rounded bg-white/10 font-mono text-[11px]">{pretty(sc.key)}</kbd>}</div>; })}{!list.length && <div className="text-zinc-500 p-3 text-sm">No matching command.</div>}</div>
    </Modal>
  );
}
function WelcomeDialog() {
  const s = useUI(); const close = () => ui.set({ modal: null, welcomed: true });
  return (
    <Modal title="Welcome to PixelMotion Studio" onClose={close} w="w-[560px]">
      <div className="space-y-4 text-[13px] text-zinc-300">
        <p>Turn static pixel-art characters into multi-directional animations — frame by frame, with bones, or both — while keeping every pixel under your control.</p>
        <div dir={s.lang === 'fa' ? 'rtl' : 'ltr'} className="rounded bg-cyan-500/10 border border-cyan-400/30 p-3">{s.lang === 'fa' ? 'یک آموزش تعاملی و تصویری فارسی در همین برنامه آماده است. با «شروع آموزش» اولین درس را باز کنید.' : 'An interactive, illustrated tutorial is built into the app. Press “Start tutorial” to open the first lesson.'}</div>
        <Row label="Tutorial language"><Btn small active={s.lang === 'fa'} onClick={() => ui.set({ lang: 'fa' })}>فارسی</Btn><Btn small active={s.lang === 'en'} onClick={() => ui.set({ lang: 'en' })}>English</Btn></Row>
        <div className="flex flex-wrap gap-2"><Btn active icon="book" onClick={() => { ui.set({ modal: null, welcomed: true, ws: 'learn', lessonId: 'c1-start' }); emit('help:open'); }}>Start tutorial</Btn><Btn icon="open" onClick={() => { loadSample('knight'); ui.set({ welcomed: true }); }}>Open the Knight sample</Btn><Btn onClick={close}>Skip</Btn></div>
        <div className="text-[11px] text-zinc-500">Help is always available: F1 opens the Learning Center · Ctrl+K searches every command.</div>
      </div>
    </Modal>
  );
}
function AboutDialog() {
  return <Modal title="About PixelMotion Studio" onClose={() => ui.set({ modal: null })}><div className="text-[12px] text-zinc-400 space-y-2"><p><b className="text-zinc-200">PixelMotion Studio</b> — pixel-art character animation studio. This build is a self-contained, offline web application (React + TypeScript). Projects are stored in the browser or as downloadable <code>.pmstudio.json</code> files.</p><p>Core engines (pixel ops, rigging, IK, keyframes, export, GIF/PNG/ZIP encoders, voxel reference renderer) are pure TypeScript modules under <code>src/core</code> with automated tests in <code>tests/</code>.</p><p>No data leaves your machine unless you configure an optional local assistant endpoint.</p></div></Modal>;
}
export default function Dialogs() {
  const m = useUI().modal;
  return <>{m === 'new' && <NewDialog />}{m === 'open' && <OpenDialog />}{m === 'export' && <ExportDialog />}{m === 'import' && <ImportDialog />}{m === 'settings' && <SettingsDialog />}{m === 'search' && <SearchDialog />}{m === 'welcome' && <WelcomeDialog />}{m === 'shortcuts' && <Modal title="Keyboard shortcuts" onClose={() => ui.set({ modal: null })} w="w-[760px]"><ShortcutTable /></Modal>}{m === 'about' && <AboutDialog />}</>;
}
export const _c = Check;
