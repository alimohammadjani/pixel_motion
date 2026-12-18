// Command registry: powers keyboard shortcuts and the searchable command palette.
import { store } from '../core/store';
import { SHORTCUTS } from './shortcuts';
import * as A from './actions';
import { activeStage } from '../ui/Stage';
import { emit, ui, type Tool, type WS } from './ui';

export interface Command { id: string; label: string; group: string; run: () => void }
const wsCmd = (ws: WS) => () => {
  A.applyFloat(); const st = ui.get(), fromAnimation = ws === 'effects' && st.ws === 'animation';
  ui.set({ ws, playing: false, clipPlaying: false, effectPlaying: false, effectClipId: fromAnimation ? st.clipId : st.effectClipId, frameIdx: fromAnimation ? st.clipT : st.frameIdx });
  emit('ws:' + ws);
};
const table: Record<string, () => void> = {
  'edit.undo': () => { A.applyFloat(); ui.set({ float: null }); store.undo(); A.syncUI(); }, 'edit.redo': () => { store.redo(); A.syncUI(); }, 'edit.redo2': () => { store.redo(); A.syncUI(); },
  'edit.copy': A.copySel, 'edit.cut': A.cutSel, 'edit.paste': A.pasteSel, 'edit.dup': A.dupSel, 'edit.selectAll': A.selectAll, 'edit.deselect': A.deselect, 'edit.delete': A.deleteSel,
  'transform.flipH': () => A.transformSel('flipH'), 'transform.flipV': () => A.transformSel('flipV'), 'transform.rot': () => A.transformSel('rot'),
  'frame.new': A.addFrame, 'frame.dup': A.dupFrame, 'frame.delete': A.deleteFrame, 'frame.prev': () => A.goFrame(A.curFrameIdx() - 1), 'frame.next': () => A.goFrame(A.curFrameIdx() + 1),
  'play.toggle': () => (ui.get().ws === 'animation' ? ui.set({ clipPlaying: !ui.get().clipPlaying }) : ui.get().ws === 'effects' ? ui.set({ effectPlaying: !ui.get().effectPlaying }) : A.togglePlay(false)), 'play.reverse': () => A.togglePlay(true), 'onion.toggle': A.toggleOnion,
  'view.zoomIn': () => activeStage.api?.zoomIn(), 'view.zoomOut': () => activeStage.api?.zoomOut(), 'view.fit': () => activeStage.api?.fit(), 'view.actual': () => activeStage.api?.actual(), 'view.grid': () => ui.set({ grid: !ui.get().grid }),
  'file.new': () => ui.set({ modal: 'new' }), 'file.open': () => ui.set({ modal: 'open' }), 'file.save': A.saveProject, 'file.saveAs': A.saveAsFile, 'file.import': () => ui.set({ modal: 'import' }), 'file.export': () => { emit('export:open'); ui.set({ modal: 'export' }); },
  'app.search': () => ui.set({ modal: 'search' }), 'app.help': () => { ui.set({ ws: 'learn' }); emit('help:open'); }, 'app.settings': () => ui.set({ modal: 'settings' }),
};
for (const t of ['pencil', 'eraser', 'picker', 'fill', 'line', 'rect', 'rectFill', 'ellipse', 'ellipseFill', 'selRect', 'selPoly', 'selLasso', 'wand', 'move', 'replace'] as Tool[]) table['tool.' + t] = () => { ui.set({ ws: 'pixel' }); A.setTool(t); };
for (const w of ['pixel', 'character', 'rigging', 'animation', 'effects', 'ref3d', 'learn'] as WS[]) table['ws.' + w] = wsCmd(w);
export const COMMANDS: Command[] = [
  ...SHORTCUTS.filter((s) => table[s.id]).map((s) => ({ id: s.id, label: s.label, group: s.group, run: table[s.id] })),
  { id: 'x.fps', label: 'Toggle pixel grid & rulers', group: 'View', run: () => ui.set({ rulers: !ui.get().rulers }) },
  { id: 'x.sample.knight', label: 'Open sample project: Knight (4 directions, rigged)', group: 'Samples', run: () => A.loadSample('knight') },
  { id: 'x.sample.mage', label: 'Open sample project: Mage (4 directions, rigged)', group: 'Samples', run: () => A.loadSample('mage') },
  { id: 'x.sample.practice', label: 'Open practice canvas (blank 32×32)', group: 'Samples', run: () => A.loadSample('practice') },
  { id: 'x.shortcuts', label: 'Keyboard shortcut reference', group: 'Help', run: () => ui.set({ modal: 'shortcuts' }) },
  { id: 'x.palette.lock', label: 'Toggle palette lock', group: 'Palette', run: () => { store.commit('Palette lock'); store.p.palette.locked = !store.p.palette.locked; store.touch(); } },
  { id: 'x.layer.add', label: 'Add layer', group: 'Layers', run: () => A.addLayer('normal') },
  { id: 'x.anim.add', label: 'New animation', group: 'Animation', run: () => A.addAnim() },
  { id: 'x.checks', label: 'Run pixel consistency checks', group: 'Quality', run: () => { ui.set({ ws: 'pixel', tab: 'checks' }); } },
  { id: 'x.canvas.crop', label: 'Crop canvas to content', group: 'Canvas', run: A.cropToContent },
  { id: 'x.about', label: 'About PixelMotion Studio', group: 'Help', run: () => ui.set({ modal: 'about' }) },
];
export function runCommand(id: string) { const c = COMMANDS.find((x) => x.id === id); c?.run(); }
