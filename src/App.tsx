import { useEffect, useState, useSyncExternalStore } from 'react';
import { store, useProject, useStoreMeta, readAutosave, deserialize, clearAutosave } from './core/store';
import { SHORTCUTS, normalizeEvent, pretty } from './app/shortcuts';
import { runCommand } from './app/commands';
import { applyFloat, loadProject, runAutosave, saveAsFile, saveProject, syncUI, confirmDo } from './app/actions';
import { emit, hoverInfo, toast, ui, useUI, type WS } from './app/ui';
import { Btn, Icon } from './ui/kit';
import Dialogs from './ui/Dialogs';
import PixelEditor from './workspaces/PixelEditor';
import CharacterSetup from './workspaces/CharacterSetup';
import Rigging from './workspaces/Rigging';
import AnimationStudio from './workspaces/AnimationStudio';
import Effects from './workspaces/Effects';
import Reference3D from './workspaces/Reference3D';
import LearningCenter from './tutorials/LearningCenter';
import { CONTEXT_LESSON } from './tutorials/lessons';

const WORKSPACES: [WS, string, string][] = [['pixel', 'Pixel Editor', 'brush'], ['character', 'Character Setup', 'user'], ['rigging', 'Rigging', 'bone'], ['animation', 'Animation Studio', 'film'], ['effects', 'Effects', 'wand'], ['ref3d', '2.5D / 3D Reference', 'cube'], ['learn', 'Learning Center', 'book']];
const tip = (label: string, id: string) => { const k = SHORTCUTS.find((s) => s.id === id)?.key; return k ? `${label} (${pretty(k)})` : label; };
function HoverCoords() { useSyncExternalStore((f) => { hoverInfo.subs.add(f); return () => { hoverInfo.subs.delete(f); }; }, () => `${hoverInfo.x},${hoverInfo.y}`); return <span className="tabular-nums w-20">x {hoverInfo.x} y {hoverInfo.y}</span>; }

export default function App() {
  const p = useProject(); const meta = useStoreMeta(); const s = useUI(); const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => { syncUI(); }, [store.version]);
  useEffect(() => { document.title = `${meta.dirty ? '• ' : ''}${p.name} – PixelMotion Studio`; });
  useEffect(() => {
    const auto = readAutosave(); if (auto && confirmDo(`Unsaved work from ${new Date(auto.ts).toLocaleString()} was found (crash recovery). Restore it?`)) { try { const r = deserialize(auto.json); loadProject(r.project, r.warnings); toast('Recovered autosave. Save to keep it.', 'ok'); } catch (e) { toast((e as Error).message, 'error'); } } else if (auto) clearAutosave();
    if (!ui.get().welcomed) ui.set({ modal: 'welcome' });
    const iv = setInterval(runAutosave, 15000); const unload = (e: BeforeUnloadEvent) => { if (store.dirty) { runAutosave(); e.preventDefault(); e.returnValue = ''; } }; window.addEventListener('beforeunload', unload);
    return () => { clearInterval(iv); window.removeEventListener('beforeunload', unload); };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement; const typing = /INPUT|TEXTAREA|SELECT/.test(t.tagName) && !/checkbox|range|color|button/.test((t as HTMLInputElement).type ?? ''); const st = ui.get();
      if (e.key === 'Escape' && !st.modal) { if (st.float) applyFloat(); return; }
      if (st.ws === 'pixel' && st.float && !typing && !st.modal && e.key.startsWith('Arrow')) { const d = e.shiftKey ? 8 : 1; const f = st.float; ui.set({ float: { ...f, x: f.x + (e.key === 'ArrowRight' ? d : e.key === 'ArrowLeft' ? -d : 0), y: f.y + (e.key === 'ArrowDown' ? d : e.key === 'ArrowUp' ? -d : 0) } }); e.preventDefault(); return; }
      const key = normalizeEvent(e); const sc = SHORTCUTS.find((x) => x.key === key); if (!sc) return;
      if (typing && !['file.save', 'file.saveAs', 'file.open', 'file.export', 'app.search', 'app.help'].includes(sc.id)) return;
      if (st.modal && sc.id !== 'app.search') return;
      if (st.ws !== 'pixel' && /^(tool\.|edit\.(copy|cut|paste|dup|selectAll|deselect|delete)|transform\.|frame\.|onion\.)/.test(sc.id)) return;
      if (/^(edit\.undo|edit\.redo)/.test(sc.id) && typing) return;
      e.preventDefault(); runCommand(sc.id);
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);
  const go = (w: WS) => runCommand('ws.' + w);
  const sep = <span className="w-px h-5 bg-white/10 mx-1" />;
  return (
    <div className="h-screen flex flex-col bg-[#101114] text-zinc-200 text-sm overflow-hidden" onClick={() => helpOpen && setHelpOpen(false)}>
      <div className="flex items-center gap-1 px-2 h-10 border-b border-white/10 bg-[#17181c] shrink-0">
        <span className="font-semibold text-cyan-300 mr-2 tracking-tight">PixelMotion<span className="text-zinc-400 font-normal"> Studio</span></span>
        <Btn icon="new" title={tip('New project', 'file.new')} onClick={() => runCommand('file.new')}>New</Btn><Btn icon="open" title={tip('Open project', 'file.open')} onClick={() => runCommand('file.open')}>Open</Btn>
        <Btn icon="save" title={tip('Save to browser storage', 'file.save')} onClick={saveProject}>Save</Btn><Btn title={tip('Download project file', 'file.saveAs')} onClick={saveAsFile}>Save As</Btn>
        {sep}<Btn icon="undo" disabled={!meta.canUndo} title={tip(`Undo${meta.undoLabel ? ': ' + meta.undoLabel : ''}`, 'edit.undo')} onClick={() => runCommand('edit.undo')} /><Btn icon="redo" disabled={!meta.canRedo} title={tip(`Redo${meta.redoLabel ? ': ' + meta.redoLabel : ''}`, 'edit.redo')} onClick={() => runCommand('edit.redo')} />
        {sep}<Btn icon="import" title={tip('Import image', 'file.import')} onClick={() => runCommand('file.import')}>Import</Btn><Btn icon="export" title={tip('Export', 'file.export')} onClick={() => runCommand('file.export')}>Export</Btn>
        <span className="ml-3 flex items-center gap-1.5 text-zinc-300"><span className="truncate max-w-48">{p.name}</span>{meta.dirty ? <span title="Unsaved changes" className="w-2 h-2 rounded-full bg-orange-400" /> : <span title="All changes saved" className="text-emerald-400"><Icon n="check" s={12} /></span>}</span>
        <span className="ml-auto flex items-center gap-1">
          <Btn icon="search" title={tip('Search commands', 'app.search')} onClick={() => runCommand('app.search')}>Search</Btn><Btn icon="settings" title={tip('Settings', 'app.settings')} onClick={() => runCommand('app.settings')} />
          <div className="relative" onClick={(e) => e.stopPropagation()}><Btn icon="help" title="Help" active={helpOpen} onClick={() => setHelpOpen(!helpOpen)}>Help</Btn>
            {helpOpen && <div className="absolute right-0 top-8 w-64 rounded-lg border border-white/10 bg-[#1f2025] shadow-xl z-40 py-1 text-[12px]">
              {[['Learning Center', 'F1', () => runCommand('app.help')], ['Help for this workspace', '', () => { ui.set({ ws: 'learn', lessonId: CONTEXT_LESSON[s.ws] }); emit('help:open'); }], ['Keyboard shortcuts', '', () => ui.set({ modal: 'shortcuts' })], ['Welcome tutorial', '', () => ui.set({ modal: 'welcome' })], ['About', '', () => ui.set({ modal: 'about' })]].map(([l, k, f]) => <button key={l as string} onClick={() => { (f as () => void)(); setHelpOpen(false); }} className="w-full flex justify-between px-3 h-8 items-center hover:bg-white/10"><span>{l as string}</span><span className="text-zinc-500">{k as string}</span></button>)}</div>}</div>
        </span>
      </div>
      <div className="flex items-center gap-0.5 px-2 h-9 border-b border-white/10 bg-[#141519] shrink-0">
        {WORKSPACES.map(([w, label, ic]) => <button key={w} onClick={() => go(w)} title={tip(label, 'ws.' + w)} className={`flex items-center gap-1.5 px-3 h-7 rounded text-[12px] ${s.ws === w ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/40' : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'}`}><Icon n={ic === 'brush' ? 'pencil' : ic} s={14} />{label}</button>)}
      </div>
      <div className="flex-1 min-h-0 flex">{s.ws === 'pixel' ? <PixelEditor /> : s.ws === 'character' ? <CharacterSetup /> : s.ws === 'rigging' ? <Rigging /> : s.ws === 'animation' ? <AnimationStudio /> : s.ws === 'effects' ? <Effects /> : s.ws === 'ref3d' ? <Reference3D /> : <LearningCenter />}</div>
      <div className="h-6 shrink-0 flex items-center gap-4 px-3 border-t border-white/10 bg-[#17181c] text-[11px] text-zinc-500">
        <span>{p.w}×{p.h}</span>{s.ws === 'pixel' && <><HoverCoords /><span>Tool: <b className="text-zinc-300">{s.tool}</b></span></>}<span className="truncate">Undo: {meta.undoLabel ?? '—'}</span>
        {s.busy && <span className="flex items-center gap-2 text-cyan-300">{s.busy.label} {s.busy.done}/{s.busy.total}<span className="w-32 h-1.5 bg-white/10 rounded overflow-hidden inline-block"><span className="block h-full bg-cyan-400" style={{ width: `${(s.busy.done / Math.max(1, s.busy.total)) * 100}%` }} /></span></span>}
        <span className="ml-auto">{meta.dirty ? 'Unsaved changes (autosave every 15 s)' : 'Saved'}</span>
      </div>
      <Dialogs />
      <div className="fixed bottom-9 left-1/2 -translate-x-1/2 z-[60] flex flex-col gap-1.5 items-center pointer-events-none">{s.toasts.map((t) => <div key={t.id} className={`px-3 py-1.5 rounded-md text-[12px] shadow-lg border ${t.kind === 'error' ? 'bg-red-950/90 border-red-500/50 text-red-100' : t.kind === 'ok' ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-100' : 'bg-zinc-900/95 border-white/15 text-zinc-100'}`}>{t.msg}</div>)}</div>
    </div>
  );
}
