// Single source of truth for keyboard shortcuts (used by the key handler, command palette and Learning Center).
export interface Shortcut { id: string; key: string; label: string; group: string }
const S = (id: string, key: string, label: string, group: string): Shortcut => ({ id, key, label, group });
export const SHORTCUTS: Shortcut[] = [
  S('tool.pencil', 'p', 'Pencil', 'Tools'), S('tool.eraser', 'e', 'Eraser', 'Tools'), S('tool.picker', 'i', 'Eyedropper', 'Tools'), S('tool.fill', 'g', 'Bucket fill', 'Tools'),
  S('tool.line', 'l', 'Line', 'Tools'), S('tool.rect', 'r', 'Rectangle', 'Tools'), S('tool.rectFill', 'shift+r', 'Filled rectangle', 'Tools'), S('tool.ellipse', 'o', 'Ellipse', 'Tools'),
  S('tool.ellipseFill', 'shift+o', 'Filled ellipse', 'Tools'), S('tool.selRect', 'm', 'Rectangle select', 'Tools'), S('tool.selPoly', 'shift+m', 'Polygon select', 'Tools'),
  S('tool.selLasso', 'q', 'Lasso select', 'Tools'), S('tool.wand', 'w', 'Magic wand', 'Tools'), S('tool.move', 'v', 'Move selection', 'Tools'), S('tool.replace', 'c', 'Color replace', 'Tools'),
  S('edit.undo', 'ctrl+z', 'Undo', 'Edit'), S('edit.redo', 'ctrl+shift+z', 'Redo', 'Edit'), S('edit.redo2', 'ctrl+y', 'Redo (alt)', 'Edit'),
  S('edit.copy', 'ctrl+c', 'Copy selection', 'Edit'), S('edit.cut', 'ctrl+x', 'Cut selection', 'Edit'), S('edit.paste', 'ctrl+v', 'Paste', 'Edit'), S('edit.dup', 'ctrl+j', 'Duplicate selection', 'Edit'),
  S('edit.selectAll', 'ctrl+a', 'Select all', 'Edit'), S('edit.deselect', 'ctrl+d', 'Deselect (applies floating selection)', 'Edit'), S('edit.delete', 'delete', 'Delete selection', 'Edit'),
  S('transform.flipH', 'shift+h', 'Flip horizontally', 'Transform'), S('transform.flipV', 'shift+v', 'Flip vertically', 'Transform'), S('transform.rot', 'shift+t', 'Rotate 90°', 'Transform'),
  S('frame.new', 'alt+n', 'New frame', 'Animation'), S('frame.dup', 'alt+d', 'Duplicate frame', 'Animation'), S('frame.delete', 'alt+backspace', 'Delete frame', 'Animation'),
  S('frame.prev', ',', 'Previous frame', 'Animation'), S('frame.next', '.', 'Next frame', 'Animation'), S('play.toggle', 'enter', 'Play / pause', 'Animation'), S('play.reverse', 'shift+enter', 'Play reverse', 'Animation'),
  S('onion.toggle', 'alt+o', 'Toggle onion skin', 'Animation'),
  S('view.zoomIn', '=', 'Zoom in', 'View'), S('view.zoomOut', '-', 'Zoom out', 'View'), S('view.fit', '0', 'Fit to screen', 'View'), S('view.actual', '1', 'Actual pixel size (integer zoom 1:1)', 'View'), S('view.grid', 'shift+g', 'Toggle pixel grid', 'View'),
  S('file.new', 'ctrl+alt+n', 'New project', 'File'), S('file.open', 'ctrl+o', 'Open project', 'File'), S('file.save', 'ctrl+s', 'Save', 'File'), S('file.saveAs', 'ctrl+shift+s', 'Save as (download file)', 'File'),
  S('file.import', 'ctrl+i', 'Import image', 'File'), S('file.export', 'ctrl+e', 'Export', 'File'), S('app.search', 'ctrl+k', 'Search commands', 'App'), S('app.help', 'f1', 'Open Learning Center', 'App'), S('app.settings', 'ctrl+,', 'Settings', 'App'),
  S('ws.pixel', 'alt+1', 'Pixel Editor workspace', 'Workspaces'), S('ws.character', 'alt+2', 'Character Setup workspace', 'Workspaces'), S('ws.rigging', 'alt+3', 'Rigging workspace', 'Workspaces'),
  S('ws.animation', 'alt+4', 'Animation Studio workspace', 'Workspaces'), S('ws.ref3d', 'alt+5', '2.5D / 3D Reference workspace', 'Workspaces'), S('ws.learn', 'alt+6', 'Learning Center', 'Workspaces'),
  S('ws.effects', 'alt+7', 'Effects Studio workspace', 'Workspaces'),
];
export const keyFor = (id: string) => SHORTCUTS.find((s) => s.id === id)?.key;
export const pretty = (k: string) => k.split('+').map((p) => ({ ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', enter: 'Enter', delete: 'Del', backspace: '⌫' }[p] ?? p.toUpperCase())).join('+');
export function findConflicts(): string[][] {
  const m = new Map<string, string[]>(); for (const s of SHORTCUTS) m.set(s.key, [...(m.get(s.key) ?? []), s.id]); return [...m.values()].filter((v) => v.length > 1);
}
export function normalizeEvent(e: KeyboardEvent): string {
  let k = e.code.startsWith('Digit') ? e.code.slice(5) : e.key.toLowerCase(); if (k === ' ') k = 'space';
  return [e.ctrlKey || e.metaKey ? 'ctrl' : '', e.altKey ? 'alt' : '', e.shiftKey ? 'shift' : '', k].filter(Boolean).join('+');
}
